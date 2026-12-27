// Speed curves and stabilization. Needs /tmp/moa-test/clip1.mp4 (6 s, with sound) and shaky.mp4 (shaky pan of a photo).
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const ff = createRequire(import.meta.url)('ffmpeg-static');
const [mediaDir = '/tmp/moa-test'] = process.argv.slice(2);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-motiondata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
// average frame-to-frame difference (lower = steadier)
const motion = (file) => {
  const out = execFileSync(ff, ['-hide_banner', '-i', file, '-vf', 'scale=320:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  return out;
};
const r = await win.evaluate(async ([dir]) => {
  const { actions, store } = window.__moa;
  const st = () => store.getState();
  const [clip, shaky] = await actions.importMedia([dir + '/clip1.mp4', dir + '/shaky.mp4']);
  actions.addMediaToTimeline(clip, 0);
  actions.addMediaToTimeline(shaky, 99); // after the first clip
  const main = () => st().project.tracks.find((t) => t.kind === 'video');
  const id = main().clips[0].id, id2 = main().clips[1].id;
  const d0 = main().clips[0].duration;
  await actions.setSpeedCurve(id, 'hero');
  const c1 = main().clips[0];
  const m1 = st().project.media.find((m) => m.id === c1.mediaId);
  const res = { d0, dCurve: c1.duration, curveMedia: m1.name, curvePath: m1.path, start2: main().clips[1].start };
  await actions.setSpeedCurve(id, 'none');
  res.dBack = main().clips[0].duration;
  res.backMedia = main().clips[0].mediaId === clip.id;
  await actions.setStabilize(id2, 2);
  const c2 = main().clips.find((c) => c.id === id2);
  const m2 = st().project.media.find((m) => m.id === c2.mediaId);
  res.stabPath = m2.path; res.stabLevel = c2.stab?.level; res.stabDur = m2.duration;
  await actions.setStabilize(id2, 0);
  res.stabOff = main().clips.find((c) => c.id === id2).mediaId === shaky.id;
  return res;
}, [mediaDir]);
// hero: span 6 s, speeds [1.5,1.5,.3,.3,1.5,1.5] -> longer than 6 s
ok('speed curve changes length', r.dCurve > r.d0 + 1, `${r.d0.toFixed(2)} -> ${r.dCurve.toFixed(2)} (${r.curveMedia})`);
ok('next clip follows (magnetic)', Math.abs(r.start2 - r.dCurve) < 0.01, `${r.start2}`);
ok('curve removed restores', Math.abs(r.dBack - r.d0) < 0.01 && r.backMedia);
const hasAudio = execFileSync(ff, ['-hide_banner', '-i', r.curvePath, '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }) && true;
const probe = (f) => { try { execFileSync(ff, ['-hide_banner', '-i', f], { stdio: 'pipe' }); } catch (e) { return e.stderr.toString(); } };
ok('curve file has sound', /Audio:/.test(probe(r.curvePath)), (/Duration: [\d:.]+/.exec(probe(r.curvePath)) || [''])[0]);
const avg = (file) => {
  let s = '';
  try { s = execFileSync(ff, ['-hide_banner', '-i', file, '-vf', 'scale=320:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) { s = String(e.stdout); }
  const v = [...s.matchAll(/YAVG=([\d.]+)/g)].map((m) => +m[1]);
  return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
};
const before = avg(mediaDir + '/shaky.mp4'), after = avg(r.stabPath);
ok('stabilized file is steadier', after < before * 0.75, `motion ${before.toFixed(2)} -> ${after.toFixed(2)}, level ${r.stabLevel}, ${r.stabDur?.toFixed(2)}s`);
ok('stabilize off restores', r.stabOff);
await app.close();
