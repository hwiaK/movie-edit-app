// Things that quietly went wrong in everyday use (found by going through every feature, Dec 2026).
// Needs scripts/make-test-media.mjs. usage: node scripts/audit-test.mjs [edit|compound|media|files|big|talk] …
import { _electron as electron } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const groups = process.argv.slice(2);
const want = (g) => !groups.length || groups.includes(g);
const out = fs.mkdtempSync('/tmp/moa-audit-');
const args = ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '.'];
const app = await electron.launch({ args, env: { ...process.env, MOA_USER_DATA: out + '/userdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => { fails++; console.log('FAIL [pageerror]', e.message); });
await win.waitForSelector('.home');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${typeof x === 'string' ? x : JSON.stringify(x)}`); };
const near = (a, b, e = 0.05) => Math.abs(a - b) <= e;
/** runs a check; an exception is a failure of that check only */
const step = async (nm, fn) => { try { await fn(); } catch (e) { ok(nm, false, String(e.message ?? e).split('\n')[0].slice(0, 200)); } };
const fresh = async () => {
  if (await win.$('.brand')) { await win.evaluate(() => window.__moa.store.setState({ exportOpen: false, busy: null })); await win.click('.brand'); }
  await win.waitForSelector('.home');
  await win.click('.big-create');
  await win.waitForSelector('.editor');
  await win.evaluate(() => {
    const { store } = window.__moa;
    window.S = store.getState;
    window.mainOf = () => S().project.tracks.find((t) => t.kind === 'video').clips;
    window.all = () => S().project.tracks.flatMap((t) => t.clips);
    window.caps = () => all().filter((c) => c.text).map((c) => [c.text.content, +c.start.toFixed(3), +c.duration.toFixed(3)]);
    window.r3 = (cs) => cs.map((c) => [c.start, c.duration, c.in].map((x) => +x.toFixed(3)));
    window.cap = (t, d, txt) => { S().setTime(t); window.__moa.actions.addText('caption', txt, true); const id = S().selectedId; S().update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.duration = d; }); return id; };
  });
};
const exportTo = (f, w = 320, h = 180) => win.evaluate(([f, w, h]) => window.__moaExport(S().project, { outPath: f, width: w, height: h, fps: 30, quality: 'medium' }, () => {}).promise.then(() => 'ok', (e) => 'fail: ' + e.message), [f, w, h]);
/** average colour of the frame at t */
const rgb = (f, t, crop = '') => [...execFileSync(ffmpeg, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', `${crop ? crop + ',' : ''}scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
/** loudness (dB) of a part of a file, optionally around one tone */
const db = (f, a, d, hz) => +/mean_volume: (-?[\d.]+|-inf)/.exec(spawnSync(ffmpeg, ['-hide_banner', '-ss', String(a), '-t', String(d), '-i', f, '-af', `${hz ? `bandpass=f=${hz}:width_type=h:w=40,` : ''}volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1];

if (want('edit')) {
  await fresh();
  await win.evaluate(async () => {
    const { actions } = window.__moa;
    window.M = await actions.importMedia(['/tmp/look/long.mp4', '/tmp/look/v.mp4', '/tmp/look/m.wav', '/tmp/moa-test/photo.png']);
  });
  const reset = () => win.evaluate(() => {
    const { actions } = window.__moa;
    S().select(null);
    S().update((p) => { const m = p.tracks.find((t) => t.kind === 'video'); m.clips = []; m.locked = false; p.tracks = [m]; });
    actions.addMediaToTimeline(M[0], 0);
    for (const t of [4, 8, 12]) { S().setTime(t); actions.splitAtPlayhead(); }
    S().select(null);
  });
  await step('speed ×2 on a main clip', async () => {
    await reset();
    const r = await win.evaluate(() => { cap(9, 1, 'C'); S().select(mainOf()[0].id); });
    await win.click('.insp-tabs button:has-text("속도")');
    await win.click('.speed-chips button:has-text("2x")');
    const a = await win.evaluate(() => ({ main: r3(mainOf()), caps: caps() }));
    ok('speed ×2 on a main clip leaves no hole', near(a.main[1][0], 2), a.main);
    ok('…and later captions stay with their picture', near(a.caps[0][1], 7), a.caps);
    await win.evaluate(() => S().undo());
    // the same with the slider
    await win.$eval('.slider-row input[type=range]', (el) => { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '1'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    const b = await win.evaluate(() => ({ main: r3(mainOf()), caps: caps() }));
    ok('speed slider: no hole, captions follow', near(b.main[1][0], 2) && near(b.caps[0][1], 7), b);
  });
  await step('duplicate', async () => {
    await reset();
    const r = await win.evaluate(() => { cap(9, 1, 'C'); S().setMulti([mainOf()[0].id, mainOf()[1].id]); window.__moa.actions.duplicateSelected(); return { main: r3(mainOf()), caps: caps() }; });
    ok('⌘D copies every selected clip', r.main.length === 6, r.main);
    ok('…and later captions move along', near(r.caps[0][1], 17), r.caps);
  });
  await step('paste', async () => {
    await reset();
    const r = await win.evaluate(() => { cap(9, 1, 'C'); S().select(mainOf()[0].id); window.__moa.actions.copySelected(); S().setTime(8); window.__moa.actions.paste(); return { main: r3(mainOf()), tracks: S().project.tracks.length, caps: caps() }; });
    ok('⌘V puts a main clip into the main track at the playhead', r.main.length === 5 && near(r.main[2][0], 8) && near(r.main[2][2], 0) && near(r.main[3][0], 12), r.main);
    ok('…captions after it move along', near(r.caps[0][1], 13), r.caps);
  });
  await step('paste in another project', async () => {
    await reset();
    await win.evaluate(() => { S().select(mainOf()[1].id); window.__moa.actions.copySelected(); });
    await fresh();
    const r = await win.evaluate(() => { window.__moa.actions.paste(); const c = mainOf()[0]; return { n: mainOf().length, media: !!S().project.media.find((m) => m.id === c?.mediaId) }; });
    ok('pasting into another project brings the video along', r.n === 1 && r.media, r);
    await win.evaluate(async () => { window.M = await window.__moa.actions.importMedia(['/tmp/look/long.mp4', '/tmp/look/v.mp4', '/tmp/look/m.wav', '/tmp/moa-test/photo.png']); });
  });
  await step('freeze frame', async () => {
    await reset();
    await win.evaluate(() => { cap(1.5, 1, '큰 글자'); cap(9, 1, 'C'); S().select(mainOf()[0].id); S().setTime(2); });
    await win.waitForTimeout(500);
    const r = await win.evaluate(async () => {
      const { actions } = window.__moa;
      await actions.freezeFrame(document.querySelector('.preview-canvas-wrap canvas'));
      const still = mainOf().find((c) => S().project.media.find((m) => m.id === c.mediaId)?.kind === 'image');
      const m = S().project.media.find((m) => m.id === still?.mediaId);
      // is the caption burnt into the picture? (white text near the bottom)
      let white = -1;
      if (m) {
        const img = new Image(); img.crossOrigin = 'anonymous'; img.src = 'moa://file/' + encodeURIComponent(m.playPath); await img.decode();
        const cv = new OffscreenCanvas(img.width, img.height), x = cv.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(img.width * 0.3, img.height * 0.78, img.width * 0.4, img.height * 0.12).data;
        white = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white++;
      }
      return { main: r3(mainOf()), size: m && [m.width, m.height], white, caps: caps() };
    });
    ok('freeze frame has only the clip in it, not the captions', r.white >= 0 && r.white < 60, r.white);
    ok('…at full picture size', r.size?.[0] >= 640, r.size);
    ok('…and later captions move along', near(r.caps.find((c) => c[0] === 'C')[1], 11), r.caps);
  });
  await step('locked tracks', async () => {
    await reset();
    const r = await win.evaluate(() => {
      const { actions } = window.__moa;
      cap(1, 1, 'L'); S().update((p) => { p.tracks.find((t) => t.clips.some((c) => c.text)).locked = true; });
      S().setMulti(all().filter((c) => c.text).map((c) => c.id)); actions.deleteSelected();
      const kept = caps().length;
      S().setTime(1.5); S().select(all().find((c) => c.text)?.id ?? null); actions.splitAtPlayhead();
      return { kept, n: caps().length };
    });
    ok('a locked track cannot be deleted or cut', r.kept === 1 && r.n === 1, r);
  });
  await step('undo', async () => {
    await reset();
    const n0 = await win.evaluate(() => { window.__moa.actions.addText('plain', '원래'); S().update((p) => { p.background = '#112233'; }); return S().past.length; });
    await win.click('.insp-tabs button:has-text("텍스트")');
    await win.click('#text-content-input');
    await win.evaluate(() => { document.activeElement.blur(); S().undo(); });
    ok('⌘Z undoes something the first time after clicking into the text box', await win.evaluate(() => S().project.background) !== '#112233');
  });
  await step('keys behind the export window', async () => {
    await reset();
    await win.evaluate(() => { S().select(mainOf()[0].id); S().setExportOpen(true); });
    await win.waitForSelector('.export-modal');
    await win.keyboard.press('Backspace');
    ok('keys do not edit the timeline behind the export window', await win.evaluate(() => mainOf().length) === 4);
    await win.keyboard.press('Escape');
    ok('Esc closes the export window', !(await win.$('.export-modal')));
    await win.evaluate(() => S().setExportOpen(false));
  });
  await step('beats', async () => {
    await reset();
    const r = await win.evaluate(() => { cap(9, 1, 'C'); S().update((p) => { p.markers = [3, 6, 9, 12].map((t) => ({ t })); }); window.__moaBeats.fitClipsToBeats(); return { main: r3(mainOf()), caps: caps() }; });
    ok('fit clips to beats: captions follow', near(r.caps[0][1], r.main[2][0] + 1, 0.06), r);
  });
  await step('replace', async () => {
    await reset();
    const r = await win.evaluate(async () => { cap(9, 1, 'C'); await window.__moa.actions.replaceClipMedia(mainOf()[0].id, M[1]); return { main: r3(mainOf()), caps: caps() }; });
    ok('replace with a shorter video: captions follow', near(r.main[1][0], 3) && near(r.caps[0][1], 8), r);
  });
  await step('multi filter / volume', async () => {
    await reset();
    const r = await win.evaluate(() => { const ids = mainOf().slice(0, 2).map((c) => c.id); S().setMulti(ids); window.__moa.actions.applyFilterPreset('mono'); window.__moa.actions.changeVolumeDb(-6); return mainOf().map((c) => [c.filter.preset, +c.volume.toFixed(2)]); });
    ok('filter and volume keys change every selected clip', r[0][0] === 'mono' && r[1][0] === 'mono' && near(r[0][1], 0.5) && near(r[1][1], 0.5) && r[2][0] === null, r);
  });
  await step('volume over 100%', async () => {
    await reset();
    await win.evaluate(() => { S().update((p) => { for (const c of p.tracks[0].clips) c.volume = 2; }); S().setTime(0.5); });
    await win.waitForTimeout(500);
    const g = await win.evaluate(() => window.__moaPreviewGain?.() ?? null);
    ok('volume over 100% is really louder in the preview', g >= 1.9, String(g));
  });
}

if (want('compound')) {
  await fresh();
  await win.evaluate(async () => {
    const { actions } = window.__moa;
    window.M = await actions.importMedia(['/tmp/look/long.mp4', '/tmp/look/v.mp4', '/tmp/look/m.wav']);
    actions.addMediaToTimeline(M[0], 0);
    S().select(mainOf()[0].id);
  });
  await win.keyboard.press('Alt+g');
  await win.evaluate(() => { for (const t of [5, 10]) { S().setTime(t); window.__moa.actions.splitAtPlayhead(); } });
  await step('compound transition/filter', async () => {
    const r = await win.evaluate(() => {
      const { actions } = window.__moa;
      S().select(mainOf()[1].id); actions.applyTransition('fade', 0.6); actions.applyFilterPreset('mono');
      return { n: mainOf().length, tr: mainOf()[1].transition?.type, f: mainOf()[1].filter.preset };
    });
    ok('compound clips take a transition', r.tr === 'fade', r);
    ok('compound clips take a filter', r.f === 'mono', r);
    const tabs = await win.$$eval('.insp-tabs button', (b) => b.map((x) => x.textContent));
    ok('compound clips have sound, speed, filter and transition settings', ['오디오', '속도', '필터·조정', '전환'].every((t) => tabs.includes(t)), tabs);
  });
  await step('compound fade', async () => {
    await win.evaluate(() => { S().update((p) => { const c = p.tracks[0].clips[0]; c.fadeIn = 2; }); });
    const f = out + '/cfade.mp4';
    const r = await exportTo(f);
    const a = db(f, 0.1, 0.3), b = db(f, 3, 1);
    ok('sound fade on a compound clip works in the export', r === 'ok' && a < b - 10, `${r} ${a} vs ${b}`);
  });
  await step('shorts from compounds', async () => {
    const r = await win.evaluate(() => {
      const p = window.__moaShorts.shortProject(S().project, 6, 9, 'x', { fill: true, captions: true });
      const c = p.tracks.find((t) => t.kind === 'video').clips[0];
      return { in: c.in, media: p.media.length, name: Object.keys(p.compounds ?? {}).length };
    });
    ok('a short from a compound clip starts at the right place', near(r.in, 6), r);
    ok('…and keeps its video', r.media > 0, r);
  });
  await step('template from compounds', async () => {
    const r = await win.evaluate(async () => { const t = await window.__moa.templateFromProject(S().project, 't', ''); return { slots: t.slots.length, compounds: t.tracks.flatMap((x) => x.clips).filter((c) => c.compound).length }; });
    ok('a template from compound clips has slots', r.slots >= 3 && r.compounds === 0, r);
  });
  await step('compound speed', async () => {
    const has = await win.$('.insp-tabs button:has-text("속도")');
    ok('compound speed setting exists', !!has);
    if (!has) return;
    await win.evaluate(() => { S().update((p) => { const t = p.tracks[0]; t.clips = [t.clips[0]]; Object.assign(t.clips[0], { fadeIn: 0, duration: 4, in: 2 }); }); S().select(mainOf()[0].id); });
    await win.click('.insp-tabs button:has-text("속도")');
    await win.click('.speed-chips button:has-text("2x")');
    const c = await win.evaluate(() => r3(mainOf())[0]);
    ok('compound ×2 is half as long', near(c[1], 2), c);
    const seg = await win.evaluate(() => window.__moaCollectAudio(S().project));
    ok('…and its sound plays at double speed from the right place', seg.length === 1 && near(seg[0].in, 2) && near(seg[0].out, 6) && seg[0].speed === 2, seg);
    await exportTo(out + '/cs.mp4', 640, 360);
    // same picture as the plain video at 4 s
    const psnr = /average:([\d.]+|inf)/.exec(spawnSync(ffmpeg, ['-hide_banner', '-ss', '1', '-i', out + '/cs.mp4', '-ss', '4', '-i', '/tmp/look/long.mp4', '-frames:v', '1', '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1];
    ok('…and shows the right moment', psnr === 'inf' || +psnr > 24, psnr);
  });
  await step('compound blur background', async () => {
    await win.evaluate(() => { S().update((p) => { p.background = 'blur'; p.width = 1080; p.height = 1920; p.tracks[0].clips[0].speed = 1; }); });
    await exportTo(out + '/bg.mp4', 180, 320);
    const c = rgb(out + '/bg.mp4', 0.5, 'crop=iw:ih/6:0:0');
    ok('blurred background also works behind compound clips', c.reduce((a, b) => a + b) > 60, c);
  });
}

if (want('media')) {
  await fresh();
  const setup = () => win.evaluate(async () => {
    window.M ??= await window.__moa.actions.importMedia(['/tmp/ramp.mp4']);
    S().update((p) => { p.tracks[0].clips = []; });
    window.__moa.actions.addMediaToTimeline(M[0], 0);
    S().setTime(4); window.__moa.actions.splitAtPlayhead();
    S().update((p) => { p.tracks[0].clips = [p.tracks[0].clips[1]]; p.tracks[0].clips[0].start = 0; p.tracks[0].clips[0].duration = 3; });
    S().select(mainOf()[0].id);
    return mainOf()[0].id;
  });
  // 0-4 s: 300 Hz, 4-8 s: 1200 Hz, picture red then blue
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=4', '-f', 'lavfi', '-i', 'sine=f=1200:r=48000:d=4', '-filter_complex', '[0][2][1][3]concat=n=2:v=1:a=1[v][a]', '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '/tmp/ramp.mp4']);
  fs.mkdirSync(out + '/userdata/luts', { recursive: true });
  let cube = 'LUT_3D_SIZE 2\n'; for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) cube += `${b} ${g} ${r}\n`;
  fs.writeFileSync(out + '/userdata/luts/lut-00000000000000aa.cube', cube);
  await step('voice effect export', async () => {
    const id = await setup();
    await win.evaluate((id) => window.__moa.actions.setVoice(id, 'none', true), id);
    const r = await exportTo(out + '/v1.mp4');
    const c = rgb(out + '/v1.mp4', 1);
    ok('a clip with a voice effect still has its picture in the export', r === 'ok' && c[2] > 150, [r, c]);
    ok('…and the right sound', db(out + '/v1.mp4', 0.5, 1, 1200) > db(out + '/v1.mp4', 0.5, 1, 300) + 10);
  });
  await step('voice + stabilize', async () => {
    const id = await setup();
    await win.evaluate(async (id) => { await window.__moa.actions.setVoice(id, 'none', true); await window.__moa.actions.setStabilize(id, 1); }, id);
    const r = await exportTo(out + '/v2.mp4');
    ok('voice effect + stabilization: the sound stays in place', r === 'ok' && db(out + '/v2.mp4', 0.5, 1, 1200) > db(out + '/v2.mp4', 0.5, 1, 300) + 10, r);
  });
  await step('LUT + stabilize', async () => {
    const id = await setup();
    const r = await win.evaluate(async (id) => {
      const { actions } = window.__moa;
      await actions.setLut(id, { id: 'lut-00000000000000aa', name: 'swap' }); await actions.setStabilize(id, 1);
      const both = structuredClone(mainOf()[0]);
      await actions.setLut(id, null);
      const c = structuredClone(mainOf()[0]);
      return { both: [both.lut?.id, both.stab?.level], after: [c.lut, c.stab?.level, c.in], name: S().project.media.find((m) => m.id === c.mediaId).name };
    }, id);
    await exportTo(out + '/v3.mp4');
    const c = rgb(out + '/v3.mp4', 1);
    ok('taking the LUT off keeps the stabilization and the right part', c[2] > 150 && c[0] < 90 && r.after[1] === 1 && /보정/.test(r.name), [r, c]);
  });
  await step('LUT then stab off', async () => {
    const id = await setup();
    await win.evaluate(async (id) => { const { actions } = window.__moa; await actions.setLut(id, { id: 'lut-00000000000000aa', name: 'swap' }); await actions.setStabilize(id, 1); await actions.setStabilize(id, 0); }, id);
    await exportTo(out + '/v4.mp4');
    const c = rgb(out + '/v4.mp4', 1), l = await win.evaluate(() => mainOf()[0].lut?.id);
    ok('taking the stabilization off keeps the LUT', c[0] > 150 && c[2] < 90 && !!l, [l, c]);
  });
  await step('reverse', async () => {
    const id = await setup();
    await win.evaluate(async (id) => { const { actions } = window.__moa; S().update((p) => { const c = p.tracks[0].clips[0]; c.in = 2; c.duration = 4; }); await actions.setVoice(id, 'none', true); await actions.reverseClip(id); }, id);
    await exportTo(out + '/v5.mp4');
    const a = rgb(out + '/v5.mp4', 1), b = rgb(out + '/v5.mp4', 3);
    ok('reverse: picture backwards', a[2] > 150 && b[0] > 150, [a, b]);
    ok('reverse with a voice effect: sound backwards too', db(out + '/v5.mp4', 0.5, 1, 1200) > db(out + '/v5.mp4', 0.5, 1, 300) + 10);
  });
}

if (want('files')) {
  await fresh();
  await step('export over a source file', async () => {
    fs.copyFileSync('/tmp/look/v.mp4', out + '/mine.mp4');
    const size = fs.statSync(out + '/mine.mp4').size;
    await win.evaluate(async (f) => { const [m] = await window.__moa.actions.importMedia([f]); window.__moa.actions.addMediaToTimeline(m, 0); }, out + '/mine.mp4');
    const r = await exportTo(out + '/mine.mp4');
    ok('exporting over a video used in the project is refused, the video survives', r !== 'ok' && fs.statSync(out + '/mine.mp4').size === size, r);
  });
  await step('cancel', async () => {
    fs.writeFileSync(out + '/keep.mp4', 'old video');
    const r = await win.evaluate(async (f) => { const h = window.__moaExport(S().project, { outPath: f, width: 320, height: 180, fps: 30, quality: 'low' }, (p) => { if (p > 0.1) h.cancel(); }); return h.promise.then(() => 'ok', (e) => e.message); }, out + '/keep.mp4');
    ok('cancelling an export leaves no broken file behind', /cancelled/.test(r) && fs.readFileSync(out + '/keep.mp4', 'utf8') === 'old video', r);
  });
  await step('ffmpeg dies', async () => {
    const r = await win.evaluate((f) => Promise.race([
      window.__moaExport(S().project, { outPath: f, width: 1280, height: 720, fps: 30, quality: 'low' }, () => {}).promise.then(() => 'ok', (e) => 'fail'),
      new Promise((r) => setTimeout(() => r('stuck'), 12000)),
    ]), out + '/no-such-folder/x.mp4');
    ok('an export that cannot be written says so instead of hanging', r === 'fail', r);
    await win.evaluate(() => window.moa.exportCancel());
  });
  await step('archive', async () => {
    await win.evaluate(async () => {
      const id = mainOf()[0].id;
      await window.__moa.actions.setVoice(id, 'echo', false);
      window.__moa.actions.addSticker('image', '/tmp/moa-test/photo.png');
      S().setMulti(all().map((c) => c.id));
    });
    await win.keyboard.press('Alt+g');
    await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, out + '/box');
    const files = await win.evaluate(async () => { await window.moa.saveProjectFile(JSON.stringify(S().project), 'box', true); });
    const j = JSON.parse(fs.readFileSync(out + '/box/box.moa', 'utf8'));
    const inner = Object.values(j.compounds).flatMap((d) => d.tracks.flatMap((t) => t.clips));
    const v = inner.find((c) => c.voice)?.voice.file, s = inner.find((c) => c.sticker)?.sticker.value;
    ok('an archive also holds voice effects and pictures inside compound clips', v?.startsWith('./media/') && s?.startsWith('./media/'), [v, s]);
  });
  await step('missing media', async () => {
    fs.mkdirSync(out + '/moved');
    const r0 = await win.evaluate(async () => { const id = S().project.id; return id; });
    await win.click('.brand');
    await win.waitForSelector('.proj-card');
    fs.renameSync(out + '/mine.mp4', out + '/moved/mine.mp4');
    await win.click('.proj-card >> nth=0');
    await win.waitForSelector('.editor');
    const warn = await win.waitForSelector('.missing-media', { timeout: 3000 }).then(() => true, () => false);
    ok('a project whose video was moved says so', warn);
    if (!warn) return;
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, out + '/moved');
    await win.click('.missing-media button');
    await win.waitForFunction(() => !document.querySelector('.missing-media'), null, { timeout: 5000 });
    ok('…and finds it again in the new folder', await win.evaluate(() => S().project.media.some((m) => m.path.includes('/moved/'))));
  });
  await step('close saves', async () => {
    await win.evaluate(() => { S().update((p) => { p.name = '마지막 수정'; }); });
    const dir = out + '/userdata/projects';
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    ok('closing the window right after a change keeps the change', fs.readdirSync(dir).some((f) => f.endsWith('.moa') && fs.readFileSync(dir + '/' + f, 'utf8').includes('마지막 수정')));
  });
}

if (want('big')) {
  // like a real talking video: 20 min cut into 600 pieces with 400 captions
  await fresh();
  await win.evaluate(async () => {
    const { actions } = window.__moa;
    const [m, w] = await actions.importMedia(['/tmp/ac/long.mp4', '/tmp/look/m.wav']);
    actions.addMediaToTimeline(m, 0);
    cap(0, 1, '자막');
    S().update((p) => {
      const main = p.tracks[0], c0 = main.clips[0], tt = p.tracks.find((t) => t.clips.some((c) => c.text)), k0 = tt.clips[0];
      main.clips = []; tt.clips = [];
      for (let i = 0; i < 600; i++) main.clips.push({ ...structuredClone(c0), id: 'c_big' + i, start: i * 2, duration: 2, in: (i * 2) % 80 });
      for (let i = 0; i < 400; i++) tt.clips.push({ ...structuredClone(k0), id: 'c_cap' + i, start: i * 3, duration: 2 });
    });
    S().setZoom(60);
  });
  await win.waitForTimeout(1500);
  await step('many pieces: sound', async () => {
    const t0 = Date.now();
    const r = await win.evaluate((f) => window.moa.exportAudioOnly(f, 1200, window.__moaCollectAudio(S().project)).then(() => 'ok', (e) => e.message.slice(0, 200)), out + '/big.mp3');
    const s = (Date.now() - t0) / 1000;
    ok('sound of 600 pieces is mixed quickly', r === 'ok' && s < 25, `${r} ${s.toFixed(1)}s`);
    // the most files ffmpeg had open at once must stay under the Mac's limit (256)
    const lim = spawnSync('sh', ['-c', 'ulimit -n'], { encoding: 'utf8' }).stdout.trim();
    ok('…all of it is there', db(out + '/big.mp3', 1190, 5) > -40, `ulimit ${lim}`);
  });
  await step('many pieces: speed', async () => {
    const r = await win.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
      const id = mainOf()[300].id;
      S().checkpoint();
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) { S().update((p) => { p.tracks[0].clips[300].volume = 0.5 + i / 100; }, false); await frame(); }
      const edit = (performance.now() - t0) / 10;
      S().setZoom(600); await frame();
      const t1 = performance.now();
      for (let i = 0; i < 5; i++) { S().update((p) => { p.tracks[0].clips[300].volume = 0.6 + i / 100; }, false); await frame(); }
      const zoomed = (performance.now() - t1) / 5;
      return { edit: Math.round(edit), zoomed: Math.round(zoomed), nodes: document.querySelectorAll('.timeline *').length };
    });
    ok('a long project with 600 pieces stays quick to edit', r.edit < 120 && r.zoomed < 120, r);
  });
}
if (want('talk')) {
  // the auto-edit tool's project: one compound (camera + two microphones) shown in 600 pieces, with captions
  await fresh();
  await win.evaluate(async () => {
    const { actions } = window.__moa;
    const [v, a] = await actions.importMedia(['/tmp/ac/long.mp4', '/tmp/look/m.wav']);
    actions.addMediaToTimeline(v, 0);
    actions.addMediaToTimeline(a, 0);
    actions.addMediaToTimeline(a, 0);
    S().update((p) => { p.tracks.flatMap((t) => t.clips).forEach((c) => { if (c.mediaId === a.id) c.duration = 14; }); });
    S().setMulti(all().map((c) => c.id));
  });
  await win.keyboard.press('Alt+g');
  await win.evaluate(() => {
    cap(0, 1, '자막');
    S().update((p) => {
      const main = p.tracks[0], c0 = main.clips[0], tt = p.tracks.find((t) => t.clips.some((c) => c.text)), k0 = tt.clips[0];
      main.clips = []; tt.clips = [];
      for (let i = 0; i < 600; i++) main.clips.push({ ...structuredClone(c0), id: 'c_t' + i, start: i * 3, duration: 3, in: i % 12 });
      for (let i = 0; i < 600; i++) tt.clips.push({ ...structuredClone(k0), id: 'c_c' + i, start: i * 3, duration: 2.5 });
    });
    S().setZoom(60);
    S().setTime(900);
  });
  await win.waitForTimeout(1000);
  await step('talk edit', async () => {
    const r = await win.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
      const segs = window.__moaCollectAudio(S().project).length;
      const t0 = performance.now();
      for (let i = 0; i < 8; i++) { S().setTime(901 + i / 10); S().select(mainOf()[300].id); window.__moa.actions.splitAtPlayhead(); await frame(); S().undo(); await frame(); }
      const edit = (performance.now() - t0) / 16;
      S().setZoom(4); await frame();
      const t1 = performance.now();
      for (let i = 0; i < 5; i++) { S().update((p) => { p.tracks[0].clips[300].volume = 0.6 + i / 100; }, false); await frame(); }
      return { segs, edit: Math.round(edit), wide: Math.round((performance.now() - t1) / 5) };
    });
    ok('600 compound pieces: cutting stays quick', r.edit < 150 && r.wide < 400, r);
  });
  await step('talk play', async () => {
    const r = await win.evaluate(async () => {
      S().setZoom(60); S().setTime(900.2); S().setPlaying(true);
      let n = 0; const t0 = performance.now();
      while (performance.now() - t0 < 4000) { await new Promise((r) => requestAnimationFrame(r)); n++; }
      S().setPlaying(false);
      return { fps: +(n / 4).toFixed(1), at: +S().time.toFixed(2) };
    });
    ok('…and playing moves on at normal speed', near(r.at, 904.2, 0.3) && r.fps > 10, r);
  });
  await step('talk export', async () => {
    const t0 = Date.now();
    const r = await win.evaluate((f) => window.moa.exportAudioOnly(f, 1800, window.__moaCollectAudio(S().project)).then(() => 'ok', (e) => e.message.slice(0, 200)), out + '/talk.mp3');
    const s = (Date.now() - t0) / 1000;
    ok('sound of 600 compound pieces (camera + 2 microphones) comes out', r === 'ok' && db(out + '/talk.mp3', 1790, 5) > -40, `${r} ${s.toFixed(1)}s`);
  });
}
await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
fs.rmSync(out, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
