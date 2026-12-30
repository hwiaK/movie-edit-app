import { Project } from '../model/types';

/** loads every font face the project's text clips use (both regular and bold) so canvas drawing never falls back */
export async function ensureProjectFonts(project: Project) {
  if (!document.fonts?.load) return;
  const jobs: Promise<unknown>[] = [];
  const seen = new Set<string>();
  for (const t of project.tracks)
    for (const c of t.clips) {
      if (c.board) {
        for (const w of [500, 600, 700, 800]) {
          const key = `${w}||${c.board.font}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const sample = [c.board.title, ...c.board.rows.flat()].join('').slice(0, 200) || '가A1';
          jobs.push(document.fonts.load(`${w} 40px ${c.board.font}`, sample).catch(() => null));
        }
      }
      if (c.effect?.type === 'rec') jobs.push(document.fonts.load('700 34px "Galmuri11"', 'REC0').catch(() => null));
      if (!c.text) continue;
      const key = `${c.text.bold ? 700 : 400}|${c.text.italic ? 'i' : ''}|${c.text.font}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const spec = `${c.text.italic ? 'italic ' : ''}${c.text.bold ? 700 : 400} 40px ${c.text.font}`;
      jobs.push(document.fonts.load(spec, c.text.content || '가A').catch(() => null));
    }
  await Promise.all(jobs);
  if (document.fonts.ready) await document.fonts.ready;
}

/** fonts installed on this computer (Chrome's Local Font Access); empty when unavailable */
let localCache: string[] | null = null;
export async function localFontFamilies(): Promise<string[]> {
  if (localCache) return localCache;
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
  if (!q) return (localCache = []);
  try {
    const list = await q();
    localCache = [...new Set(list.map((f) => f.family))].filter((f) => !f.startsWith('.')).sort((a, b) => a.localeCompare(b));
  } catch {
    localCache = [];
  }
  return localCache;
}

/** the family name shown for a CSS font value like '"Jua", sans-serif' */
export function familyOf(value: string) {
  return value.split(',')[0].trim().replace(/^["']|["']$/g, '');
}
