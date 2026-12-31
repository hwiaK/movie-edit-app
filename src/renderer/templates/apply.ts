import { Media, Project, Template, TemplateSlot } from '../model/types';
import { makeProject } from '../model/defaults';
import { uid, mediaUrl } from '../lib/util';
import { cleanupTracks, separateOverlaps } from '../model/ops';
import { clipWindow, defOf, hasCompound } from '../model/compound';
import { makeTrack } from '../model/defaults';
import { Track } from '../model/types';

/** builds a new project from a template, filling slots with the chosen media */
export function projectFromTemplate(tpl: Template, filled: Map<number, Media>): Project {
  const p = makeProject(tpl.name, tpl.width, tpl.height);
  p.fps = tpl.fps;
  p.background = tpl.background.startsWith('media:') ? '#000000' : tpl.background;
  p.tracks = separateOverlaps(structuredClone(tpl.tracks));
  p.media = [...new Set(filled.values())];
  for (const t of p.tracks) {
    t.id = uid('t_');
    t.clips = t.clips.filter((c) => {
      c.id = uid('c_');
      if (!c.slot) return true;
      const m = filled.get(c.slot);
      if (!m) return false;
      c.mediaId = m.id;
      c.in = 0;
      if (m.kind !== 'image') {
        // use the middle of long videos, and don't run past the end of short ones
        const maxDur = m.duration / c.speed;
        if (maxDur < c.duration) c.duration = Math.max(0.2, maxDur);
        else c.in = Math.min(Math.max(0, (m.duration - c.duration * c.speed) / 2), 3);
      }
      delete c.slot;
      return true;
    });
  }
  cleanupTracks(p);
  return p;
}

async function toDataUrl(path: string): Promise<string | null> {
  try {
    const res = await fetch(mediaUrl(path));
    const blob = await res.blob();
    if (blob.size > 3 * 1024 * 1024) return null;
    return await new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result as string);
      fr.onerror = () => r(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** replaces every compound clip by the clips inside it (extra layers go on tracks of their own) */
function openCompounds(p: Project, tracks: Track[]): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    const host: Track = { ...t, clips: t.clips.filter((c) => !c.compound) };
    const extra: Track[] = [];
    for (const c of t.clips) {
      if (!c.compound) continue;
      (defOf(p, c)?.tracks ?? []).forEach((it, k) => {
        const found = it.clips.map((ic) => clipWindow(structuredClone(ic), c.in, c.in + c.duration * c.speed, c.start, c.speed, '', !!ic.mediaId)).filter((x) => !!x);
        for (const n of found) { n!.id = uid('c_'); n!.volume *= c.volume; }
        if (k === 0) { host.clips.push(...(found as typeof host.clips)); return; }
        extra[k] ??= { ...makeTrack(it.kind, it.name), muted: it.muted, hidden: it.hidden };
        extra[k].clips.push(...(found as typeof host.clips));
      });
    }
    host.clips.sort((a, b) => a.start - b.start);
    out.push(host, ...extra.filter((x) => x?.clips.length));
  }
  return separateOverlaps(out);
}

/** turns the user's project into a shareable template: every photo/video/music clip becomes an empty slot */
export async function templateFromProject(p: Project, name: string, description: string, thumbnail?: string): Promise<Template> {
  let tracks = structuredClone(p.tracks);
  // compound clips are opened up: each video, photo and sound inside becomes a slot of its own
  for (let i = 0; i < 8 && hasCompound({ ...p, tracks }); i++) tracks = openCompounds(p, tracks);
  const slots: TemplateSlot[] = [];
  const mediaClips = tracks
    .flatMap((t) => t.clips.filter((c) => c.mediaId).map((c) => ({ c, t })))
    .sort((a, b) => (a.t.kind === 'audio' ? 1 : 0) - (b.t.kind === 'audio' ? 1 : 0) || a.c.start - b.c.start);
  mediaClips.forEach(({ c, t }, i) => {
    c.slot = i + 1;
    const isAudio = t.kind === 'audio';
    slots.push({ index: i + 1, kind: isAudio ? 'audio' : 'visual', duration: c.duration, label: isAudio ? `음악 ${i + 1}` : `장면 ${i + 1}` });
    delete c.mediaId;
    c.in = 0;
    // the videos put in later start at their first picture: nothing to show before the cut
    if (c.transition) { delete c.transition.before; delete c.transition.lap; }
  });
  // embed the user's own sticker images so the template works on other computers
  for (const t of tracks)
    for (const c of t.clips)
      if (c.sticker?.kind === 'image' && !c.sticker.value.startsWith('data:')) {
        const d = await toDataUrl(c.sticker.value);
        if (d) c.sticker.value = d;
      }
  return {
    format: 'moa-template', version: 1, id: uid('tpl_'), name, description, author: '', createdAt: Date.now(),
    width: p.width, height: p.height, fps: p.fps, background: p.background.startsWith('media:') ? '#000000' : p.background, tracks, slots, tags: thumbnail ? [] : [],
  };
}

/** validates a template file someone shared; returns null if it isn't one */
export function parseTemplate(json: string): Template | null {
  try {
    const t = JSON.parse(json);
    if (t?.format !== 'moa-template' || !Array.isArray(t.tracks) || !Array.isArray(t.slots)) return null;
    if (typeof t.width !== 'number' || typeof t.height !== 'number') return null;
    // never trust file paths from someone else's computer
    for (const tr of t.tracks)
      for (const c of tr.clips ?? []) {
        delete c.mediaId;
        if (c.sticker?.kind === 'image' && !String(c.sticker.value).startsWith('data:image/')) c.sticker = undefined;
      }
    t.builtin = false;
    return t as Template;
  } catch {
    return null;
  }
}
