import React, { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { ASPECTS, makeProject } from '../model/defaults';
import { Project } from '../model/types';
import { TemplateGallery } from './TemplatePanels';
import { Icon, Logo } from './icons';
import { openProjectFile } from '../lib/projectFile';
import { startFromFolder } from '../lib/folderSync';

interface ProjectInfo { id: string; name: string; updatedAt: number; thumbnail: string | null; aspect: number }

export function Home() {
  const open = useStore((s) => s.open);
  const [tab, setTab] = useState<'projects' | 'templates'>('projects');
  const [list, setList] = useState<ProjectInfo[]>([]);
  const [aspect, setAspect] = useState('16:9');
  const [version, setVersion] = useState('');
  const refresh = () => window.moa.listProjects().then(setList);
  useEffect(() => { refresh(); window.moa.appVersion().then(setVersion); }, []);

  const create = () => {
    const a = ASPECTS.find((x) => x.id === aspect)!;
    open(makeProject(`새 프로젝트 ${new Date().toLocaleDateString()}`, a.w, a.h));
  };
  const openExisting = async (id: string) => {
    const p = JSON.parse(await window.moa.loadProject(id)) as Project;
    open(p);
  };

  return (
    <div className="home">
      <aside className="home-side">
        <div className="home-brand"><Logo size={36} /><div><b>Movie Edit App</b><small>무료 · 광고 없음 · 오프라인</small></div></div>
        <button className={tab === 'projects' ? 'on' : ''} onClick={() => setTab('projects')}><Icon name="media" /> 내 프로젝트</button>
        <button className={tab === 'templates' ? 'on' : ''} onClick={() => setTab('templates')}><Icon name="template" /> 템플릿</button>
        <div className="grow" />
        <p className="app-version">버전 {version}</p>
        <p className="privacy">모든 작업은 이 컴퓨터 안에서만 처리돼요. 영상이 어디에도 업로드되지 않아요.</p>
      </aside>
      <main className="home-main">
        {tab === 'projects' ? (
          <>
            <section className="new-project">
              <div>
                <h1>무엇을 만들어 볼까요?</h1>
                <p className="muted">화면 비율을 고르고 시작하세요. 나중에 바꿀 수도 있어요.</p>
                <div className="aspect-pick">
                  {ASPECTS.map((a) => (
                    <button key={a.id} className={aspect === a.id ? 'on' : ''} onClick={() => setAspect(a.id)}>
                      <span className="aspect-box" style={{ aspectRatio: `${a.w}/${a.h}` }} />
                      <small>{a.label}</small>
                    </button>
                  ))}
                </div>
              </div>
              <div className="new-actions">
                <button className="big-create" onClick={create}><Icon name="plus" size={28} /> 새 프로젝트</button>
                <button className="ghost folder-start-btn" onClick={() => startFromFolder()} title="영상과 따로 녹음한 소리가 든 폴더를 고르면, 소리를 듣고 영상에 맞춰 줘요. 화면 크기는 첫 영상을 따라가요"><Icon name="audio" /> 폴더로 시작 (소리·영상 싱크 맞추기)</button>
                <button className="ghost" onClick={() => setTab('templates')}><Icon name="template" /> 템플릿으로 빠르게 만들기</button>
                <button className="ghost open-file-btn" onClick={() => openProjectFile()} title="저장해 둔 .moa 파일이나 보관함 폴더 안의 .moa를 열어요 (⌘O)"><Icon name="folder" /> 프로젝트 파일 열기…</button>
              </div>
            </section>
            <h3>최근 프로젝트</h3>
            {!list.length && <p className="muted">아직 프로젝트가 없어요. 위에서 새로 만들어 보세요.</p>}
            <div className="proj-grid">
              {list.map((p) => (
                <div key={p.id} className="proj-card" onClick={() => openExisting(p.id)}>
                  <div className="proj-thumb" style={{ backgroundImage: p.thumbnail ? `url(${p.thumbnail})` : undefined }} />
                  <div className="proj-info">
                    <b>{p.name}</b>
                    <small>{new Date(p.updatedAt).toLocaleString()}</small>
                  </div>
                  <button
                    className="mini proj-del"
                    title="삭제"
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (confirm(`'${p.name}' 프로젝트를 지울까요? 원본 사진·영상 파일은 지워지지 않아요.`)) {
                        await window.moa.deleteProject(p.id);
                        refresh();
                      }
                    }}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <TemplateGallery />
        )}
      </main>
    </div>
  );
}
