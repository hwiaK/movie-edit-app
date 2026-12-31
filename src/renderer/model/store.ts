import { create } from 'zustand';
import { AnimProp, Clip, CompoundDef, Media, Project } from './types';
import { findClip } from './ops';
import { skimPref, setSkimPref } from '../lib/prefs';
import type { TrimViewState } from '../ui/TrimView';
import type { SyncPlan } from '../lib/folderSync';

const HISTORY_LIMIT = 100;

/** which part of a timeline is on screen */
export interface TimelineView { zoom: number; left: number }
export interface ClipFrom { main: string[]; media: Media[]; compounds: Record<string, CompoundDef> }
export type Screen = 'home' | 'editor';
/** Final Cut tools: A select, T trim, P position, B blade, Z zoom, H hand */
export type Tool = 'select' | 'trim' | 'position' | 'blade' | 'zoom' | 'hand';
export type LeftTab = 'media' | 'audio' | 'background' | 'text' | 'board' | 'sticker' | 'effect' | 'transition' | 'filter' | 'tts' | 'template';

interface State {
  screen: Screen;
  project: Project | null;
  selectedId: string | null;
  /** every selected clip (includes selectedId); more than one = multi-selection */
  multi: string[];
  time: number;
  playing: boolean;
  zoom: number; // px per second
  leftTab: LeftTab;
  past: Project[];
  future: Project[];
  /** open compound clips, outermost first (names, for the timeline path bar) */
  nest: string[];
  /** compound clips that were just left, the last one left at the end (the timeline's › goes back in) */
  nestNext: { clipId: string; name: string; time: number; view: TimelineView }[];
  clipboard: Clip[] | null;
  /** where the copied clips came from: which were on the main track, and the files / compounds they need */
  clipFrom: ClipFrom | null;
  /** clip whose settings were copied (속성 복사) */
  attrSource: Clip | null;
  attrDialog: boolean;
  /** a folder's videos and recordings lined up by sound, waiting for the user's OK */
  syncPlan: SyncPlan | null;
  setSyncPlan: (p: SyncPlan | null) => void;
  setAttrSource: (c: Clip | null) => void;
  setAttrDialog: (b: boolean) => void;
  dirty: boolean;
  toast: string | null;
  busy: { label: string; progress: number } | null;
  snapOn: boolean;
  /** range selection on the timeline (Final Cut I / O / X) */
  range: { a: number; b: number } | null;
  setRange: (r: { a: number; b: number } | null) => void;
  /** the picked keyframe (clip time t): Delete takes away this one, not the clip. Moving the playhead or selecting something lets it go */
  keySel: { clipId: string; t: number; props: (AnimProp | 'volume')[] } | null;
  /** skimming (Final Cut S): the time under the mouse on the timeline, shown without moving the playhead */
  skim: number | null;
  skimOn: boolean;
  setSkim: (t: number | null) => void;
  setSkimOn: (b: boolean) => void;
  /** runs an edit at the skimmer (when there is one) and leaves the playhead where it was */
  atSkim: (fn: () => void) => void;
  /** two pictures at the cut being trimmed */
  trimView: TrimViewState | null;
  setTrimView: (v: TrimViewState | null) => void;
  tool: Tool;
  /** the file last clicked in the media list; mediaSel holds every selected one */
  selectedMediaId: string | null;
  mediaSel: string[];
  /** the last click was in the media list: ⌘A picks files there, not clips */
  mediaFocus: boolean;
  playRate: number;
  playUntil: number | null;
  viewerFull: boolean;
  setTool: (t: Tool) => void;
  selectMedia: (id: string | null) => void;
  setMediaSel: (ids: string[], lead?: string | null) => void;
  setPlayRate: (r: number) => void;
  setPlayUntil: (t: number | null) => void;
  setViewerFull: (b: boolean) => void;
  fitTick: number;
  exportOpen: boolean;
  setSnap: (b: boolean) => void;
  requestFit: () => void;
  setExportOpen: (b: boolean) => void;

  open: (p: Project) => void;
  close: () => void;
  /** apply a change; records undo history unless record=false */
  update: (fn: (p: Project) => void, record?: boolean) => void;
  /** push current state to history (used before a drag that updates without recording) */
  checkpoint: () => void;
  /** several updates made by fn become one undo step */
  asOneStep: (fn: () => void) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
  /** the cut (or the transition on it) before clip `trSel` is selected instead of a clip */
  trSel: string | null;
  selectTransition: (id: string) => void;
  toggleMulti: (id: string) => void;
  setMulti: (ids: string[]) => void;
  setTime: (t: number) => void;
  setPlaying: (b: boolean) => void;
  setZoom: (z: number) => void;
  setLeftTab: (t: LeftTab) => void;
  setClipboard: (c: Clip[] | null, from?: ClipFrom) => void;
  showToast: (s: string) => void;
  setBusy: (b: State['busy']) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => ({
  screen: 'home',
  project: null,
  selectedId: null,
  multi: [],
  time: 0,
  playing: false,
  zoom: 60,
  leftTab: 'media',
  past: [],
  future: [],
  nest: [],
  nestNext: [],
  clipboard: null,
  clipFrom: null,
  attrSource: null,
  attrDialog: false,
  syncPlan: null,
  setSyncPlan: (p) => set({ syncPlan: p }),
  setAttrSource: (c) => set({ attrSource: c }),
  setAttrDialog: (b) => set({ attrDialog: b }),
  dirty: false,
  toast: null,
  busy: null,
  snapOn: true,
  range: null,
  keySel: null,
  trSel: null,
  selectTransition: (id) => set({ keySel: null, selectedId: null, multi: [], trSel: id }),
  setRange: (r) => set({ keySel: null, range: r && r.b - r.a > 0.01 ? r : null }),
  skim: null,
  skimOn: skimPref(),
  setSkim: (t) => { if (get().skim !== t) set({ skim: t }); },
  setSkimOn: (b) => { setSkimPref(b); set({ skimOn: b, skim: null }); },
  atSkim: (fn) => {
    const { skim, time } = get();
    if (skim === null) return fn();
    set({ time: skim });
    fn();
    // the edit may have moved the playhead itself (e.g. trimming a start): keep that
    if (get().time === skim) set({ time, skim });
  },
  trimView: null,
  setTrimView: (v) => set({ trimView: v }),
  tool: 'select',
  selectedMediaId: null,
  mediaSel: [],
  mediaFocus: false,
  playRate: 1,
  playUntil: null,
  viewerFull: false,
  setTool: (t) => {
    if (get().tool === t) return;
    set({ tool: t });
    const names = { select: '선택 도구 (A)', trim: '트리밍 도구 (T)', position: '위치 도구 (P): 다른 클립을 밀지 않고 놓아요', blade: '자르기 도구 (B)', zoom: '확대 도구 (Z) · ⌥ 누르면 축소', hand: '손 도구 (H)' } as const;
    get().showToast(names[t]);
  },
  selectMedia: (id) => set({ selectedMediaId: id, mediaSel: id ? [id] : [] }),
  setMediaSel: (ids, lead) => set({ mediaSel: ids, selectedMediaId: lead ?? ids[ids.length - 1] ?? null }),
  setPlayRate: (r) => set({ playRate: r }),
  setPlayUntil: (t) => set({ playUntil: t }),
  setViewerFull: (b) => set({ viewerFull: b }),
  fitTick: 0,
  exportOpen: false,
  setSnap: (b) => set({ snapOn: b }),
  requestFit: () => set({ fitTick: get().fitTick + 1 }),
  setExportOpen: (b) => set({ exportOpen: b }),

  open: (p) => set({ trSel: null, keySel: null, selectedMediaId: null, mediaSel: [], syncPlan: null, nest: [], nestNext: [], skim: null, trimView: null, project: p, screen: 'editor', selectedId: null, multi: [], time: 0, playing: false, past: [], future: [], dirty: false }),
  close: () => set({ trSel: null, syncPlan: null, nest: [], nestNext: [], skim: null, trimView: null, project: null, screen: 'home', playing: false, selectedId: null, multi: [], past: [], future: [] }),

  update: (fn, record = true) => {
    const cur = get().project;
    if (!cur) return;
    const next = structuredClone(cur);
    fn(next);
    next.updatedAt = Date.now();
    if (record) {
      const past = [...get().past, cur].slice(-HISTORY_LIMIT);
      set({ project: next, past, future: [], dirty: true });
    } else set(get().past.at(-1) === cur ? { project: next, dirty: true, future: [] } : { project: next, dirty: true });
    const sel = get().selectedId;
    if (sel && !findClip(next, sel)) set({ selectedId: null });
    const multi = get().multi;
    if (multi.length) {
      const keep = multi.filter((id) => findClip(next, id));
      if (keep.length !== multi.length) set({ multi: keep });
    }
  },
  checkpoint: () => {
    const cur = get().project;
    // called again before anything changed (clicking into a box and out again): one step is enough
    if (!cur || get().past.at(-1) === cur) return;
    set({ past: [...get().past, cur].slice(-HISTORY_LIMIT) });
  },
  asOneStep: (fn) => {
    const { project: cur, past } = get();
    fn();
    if (cur && get().project !== cur) set({ past: [...past, cur].slice(-HISTORY_LIMIT) });
  },
  undo: () => {
    const { project, future } = get();
    let { past } = get();
    // steps where nothing changed after all don't count
    while (past.length && past[past.length - 1] === project) past = past.slice(0, -1);
    if (!project) return;
    if (!past.length) return set({ past });
    const prev = past[past.length - 1];
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], dirty: true });
  },
  redo: () => {
    const { past, project, future } = get();
    if (!future.length || !project) return;
    set({ project: future[0], past: [...past, project], future: future.slice(1), dirty: true });
  },
  select: (id) => {
    set({ keySel: null, trSel: null });
    // clicking a clip that is already part of a multi-selection keeps the group
    if (id && get().multi.length > 1 && get().multi.includes(id)) return set({ selectedId: id });
    set({ selectedId: id, multi: id ? [id] : [] });
  },
  toggleMulti: (id) => {
    const cur = get().multi.length ? get().multi : get().selectedId ? [get().selectedId!] : [];
    const multi = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    set({ keySel: null, trSel: null, multi, selectedId: multi.includes(id) ? id : multi[multi.length - 1] ?? null });
  },
  setMulti: (ids) => set({ keySel: null, trSel: null, multi: ids, selectedId: ids[ids.length - 1] ?? null }),
  setTime: (t) => set({ keySel: null, time: Math.max(0, t), skim: null }),
  setPlaying: (b) => set(b ? { playing: true, skim: null } : { playing: false, playRate: 1, playUntil: null }),
  setZoom: (z) => set({ zoom: Math.min(600, Math.max(4, z)) }),
  setLeftTab: (t) => set({ leftTab: t }),
  setClipboard: (c, from) => set({ clipboard: c, clipFrom: from ?? null }),
  showToast: (s) => {
    clearTimeout(toastTimer);
    set({ toast: s });
    toastTimer = setTimeout(() => set({ toast: null }), 2600);
  },
  setBusy: (b) => set({ busy: b }),
}));

export const selectedClip = (s: { project: Project | null; selectedId: string | null }) =>
  s.project ? findClip(s.project, s.selectedId) : null;
