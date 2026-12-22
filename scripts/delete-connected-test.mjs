// Deleting a main-track clip takes the titles/captions on top of it along and moves later ones with their clips
// (like Final Cut's connected clips), so captions stay in sync with the sound.
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-dc-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const r = await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const s = store.getState;
  const [m] = await actions.importMedia(['/tmp/look/long.mp4']);
  actions.addMediaToTimeline(m, 0);
  for (const t of [2, 4]) { s().setTime(t); actions.splitAtPlayhead(); }
  // captions: one per piece, one across pieces 1-2, one in piece 3
  const caps = [[0.2, 1.5, 'A'], [1.5, 1.5, 'AB'], [2.2, 1.5, 'B'], [4.2, 1.5, 'C']];
  for (const [t, d, txt] of caps) { s().setTime(t); actions.addText('caption', txt, true); const id = s().selectedId; s().update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.duration = d; }); }
  const main = s().project.tracks.find((t) => t.kind === 'video').clips;
  // also the main clip's video in-point after delete
  s().select(main[1].id);
  actions.deleteSelected();
  const p = s().project;
  return {
    main: p.tracks.find((t) => t.kind === 'video').clips.map((c) => [c.start, c.duration, c.in].map((x) => +x.toFixed(2))),
    caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text).map((c) => [c.text.content, +c.start.toFixed(2), +c.duration.toFixed(2)]).sort((a, b) => a[1] - b[1]),
  };
});
console.log(JSON.stringify(r));
ok('main closes up', JSON.stringify(r.main) === JSON.stringify([[0, 2, 0], [2, 56, 4]]));
ok('caption on the deleted clip is gone', !r.caps.some((c) => c[0] === 'B'));
ok('caption of the later clip moves with it', r.caps.some((c) => c[0] === 'C' && c[1] === 2.2));
ok('caption across the cut is shortened', r.caps.some((c) => c[0] === 'AB' && c[1] === 1.5 && c[2] === 0.5));
ok('earlier caption untouched', r.caps.some((c) => c[0] === 'A' && c[1] === 0.2));
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
