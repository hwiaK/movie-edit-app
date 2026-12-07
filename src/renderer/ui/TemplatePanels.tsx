import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { Clip, Media, Template } from '../model/types';
import { Drawable, SourceProvider, renderFrame } from '../render/compositor';
import { ImageCache, stickerSrc } from '../render/previewSources';
import { projectDuration } from '../model/defaults';
import { parseTemplate, projectFromTemplate, templateFromProject } from '../templates/apply';
import { builtinTemplates } from '../templates/builtin';
import { importFiles } from '../lib/mediaImport';
import { Icon } from './icons';

// ---------- template storage ----------
export async function loadUserTemplates(): Promise<Template[]> {
  const raw = await window.moa.listTemplates();
  return raw.map(parseTemplate).filter((t): t is Template => !!t).sort((a, b) => b.createdAt - a.createdAt);
}

// ---------- preview with placeholders ----------
const SLOT_COLORS = ['#ff7a59', '#8b5cf6', '#22b8cf', '#f59f00', '#51cf66', '#f06595', '#5c7cfa', '#94d82d'];
const placeholderCache = new Map<number, OffscreenCanvas>();
function placeholder(n: number): Drawable {
  let c = placeholderCache.get(n);
  if (!c) {
    // a soft "photo-like" scene so templates read like real videos
    c = new OffscreenCanvas(540, 960);
    const ctx = c.getContext('2d')!;
    const col = SLOT_COLORS[(n - 1) % SLOT_COLORS.length];
    const sky = ctx.createLinearGradient(0, 0, 0, 960);
    sky.addColorStop(0, '#2a2540');
    sky.addColorStop(0.55, col);
    sky.addColorStop(1, '#16131f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 540, 960);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#fff4d6';
    ctx.beginPath();
    ctx.arc(380 - (n % 3) * 90, 330, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    const hills = (y: number, amp: number, color: string, phase: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, 960);
      for (let x = 0; x <= 540; x += 10) ctx.lineTo(x, y + Math.sin(x / 90 + phase) * amp);
      ctx.lineTo(540, 960);
      ctx.fill();
    };
    hills(600, 40, 'rgba(20,16,32,0.45)', n);
    hills(700, 30, 'rgba(20,16,32,0.7)', n * 2);
    // slot number badge in the corner
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(470, 890, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 470, 892);
    placeholderCache.set(n, c);
  }
  return { img: c, w: 540, h: 960 };
}

class PlaceholderSources implements SourceProvider {
  images = new ImageCache();
  constructor(onLoad: () => void) { this.images.onLoad = onLoad; }
  visual(clip: Clip): Drawable | null {
    const ss = stickerSrc(clip);
    if (ss) return this.images.get(ss);
    if (clip.slot) return placeholder(clip.slot);
    return null;
  }
}

export function TemplatePreview({ tpl, play, width = 180 }: { tpl: Template; play: boolean; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(1.2);
  useEffect(() => {
    const c = ref.current!;
    const k = width / tpl.width;
    c.width = Math.round(tpl.width * k * 1.5);
    c.height = Math.round(tpl.height * k * 1.5);
    const ctx = c.getContext('2d')!;
    const project = { ...projectFromTemplateLike(tpl) };
    const dur = projectDuration(project);
    let raf = 0;
    const src = new PlaceholderSources(() => draw());
    const draw = () => renderFrame(ctx, project, tRef.current, src);
    draw();
    if (play) {
      const start = performance.now();
      const t0 = 0;
      const loop = () => {
        tRef.current = (t0 + (performance.now() - start) / 1000) % Math.max(0.5, dur);
        draw();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    } else {
      tRef.current = Math.min(1.2, dur / 3);
      draw();
    }
    return () => cancelAnimationFrame(raf);
  }, [tpl, play, width]);
  return <canvas ref={ref} style={{ width, height: (width * tpl.height) / tpl.width }} />;
}

function projectFromTemplateLike(tpl: Template) {
  return {
    format: 'moa-project' as const, version: 1 as const, id: 'preview', name: tpl.name, width: tpl.width, height: tpl.height,
    fps: tpl.fps, background: tpl.background, tracks: tpl.tracks, media: [], createdAt: 0, updatedAt: 0,
  };
}

// ---------- gallery (home screen) ----------
export function TemplateGallery() {
  const [mine, setMine] = useState<Template[]>([]);
  const [using, setUsing] = useState<Template | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [tag, setTag] = useState<string>('전체');
  const builtins = builtinTemplates();
  const showToast = useStore((s) => s.showToast);
  const refresh = () => loadUserTemplates().then(setMine);
  useEffect(() => { refresh(); }, []);

  const importTpl = async () => {
    const files = await window.moa.importTemplateFiles();
    let n = 0;
    for (const f of files) {
      const t = parseTemplate(f);
      if (!t) continue;
      await window.moa.saveTemplate(t.id, JSON.stringify(t));
      n++;
    }
    showToast(n ? `템플릿 ${n}개를 추가했어요` : '템플릿 파일이 아니에요');
    refresh();
  };

  const tags = ['전체', ...Array.from(new Set(builtins.flatMap((b) => b.tags.slice(0, 1))))];
  const shown = tag === '전체' ? builtins : builtins.filter((b) => b.tags.includes(tag));

  const card = (t: Template, user = false) => (
    <div key={t.id} className="tpl-card" onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover(null)}>
      <div className="tpl-thumb" onClick={() => setUsing(t)}>
        <TemplatePreview tpl={t} play={hover === t.id} width={t.width > t.height ? 220 : 140} />
        <span className="tpl-badge">{t.slots.filter((s) => s.kind === 'visual').length}장면 · {Math.round(projectDuration(projectFromTemplateLike(t)))}초</span>
      </div>
      <div className="tpl-info">
        <b>{t.name}</b>
        <small>{t.description}</small>
        <div className="tpl-actions">
          <button className="primary sm" onClick={() => setUsing(t)}>사용하기</button>
          {user && (
            <>
              <button className="sm" title="파일로 공유" onClick={() => window.moa.exportTemplateFile(t.name, JSON.stringify(t))}><Icon name="share" size={14} /></button>
              <button className="sm" title="삭제" onClick={async () => { if (confirm(`'${t.name}' 템플릿을 지울까요?`)) { await window.moa.deleteTemplate(t.id); refresh(); } }}><Icon name="trash" size={14} /></button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="tpl-gallery">
      <div className="tpl-head">
        <div className="chips">
          {tags.map((t) => <button key={t} className={t === tag ? 'on' : ''} onClick={() => setTag(t)}>{t}</button>)}
        </div>
        <button onClick={importTpl}><Icon name="folder" size={15} /> 템플릿 파일 불러오기</button>
      </div>
      {mine.length > 0 && (
        <>
          <h3>내 템플릿</h3>
          <div className="tpl-grid">{mine.map((t) => card(t, true))}</div>
        </>
      )}
      <h3>기본 템플릿</h3>
      <div className="tpl-grid">{shown.map((t) => card(t))}</div>
      {using && <UseTemplateDialog tpl={using} onClose={() => setUsing(null)} />}
    </div>
  );
}

// ---------- fill slots and create a project ----------
function UseTemplateDialog({ tpl, onClose }: { tpl: Template; onClose: () => void }) {
  const [filled, setFilled] = useState<Map<number, Media>>(new Map());
  const open = useStore((s) => s.open);
  const visualSlots = tpl.slots.filter((s) => s.kind === 'visual');
  const audioSlots = tpl.slots.filter((s) => s.kind === 'audio');

  const pickMany = async () => {
    const paths = await window.moa.openMedia();
    if (!paths.length) return;
    const media = (await importFiles(paths)).filter((m) => m.kind !== 'audio');
    const next = new Map(filled);
    const empty = visualSlots.filter((s) => !next.has(s.index));
    const order = empty.length >= media.length ? empty : visualSlots;
    media.forEach((m, i) => { if (order[i]) next.set(order[i].index, m); });
    setFilled(next);
  };
  const pickOne = async (index: number, audio = false) => {
    const paths = await window.moa.openMedia();
    if (!paths.length) return;
    const [m] = await importFiles(paths.slice(0, 1));
    if (!m || (audio ? m.kind !== 'audio' && !m.hasAudio : m.kind === 'audio')) return;
    setFilled(new Map(filled).set(index, m));
  };
  const create = () => {
    const p = projectFromTemplate(tpl, filled);
    open(p);
  };
  const ready = visualSlots.every((s) => filled.has(s.index));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal use-tpl" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose}><Icon name="close" /></button>
        <div className="use-tpl-left">
          <TemplatePreview tpl={tpl} play width={tpl.width > tpl.height ? 320 : 200} />
        </div>
        <div className="use-tpl-right">
          <h2>{tpl.name}</h2>
          <p className="muted">{tpl.description}</p>
          <ol className="steps">
            <li className="done">템플릿 고르기</li>
            <li className={ready ? 'done' : 'now'}>사진·영상 넣기 ({filled.size}/{visualSlots.length})</li>
            <li className={ready ? 'now' : ''}>완성! 편집 화면에서 글자를 바꿔보세요</li>
          </ol>
          <button className="wide-btn primary" onClick={pickMany}><Icon name="plus" /> 사진·영상 한꺼번에 고르기</button>
          <div className="slot-grid">
            {visualSlots.map((s) => {
              const m = filled.get(s.index);
              return (
                <button key={s.index} className={`slot ${m ? 'filled' : ''}`} onClick={() => pickOne(s.index)} title="눌러서 바꾸기">
                  <span className="slot-thumb" style={{ backgroundImage: m?.thumb ? `url(${m.thumb})` : undefined, background: m ? undefined : SLOT_COLORS[(s.index - 1) % SLOT_COLORS.length] }}>
                    {!m && s.index}
                  </span>
                  <small>{s.label} · {s.duration.toFixed(1)}초</small>
                </button>
              );
            })}
          </div>
          {audioSlots.map((s) => (
            <button key={s.index} className="wide-btn" onClick={() => pickOne(s.index, true)}>
              <Icon name="audio" /> {filled.get(s.index)?.name ?? `${s.label} 넣기 (선택)`}
            </button>
          ))}
          <button className="wide-btn primary big" disabled={!ready} onClick={create}>
            {ready ? '영상 만들기' : `${visualSlots.length - filled.size}개 더 넣어주세요`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- save current project as template (editor) ----------
export function SaveTemplatePanel() {
  const project = useStore((s) => s.project!);
  const showToast = useStore((s) => s.showToast);
  const [name, setName] = useState(project.name + ' 템플릿');
  const [desc, setDesc] = useState('');
  const [mine, setMine] = useState<Template[]>([]);
  const refresh = () => loadUserTemplates().then(setMine);
  useEffect(() => { refresh(); }, []);
  const mediaClips = project.tracks.reduce((n, t) => n + t.clips.filter((c) => c.mediaId).length, 0);

  const save = async (share: boolean) => {
    if (!mediaClips) return showToast('템플릿에 들어갈 사진이나 영상 클립이 필요해요');
    const t = await templateFromProject(project, name.trim() || '내 템플릿', desc.trim());
    await window.moa.saveTemplate(t.id, JSON.stringify(t));
    if (share) await window.moa.exportTemplateFile(t.name, JSON.stringify(t));
    showToast('템플릿으로 저장했어요. 홈 화면 > 템플릿에서 볼 수 있어요');
    refresh();
  };

  return (
    <div className="save-tpl">
      <h4>지금 편집을 템플릿으로 만들기</h4>
      <p className="hint">
        영상·사진·음악이 들어간 자리 {mediaClips}곳이 빈칸이 되고, 글자·스티커·효과·전환·필터는 그대로 남아요.
        다른 사람에게 파일로 보내면 그 사람도 똑같이 쓸 수 있어요.
      </p>
      <label className="field"><span>이름</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>설명</span><input value={desc} placeholder="예: 카페 홍보용 세로 영상" onChange={(e) => setDesc(e.target.value)} /></label>
      <button className="wide-btn primary" onClick={() => save(false)}>템플릿으로 저장</button>
      <button className="wide-btn" onClick={() => save(true)}><Icon name="share" /> 저장하고 파일로 공유</button>
      {mine.length > 0 && (
        <>
          <h4>내 템플릿</h4>
          <ul className="tpl-list">
            {mine.map((t) => (
              <li key={t.id}>
                <span>{t.name}</span>
                <button className="mini" title="파일로 공유" onClick={() => window.moa.exportTemplateFile(t.name, JSON.stringify(t))}><Icon name="share" size={13} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
