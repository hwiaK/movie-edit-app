// The user's LUTs (.cube files): the list in the filter tab, and the colour tables the preview draws with.
import { create } from 'zustand';
import { useStore } from '../model/store';
import { Project } from '../model/types';

export interface LutMeta { id: string; name: string }
export interface LutTable { size: number; data: Float32Array }

export const useLuts = create<{ list: LutMeta[]; ready: boolean }>(() => ({ list: [], ready: false }));
export const refreshLuts = async () => useLuts.setState({ list: await window.moa.lutList().catch(() => []), ready: true });

/** adds .cube files (asks for them without `paths`) and says how it went */
export async function addLuts(paths?: string[]): Promise<LutMeta[]> {
  const { showToast } = useStore.getState();
  const r = paths ? await window.moa.lutAdd(paths) : await window.moa.lutImport();
  for (const m of r.added) tables.delete(m.id); // may have been missing until now
  if (r.added.length) { await refreshLuts(); tell(); }
  if (r.failed.length) showToast(`${r.added.length ? `LUT ${r.added.length}개를 넣었고, ` : ''}${r.failed.length}개는 읽지 못했어요. ${r.failed[0]}`.slice(0, 160));
  else if (r.added.length) showToast(r.added.length === 1 ? `LUT를 넣었어요: ${r.added[0].name}` : `LUT ${r.added.length}개를 넣었어요`);
  else if (paths) showToast('LUT(.cube) 파일을 찾지 못했어요');
  return r.added;
}

export async function removeLut(id: string) {
  await window.moa.lutRemove(id);
  await refreshLuts();
}

// ---------- colour tables ----------
const KEEP = 24;
/** null = the file is not on this computer */
const tables = new Map<string, LutTable | null>();
const loading = new Map<string, Promise<LutTable | null>>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** called when a table has arrived: redraw */
export function onLutReady(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

function load(id: string) {
  let p = loading.get(id);
  if (!p) {
    p = window.moa.lutRead(id).catch(() => null).then((t) => { tables.set(id, t); loading.delete(id); return t; });
    loading.set(id, p);
  }
  return p;
}

/** the table if it is here already; otherwise it is fetched and the listeners hear about it */
export function lutTable(id: string): LutTable | null {
  const t = tables.get(id);
  if (t !== undefined) return t;
  if (!loading.has(id)) {
    load(id).then(() => {
      for (const old of tables.keys()) { if (tables.size <= KEEP) break; if (old !== id) tables.delete(old); }
      tell();
    });
  }
  return null;
}
export const lutMissing = (id: string) => tables.get(id) === null;

/** a table for a small picture in the list only: not kept, a pack can hold hundreds */
export const peekTable = async (id: string) => tables.get(id) ?? window.moa.lutRead(id).catch(() => null);

/** before an export or a saved picture: every LUT in use must be here. Returns the names of the ones that aren't */
export async function ensureLuts(p: Project): Promise<string[]> {
  const use = new Map<string, string>();
  for (const tr of [...p.tracks, ...Object.values(p.compounds ?? {}).flatMap((d) => d.tracks)]) {
    for (const c of tr.clips) if (c.filter.lut && !c.disabled && !tr.hidden) use.set(c.filter.lut.id, c.filter.lut.name);
  }
  const lost: string[] = [];
  for (const [id, name] of use) if (!(tables.get(id) ?? (await load(id)))) lost.push(name);
  return lost;
}
