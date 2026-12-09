// Beat detection on a 128 BPM click track, cut on beats, fit photo lengths to beats, M markers.
// Needs /tmp/moa-test/clicks.wav (a click every 0.46875 s) and photo.png.
import { _electron as electron } from 'playwright';
const [mediaDir = '/tmp/moa-test'] = process.argv.slice(2);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-beatdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const P = 0.46875;
const r = await win.evaluate(async ([dir]) => {
  const { actions, store } = window.__moa;
  const B = window.__moaBeats;
  const [ph, ph2, ph3, music] = await actions.importMedia([dir + '/photo.png', dir + '/clip1.mp4', dir + '/photo.png', dir + '/clicks.wav']);
  actions.addMediaToTimeline(ph, 0);
  actions.addMediaToTimeline(ph2, 0);
  actions.addMediaToTimeline(ph3, 0);
  actions.addMediaToTimeline(music, 0);
  const st = () => store.getState();
  const musicClip = st().project.tracks.find((t) => t.kind === 'audio').clips[0];
  await B.findBeats(musicClip.id, 1);
  const beats = st().project.markers.filter((m) => m.beat).map((m) => m.t);
  B.fitClipsToBeats();
  const main = st().project.tracks.find((t) => t.kind === 'video');
  const ends = main.clips.map((c) => +(c.start + c.duration).toFixed(3));
  const before = main.clips.length;
  B.cutAtBeats();
  const after = st().project.tracks.find((t) => t.kind === 'video').clips.length;
  st().setTime(1.234);
  B.addMarkerAtPlayhead();
  const userMarks = st().project.markers.filter((m) => !m.beat).length;
  B.addMarkerAtPlayhead();
  const userMarks2 = st().project.markers.filter((m) => !m.beat).length;
  B.addMarkerAtPlayhead();
  await new Promise((r) => setTimeout(r, 300));
  return { beats, ends, before, after, userMarks, userMarks2, dots: document.querySelectorAll('.ruler .beat-mark').length, flags: document.querySelectorAll('.ruler .user-mark').length };
}, [mediaDir]);
const err = r.beats.slice(1, -1).map((t) => { const k = Math.round(t / P); return Math.abs(t - k * P); });
const maxErr = Math.max(...err);
ok('beats found', r.beats.length >= 28, `${r.beats.length} beats, first ${r.beats.slice(0, 4).join(' ')}`);
ok('beats on the clicks (±40ms)', maxErr < 0.04, `max err ${(maxErr * 1000).toFixed(0)}ms`);
ok('clip ends on beats', r.ends.every((e) => r.beats.some((b) => Math.abs(b - e) < 0.002)), r.ends.join(' '));
ok('cut at beats', r.after > r.before, `${r.before} -> ${r.after}`);
ok('M marker toggles', r.userMarks === 1 && r.userMarks2 === 0);
ok('ruler shows beats and marker', r.dots === r.beats.length && r.flags === 1, `${r.dots} dots, ${r.flags} flag`);
await app.close();
