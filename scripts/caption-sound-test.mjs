// After making automatic captions, the video's sound must still play (uses a stand-in recogniser, no download).
import { _electron as electron } from 'playwright';
const [mediaDir = '/tmp/moa-test'] = process.argv.slice(2);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-capsound' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
win.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 200)); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
await win.evaluate(async (dir) => {
  const { actions } = window.__moa;
  const [a] = await actions.importMedia([dir + '/clip1.mp4']);
  actions.addMediaToTimeline(a, 0);
}, mediaDir);
const sound = async (label) => {
  const r = await win.evaluate(async () => {
    const { store } = window.__moa;
    store.getState().setTime(0.5);
    store.getState().setPlaying(true);
    await new Promise((r) => setTimeout(r, 1500));
    const els = [...document.querySelectorAll('video, audio')];
    const all = window.__moaMediaEls?.() ?? els;
    const info = all.map((e) => ({ tag: e.tagName, muted: e.muted, vol: +e.volume.toFixed(2), paused: e.paused, t: +e.currentTime.toFixed(2), file: (e.dataset.file || '').split('/').pop() }));
    store.getState().setPlaying(false);
    return info;
  });
  console.log(label, JSON.stringify(r));
  return r;
};
const before = await sound('before');
await win.evaluate(async () => {
  const { useTestRecognizer, autoCaptions } = window.__moaCaptions;
  useTestRecognizer(async (pcm) => ({ text: '테스트', chunks: [{ timestamp: [0.2, 1.5], text: '테스트 자막' }] }));
  const { store } = window.__moa;
  const off = store.subscribe((s, p) => { if (s.toast && s.toast !== p.toast) console.warn('toast: ' + s.toast); });
  await autoCaptions({ model: 'test', language: 'korean' });
  off();
});
const caps = await win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + ':' + t.clips.length + (t.muted ? ' muted' : '')).join(' | '));
console.log('tracks', caps);
const after = await sound('after');
const playing = (list) => list.some((e) => !e.muted && e.vol > 0 && !e.paused);
ok('sound before captions', playing(before));
ok('sound after captions', playing(after));
await app.close();
