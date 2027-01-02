// Find and replace (⌘F), like Final Cut's timeline index: every clip whose text, file name or name holds the words,
// also inside compound clips. Replacing only touches words that are shown on screen (titles, captions, info boards).
import { create } from 'zustand';
import { useStore } from '../model/store';
import { Clip, Project, Track } from '../model/types';
import { defOf } from '../model/compound';
import { EFFECTS } from '../model/defaults';
import { findClip } from '../model/ops';
import { stickerName } from '../model/stickers';
import { BOARD_KINDS } from '../render/board';
import { fillName } from '../render/fills';
import { openCompound } from './compound';

export type FindScope = 'all' | 'text' | 'media';
interface FindState {
  open: boolean;
  query: string;
  /** goes up each time ⌘F is pressed: the box takes the focus again */
  tick: number;
  /** clips on the open timeline to light up */
  lit: Set<string>;
}
export const useFind = create<FindState>(() => ({ open: false, query: '', tick: 0, lit: new Set() }));

/** ⌘F. Words picked in a text box are looked for right away */
export function openFind() {
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  let picked = '';
  if (el?.tagName === 'TEXTAREA' && el.selectionStart !== null && el.selectionEnd !== null) picked = el.value.slice(el.selectionStart, el.selectionEnd).trim();
  useFind.setState((s) => ({ open: true, tick: s.tick + 1, query: picked && !picked.includes('\n') ? picked : s.query }));
}
export const closeFind = () => useFind.setState({ open: false, lit: new Set() });

/** what a clip is called on the timeline */
export function clipName(p: Project, c: Clip): string {
  if (c.gap) return '빈 공간';
  if (c.fill) return fillName(c.fill);
  if (c.compound) return defOf(p, c)?.name ?? '묶음';
  if (c.board) return c.board.title || BOARD_KINDS.find((k) => k.id === c.board!.kind)?.name || '자료';
  if (c.text) return c.text.content.replace(/\n/g, ' ');
  if (c.sticker) return c.sticker.kind === 'emoji' ? c.sticker.value : stickerName(c.sticker.value);
  if (c.effect) return EFFECTS.find((e) => e.id === c.effect!.type)?.name ?? c.effect.type;
  return p.media.find((m) => m.id === c.mediaId)?.name ?? '';
}

export interface Hit {
  key: string;
  /** clip ids from the open timeline inwards: the last one is the clip itself, those before it compound clips */
  path: string[];
  /** compound that holds the clip (none: the open timeline itself) */
  ref?: string;
  /** names of the compound clips around it */
  inside: string[];
  /** seconds on the open timeline */
  t: number;
  end: number;
  clip: Clip;
  kind: 'text' | 'board' | 'media' | 'other';
  locked: boolean;
  /** the line to show, and where the words are in it */
  line: string;
  at: number;
  len: number;
  /** how many times the words are in it */
  count: number;
}

// Mac file names keep Korean letters in pieces (ㅎㅏㄴ), typed words do not
const nfc = (s: string) => s.normalize('NFC');

/** the words as a pattern: a space also matches a line break, since captions are broken into lines */
function pattern(query: string, exactCase: boolean) {
  const body = nfc(query).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(body, exactCase ? 'gu' : 'giu');
}

const isText = (c: Clip) => !!(c.text || c.board);
const linesOf = (p: Project, c: Clip): string[] =>
  c.text ? [c.text.content] : c.board ? [c.board.title, ...c.board.rows.flat()] : [clipName(p, c)];

/** the clips that hold the words, in the order of the timeline. No words: every clip on the open timeline */
export function findHits(p: Project, query: string, scope: FindScope = 'all', exactCase = false): Hit[] {
  const re = query.trim() ? pattern(query, exactCase) : null;
  const out: Hit[] = [];
  const walk = (tracks: Track[], path: string[], inside: string[], locked: boolean, ref: string | undefined, place: (t: number) => number, from: number, to: number) => {
    for (const t of tracks) for (const c of t.clips) {
      const a = Math.max(c.start, from), b = Math.min(c.start + c.duration, to);
      if (c.gap || b - a < 1e-4) continue;
      const lock = locked || t.locked;
      const kind: Hit['kind'] = c.text ? 'text' : c.board ? 'board' : c.mediaId ? 'media' : 'other';
      if (scope === 'all' || (scope === 'text' ? isText(c) : kind === 'media')) {
        const base = { key: [...path, c.id].join('/'), path: [...path, c.id], ref, inside, t: place(a), end: place(b), clip: c, kind, locked: lock };
        if (!re) out.push({ ...base, line: nfc(clipName(p, c)), at: 0, len: 0, count: 0 });
        else {
          let line = '', at = 0, len = 0, count = 0;
          for (const raw of linesOf(p, c)) {
            const s = nfc(raw);
            for (const m of s.matchAll(re)) {
              if (!count) { line = s; at = m.index; len = m[0].length; }
              count++;
            }
          }
          if (count) out.push({ ...base, line, at, len, count });
        }
      }
      const def = re && defOf(p, c);
      if (def && !path.includes(c.id)) {
        // the part of the compound this clip shows
        const inner = (x: number) => place(c.start + (x - c.in) / c.speed);
        walk(def.tracks, [...path, c.id], [...inside, def.name], lock, def.id, inner, c.in + (a - c.start) * c.speed, c.in + (b - c.start) * c.speed);
      }
    }
  };
  walk(p.tracks, [], [], false, undefined, (t) => t, 0, Infinity);
  return out.sort((x, y) => x.t - y.t);
}

/** moves the playhead to the clip, selects it and brings it on screen */
export function goToHit(h: Hit) {
  const s = useStore.getState();
  if (!s.project) return;
  if (s.playing) s.setPlaying(false);
  s.setMulti([h.path[0]]);
  // a title that fades or slides in is not readable on its very first frame
  const anim = h.clip.animIn?.duration ?? 0;
  const t = h.t + Math.min(anim, (h.end - h.t) / 2);
  // start at the next whole frame, so the clip before is not what is shown
  s.setTime(Math.min(Math.ceil(t * s.project.fps - 1e-3) / s.project.fps, Math.max(h.t, h.end - 1e-3)));
  showOnTimeline(h);
}

function showOnTimeline(h: Hit) {
  const { project, zoom } = useStore.getState();
  const box = document.querySelector<HTMLElement>('.tl-scroll');
  const track = project && findClip(project, h.path[0])?.track;
  const row = track && box?.querySelector<HTMLElement>(`.tl-row[data-track="${CSS.escape(track.id)}"]`);
  if (!box || !row) return;
  const head = row.querySelector<HTMLElement>('.track-head')?.offsetWidth ?? 0;
  const ruler = box.querySelector<HTMLElement>('.ruler')?.offsetHeight ?? 0;
  const x = h.t * zoom, w = box.clientWidth - head;
  if (x < box.scrollLeft + 20 || Math.min(x + 80, h.end * zoom) > box.scrollLeft + w) box.scrollLeft = Math.max(0, x - w / 3);
  const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
  if (r.top < b.top + ruler) box.scrollTop -= b.top + ruler - r.top + 8;
  else if (r.bottom > b.top + box.clientHeight) box.scrollTop += r.bottom - (b.top + box.clientHeight) + 8;
}

/** opens the compound clips around a found clip and selects it there */
export function openHit(h: Hit) {
  goToHit(h);
  for (const id of h.path.slice(0, -1)) openCompound(id);
  const s = useStore.getState();
  const last = h.path[h.path.length - 1];
  if (s.project && findClip(s.project, last)) s.setMulti([last]);
}

export const canReplace = (h: Hit) => isText(h.clip) && !h.locked;

/** puts `to` in place of the words in these clips, as one undo step */
export function replaceHits(hits: Hit[], query: string, to: string, exactCase = false) {
  const res = { clips: 0, places: 0, empty: 0 };
  const list = hits.filter(canReplace);
  if (!query.trim() || !list.length) return res;
  const re = pattern(query, exactCase);
  useStore.getState().update((p) => {
    const done = new Set<Clip>();
    for (const h of list) {
      const id = h.path[h.path.length - 1];
      const tracks = h.ref ? p.compounds?.[h.ref]?.tracks : p.tracks;
      const c = tracks?.flatMap((t) => t.clips).find((x) => x.id === id);
      // two clips can show the same compound: its text is changed once
      if (!c || done.has(c)) continue;
      done.add(c);
      const swap = (s: string) => {
        let n = 0;
        const next = nfc(s).replace(re, () => { n++; return to; });
        res.places += n;
        return n ? next : s;
      };
      if (c.text) {
        c.text.content = swap(c.text.content);
        if (!c.text.content.trim()) res.empty++;
      } else if (c.board) {
        c.board.title = swap(c.board.title);
        c.board.rows = c.board.rows.map((r) => r.map(swap));
      }
      res.clips++;
    }
  });
  return res;
}
