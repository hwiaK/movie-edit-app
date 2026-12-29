// Editing feel (Final Cut): skimming, volume line + points (also in the export), position tool, slide with , .,
// detached sound / B-roll following the main track, two pictures while trimming.
// Needs /tmp/look/long.mp4 (20 s testsrc + 440 Hz), v.mp4 (3 s red + sound), m.wav (15 s tone), made with ffmpeg lavfi.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-feel-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const tool = async (k) => { await win.keyboard.press(k); await win.waitForTimeout(150); }; // the pointer refresh covers the timeline for 80 ms
const near = (a, b, e = 0.03) => Math.abs(a - b) < e;
// main: 0-2 (in 0), 2-4 (in 2), 4-6 (in 4); captions A B C half a second into each
const setup = async (opt = {}) => {
  await win.evaluate(async (opt) => {
    const { actions, store } = window.__moa;
    const s = store.getState;
    if (!window.__m) window.__m = await actions.importMedia(['/tmp/look/long.mp4', '/tmp/look/v.mp4', '/tmp/look/m.wav']);
    s().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video').slice(0, 1); p.tracks[0].clips = []; p.markers = []; });
    s().setTool('select');
    s().setTime(0);
    actions.addMediaToTimeline(window.__m[0], 0);
    if (opt.detach) { actions.detachAudio(s().selectedId); }
    for (const t of [2, 4, 6]) { s().setTime(t); s().select(null); actions.splitAtPlayhead(); }
    s().update((p) => { p.tracks[0].clips.splice(3); if (opt.detach) for (const t of p.tracks) if (t.kind === 'audio') { t.clips[0].duration = 6; } });
    if (!opt.detach) for (const [t, txt] of [[0.5, 'A'], [2.5, 'B'], [4.5, 'C']]) { s().setTime(t); actions.addText('caption', txt, true); const id = s().selectedId; s().update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.duration = 1; }); }
    s().select(null); s().setRange(null); s().setTime(0); s().requestFit();
  }, opt);
  await win.waitForTimeout(250);
};
const S = () => win.evaluate(() => {
  const st = window.__moa.store.getState(); const p = st.project;
  const mt = p.tracks.find((t) => t.kind === 'video');
  const f = (c) => ({ id: c.id, s: c.start, d: c.duration, in: c.in, gap: !!c.gap, vol: c.volume, keys: c.keyframes.volume, media: c.mediaId });
  return {
    main: mt.clips.map(f), audio: p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).map(f),
    over: p.tracks.filter((t) => t !== mt && t.kind === 'video').flatMap((t) => t.clips).map(f),
    caps: Object.fromEntries(p.tracks.flatMap((t) => t.clips).filter((c) => c.text).map((c) => [c.text.content, c.start])),
    time: st.time, skim: st.skim, zoom: st.zoom, playing: st.playing, past: st.past.length,
  };
});
const show = (s) => s.main.map((c) => `${c.gap ? 'gap' : ''}${c.s.toFixed(2)}+${c.d.toFixed(2)}@${c.in.toFixed(2)}`).join(' ');
const boxOf = (id) => win.locator(`.clip[data-clip="${id}"]`).boundingBox();
const drag = async (x, y, dx, dy, mid) => {
  await win.mouse.move(x, y); await win.mouse.down();
  await win.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 }); await win.mouse.move(x + dx, y + dy, { steps: 3 });
  if (mid) await mid();
  await win.mouse.up(); await win.waitForTimeout(80);
};
const hash = () => win.evaluate(() => { const c = document.querySelector('.preview-canvas-wrap canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 401) h = (h * 31 + d[i]) | 0; return h; });
let s, b;

// ---------- skimming ----------
await setup(); s = await S();
b = await boxOf(s.main[1].id);
await win.waitForTimeout(500);
const h0 = await hash();
await win.mouse.move(b.x + b.width / 2, b.y + 20); await win.waitForTimeout(700);
s = await S();
ok('skim follows the mouse, playhead stays', near(s.skim, 3, 0.1) && s.time === 0, `skim ${s.skim}`);
const h1 = await hash();
ok('preview shows the skimmed frame', h1 !== h0);
await win.screenshot({ path: '/tmp/look/feel-skim.png' });
await win.keyboard.press('Control+KeyB'); await win.waitForTimeout(100);
let s2 = await S();
ok('⌘B cuts at the skimmer', s2.main.length === 4 && near(s2.main[2].s, s.skim, 0.001) && s2.time === 0, show(s2));
await win.mouse.move(700, 200); await win.waitForTimeout(700);
s = await S();
ok('leaving the timeline goes back to the playhead', s.skim === null && await hash() === h0);
await win.mouse.move(b.x + b.width / 2, b.y + 20); await win.waitForTimeout(100);
await win.keyboard.press('Space'); await win.waitForTimeout(400); await win.keyboard.press('Space');
s = await S();
ok('space plays from the skimmer', s.time > 3 && s.time < 4.5, `${s.time}`);
await win.keyboard.press('KeyS');
await win.mouse.move(b.x + 10, b.y + 20); await win.waitForTimeout(60);
ok('S turns it off', (await S()).skim === null);
await win.keyboard.press('KeyS');

// ---------- volume line ----------
await setup(); s = await S();
b = await boxOf(s.main[0].id);
const volY = async (id) => { const v = await win.locator(`.clip[data-clip="${id}"] .vol-area`).boundingBox(); return v.y + v.height / 2; };
const lineY = await volY(s.main[0].id);
await drag(b.x + b.width / 2, lineY, 0, 25);
s = await S();
ok('dragging the line down lowers the volume', near(s.main[0].vol, 0.5, 0.05) && near(s.main[0].s, 0), `vol ${s.main[0].vol}`);
await win.evaluate(() => window.__moa.store.getState().undo());
s = await S();
ok('undo restores it in one step', s.main[0].vol === 1);
// sideways on the line still moves the clip
await drag(b.x + b.width / 2, lineY, b.width * 1.2, 2);
s = await S();
ok('sideways drag on the line moves the clip', s.main[0].in === 2 && s.main.every((c) => c.vol === 1), show(s));
// ⌥-click adds points, dragging a point
await setup(); s = await S(); b = await boxOf(s.main[0].id);
await win.keyboard.down('Alt');
for (const f of [0.25, 0.75]) { await win.mouse.click(b.x + b.width * f, await volY(s.main[0].id)); await win.waitForTimeout(80); }
await win.keyboard.up('Alt');
s = await S();
ok('⌥-click adds points', s.main[0].keys?.length === 2, JSON.stringify(s.main[0].keys));
const k2 = await win.locator(`.clip[data-clip="${s.main[0].id}"] .vol-key`).nth(1).boundingBox();
await drag(k2.x + k2.width / 2, k2.y + k2.height / 2, 0, 50, () => win.screenshot({ path: '/tmp/look/feel-vol.png' }));
s = await S();
ok('dragging a point changes only it', near(s.main[0].keys[1].v, 0, 0.05) && s.main[0].keys[0].v === 1, JSON.stringify(s.main[0].keys));
// split keeps the line on the sound
await win.evaluate(() => { const { store, actions } = window.__moa; store.getState().select(null); store.getState().setTime(1); actions.splitAtPlayhead(); });
s = await S();
const at = (c, t) => { const k = c.keys; if (t <= k[0].t) return k[0].v; for (let i = 1; i < k.length; i++) if (t <= k[i].t) return k[i - 1].v + (k[i].v - k[i - 1].v) * (t - k[i - 1].t) / (k[i].t - k[i - 1].t); return k.at(-1).v; };
ok('split: the line continues across the cut', near(at(s.main[0], 1), 0.5, 0.06) && near(at(s.main[1], 0), 0.5, 0.06), `${at(s.main[0], 1)} ${at(s.main[1], 0)}`);
await win.locator('.vol-key').first().dblclick(); await win.waitForTimeout(80);
ok('double-click removes a point', (await S()).main[0].keys?.length === 1, JSON.stringify((await S()).main[0].keys));
// a range: only that part changes; exported loudness follows
await setup(); s = await S(); b = await boxOf(s.main[1].id);
await win.evaluate(() => window.__moa.store.getState().setRange({ a: 2.5, b: 3.5 }));
await drag(b.x + b.width / 2, await volY(s.main[0].id), 0, 40);
s = await S();
ok('range + drag makes four points', s.main[1].keys?.length === 4 && near(at(s.main[1], 1), 0.2, 0.05) && near(at(s.main[1], 0.2), 1), JSON.stringify(s.main[1].keys));
const exp = (out) => win.evaluate(async (out) => { const p = window.__moa.store.getState().project; await window.__moaExport(p, { outPath: out, width: 320, height: 180, fps: 30, quality: 'low' }, () => {}).promise; }, out);
const vol = (f, a, d) => +/mean_volume: (-?[\d.]+)/.exec(execFileSync('sh', ['-c', `ffmpeg -hide_banner -ss ${a} -t ${d} -i ${f} -af volumedetect -f null - 2>&1`]).toString())[1];
await exp('/tmp/look/feel-vol.mp4');
const full = vol('/tmp/look/feel-vol.mp4', 0.5, 1), dip = vol('/tmp/look/feel-vol.mp4', 2.8, 0.4), after = vol('/tmp/look/feel-vol.mp4', 3.7, 1);
ok('export: the range is quieter, the rest is not', near(dip - full, 20 * Math.log10(at(s.main[1], 1)), 1) && near(after, full, 0.5), `full ${full} dip ${dip} after ${after}`);
// the same clips inside a compound with its own line
await win.evaluate(() => { const { store } = window.__moa; const st = store.getState(); st.setRange(null); st.setMulti(st.project.tracks[0].clips.map((c) => c.id)); });
await win.keyboard.press('Alt+KeyG'); await win.waitForTimeout(300);
await win.evaluate(() => window.__moa.store.getState().update((p) => { const c = p.tracks[0].clips[0]; c.keyframes.volume = [{ t: 4, v: 1 }, { t: 4.01, v: 0.1 }]; }));
const segs = await win.evaluate(() => window.__moaCollectAudio(window.__moa.store.getState().project));
await exp('/tmp/look/feel-cmp.mp4');
const c1 = vol('/tmp/look/feel-cmp.mp4', 0.5, 1), c2 = vol('/tmp/look/feel-cmp.mp4', 2.8, 0.4), c3 = vol('/tmp/look/feel-cmp.mp4', 4.5, 1);
ok('compound: inner and outer lines both apply', near(c1, full, 0.5) && near(c2, dip, 0.5) && near(c3, full - 20, 1), `${c1} ${c2} ${c3} (${segs.length} parts)`);
ok('compound clips show a volume line', await win.locator('.clip-compound .vol-line').count() === 1);

// ---------- position tool ----------
await setup(); s = await S();
await tool('KeyP');
b = await boxOf(s.main[1].id);
let z = s.zoom;
await win.evaluate(() => window.__moa.store.getState().setSnap(false));
await drag(b.x + 30, b.y + 25, z * 2.5, 0);
s = await S();
ok('P: the clip lands where dropped, its old place stays empty', s.main.length === 4 && s.main[1].gap && near(s.main[1].d, 2) && s.main[2].in === 4 && near(s.main[2].d, 0.5, 0.05) && near(s.main[3].s, 4.5, 0.05), show(s));
ok('P: title on it goes along, others stay', near(s.caps.B, 5, 0.05) && s.caps.A === 0.5 && s.caps.C === 4.5, JSON.stringify(s.caps));
await win.screenshot({ path: '/tmp/look/feel-pos.png' });
await exp('/tmp/look/feel-gap.mp4');
const px = execFileSync('ffmpeg', ['-v', 'error', '-ss', '3', '-i', '/tmp/look/feel-gap.mp4', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
ok('export: the empty space is black', px.reduce((a, x) => a + x, 0) / px.length < 20, String(px.reduce((a, x) => a + x, 0) / px.length));
// deleting the empty space pulls everything back
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(st.project.tracks[0].clips[1].id); });
await win.keyboard.press('Backspace');
s = await S();
ok('⌫ on the empty space closes it', !s.main.some((c) => c.gap) && near(s.main[1].s, 2), show(s));
// trimming with P leaves a gap
await setup(); s = await S();
await tool('KeyP');
b = await boxOf(s.main[0].id);
await drag(b.x + b.width - 3, b.y + 25, -z * 1, 0);
s = await S();
ok('P: trimming leaves a gap, later clips stay', near(s.main[0].d, 1, 0.05) && s.main[1].gap && near(s.main[2].s, 2) && s.caps.B === 2.5, show(s));
await tool('KeyA');
await win.evaluate(() => window.__moa.store.getState().setSnap(true));
// , . slide a main clip between its neighbours
await setup(); s = await S();
await win.evaluate((id) => window.__moa.store.getState().select(id), s.main[1].id);
await win.keyboard.press('Shift+Period');
s = await S();
ok('. slides: neighbours adjust, no hole or overlap', near(s.main[0].d, 2 + 1 / 3, 0.001) && near(s.main[1].s, 2 + 1 / 3, 0.001) && near(s.main[2].in, 4 + 1 / 3, 0.001) && near(s.main[2].s + s.main[2].d, 6, 0.001), show(s));
ok('slide: its caption goes along', near(s.caps.B, 2.5 + 1 / 3, 0.01) && near(s.caps.A, 0.5), JSON.stringify(s.caps));

// ---------- detached sound and B-roll follow ----------
const synced = (s) => s.audio.length && s.audio.every((a) => { const m = s.main.find((c) => a.s >= c.s - 1e-3 && a.s + a.d <= c.s + c.d + 1e-3); return m ? near(a.in - a.s, m.in - m.s, 0.002) : s.main.some((c) => near(a.in - a.s, c.in - c.s, 0.002)); });
await setup({ detach: true }); s = await S();
b = await boxOf(s.main[0].id); z = s.zoom;
let panes = 0;
await drag(b.x + b.width - 3, b.y + 25, -z * 1, 0, async () => { await win.waitForTimeout(700); panes = await win.locator('.trim-pane canvas').count(); await win.screenshot({ path: '/tmp/look/feel-trim.png' }); });
s = await S();
const total = s.audio.reduce((a, c) => a + c.d, 0);
ok('trim: detached sound is cut the same', synced(s) && near(total, s.main.reduce((a, c) => a + c.d, 0), 0.01), show(s) + ' | ' + show({ main: s.audio }));
ok('two pictures while trimming, gone after', panes === 2 && await win.locator('.trim-view').count() === 0);
b = await boxOf(s.main[0].id);
await drag(b.x + b.width - 3, b.y + 25, z * 0.5, 0);
s = await S();
ok('making it longer again brings the sound back', synced(s) && near(s.audio.reduce((a, c) => a + c.d, 0), s.main.reduce((a, c) => a + c.d, 0), 0.01), show(s) + ' | ' + show({ main: s.audio }));
await setup({ detach: true }); s = await S();
await win.evaluate((id) => { const { store, actions } = window.__moa; store.getState().select(id); store.getState().setTime(3); actions.trimToPlayhead('left'); }, s.main[1].id);
s = await S();
ok('⌥[: detached sound in sync', synced(s) && near(s.audio.reduce((a, c) => a + c.d, 0), 5, 0.01), show(s) + ' | ' + show({ main: s.audio }));
// B-roll inside one clip is shortened with it; music over everything keeps its length
await setup(); 
await win.evaluate(() => { const { store, actions } = window.__moa; const st = store.getState; st().setTime(0); st().selectMedia(window.__m[1].id); st().setTime(2.5); actions.editSelectedMedia('connect'); st().update((p) => { for (const t of p.tracks.slice(1)) for (const c of t.clips) if (c.mediaId) c.duration = 1; }); actions.addMediaToTimeline(window.__m[2], 0); });
s = await S();
await win.evaluate((id) => { const { store, actions } = window.__moa; store.getState().select(id); store.getState().setTime(3); actions.trimToPlayhead('right'); }, s.main[1].id);
s = await S();
ok('B-roll over a cut-away part is shortened', near(s.over[0].s, 2.5) && near(s.over[0].d, 0.5), show({ main: s.over }));
ok('music keeps playing whole', s.audio.length === 1 && near(s.audio[0].d, 15, 0.1) && s.audio[0].s === 0, show({ main: s.audio }));

// roll with the trim tool shows both sides
await setup(); s = await S(); b = await boxOf(s.main[0].id);
await tool('KeyT');
let caps2 = [];
await drag(b.x + b.width - 3, b.y + 25, s.zoom * 0.5, 0, async () => { await win.waitForTimeout(300); caps2 = await win.locator('.trim-pane figcaption').allTextContents(); });
ok('roll shows the two sides of the cut', caps2.length === 2 && caps2[0].includes('앞') && caps2[1].includes('뒤'), caps2.join(' / '));
await tool('KeyA');
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
