import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { atempoChain, buildAudioMixArgs, AudioSegment } from './audioMix';
import { checkForUpdate, installUpdate, UpdateInfo } from './updater';

// ffmpeg binary that ships with the app. When packaged, it lives outside the asar archive.
function ffmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const p: string = require('ffmpeg-static');
  return p.replace('app.asar', 'app.asar.unpacked');
}

// multi-threaded on-device AI (speech recognition) needs SharedArrayBuffer
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'moa',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true },
  },
]);

if (process.env.MOA_USER_DATA) app.setPath('userData', process.env.MOA_USER_DATA);
const dataDir = () => app.getPath('userData');
const dirs = {
  projects: () => path.join(dataDir(), 'projects'),
  templates: () => path.join(dataDir(), 'templates'),
  media: () => path.join(dataDir(), 'media'),
  cache: () => path.join(dataDir(), 'cache'),
};

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

// Serves local media to the renderer with HTTP range support (needed for video seeking).
async function serveFile(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const filePath = decodeURIComponent(url.pathname.slice(1));
  const full = filePath;
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(full);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const type = MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream';
  const range = request.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    if (m && !m[1] && m[2]) { start = stat.size - parseInt(m[2], 10); end = stat.size - 1; }
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    const stream = fs.createReadStream(full, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
  const stream = fs.createReadStream(full);
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' },
  });
}

let win: BrowserWindow | null = null;

/**
 * Our own menu: the default Electron menu grabs keys like Cmd+Z / Cmd+= / Cmd+R before the editor sees them.
 * Edit commands are forwarded to the page, which applies them to a text field or to the timeline.
 */
function buildMenu() {
  const forward = (cmd: string) => () => win?.webContents.send('menu:command', cmd);
  const edit: Electron.MenuItemConstructorOptions = {
    label: '편집',
    submenu: [
      { label: '실행 취소', accelerator: 'CmdOrCtrl+Z', click: forward('undo') },
      { label: '다시 실행', accelerator: 'Shift+CmdOrCtrl+Z', click: forward('redo') },
      { type: 'separator' },
      { label: '잘라내기', accelerator: 'CmdOrCtrl+X', click: forward('cut') },
      { label: '복사', accelerator: 'CmdOrCtrl+C', click: forward('copy') },
      { label: '붙여넣기', accelerator: 'CmdOrCtrl+V', click: forward('paste') },
      { label: '속성 붙여넣기…', accelerator: 'Shift+CmdOrCtrl+V', click: forward('pasteAttributes') },
      { label: '모두 선택', accelerator: 'CmdOrCtrl+A', click: forward('selectAll') },
    ],
  };
  const template: Electron.MenuItemConstructorOptions[] = [];
  if (process.platform === 'darwin') {
    template.push({
      label: app.name,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }],
    });
  }
  template.push(edit, {
    label: '창',
    submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, ...(process.platform === 'darwin' ? [{ role: 'close' } as const] : [])],
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#14131a',
    title: 'Movie Edit App',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  // Block navigation away from the app and new windows (security).
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const devUrl = process.env.MOA_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

// ---------- helpers ----------
function run(args: string[], onStderr?: (s: string) => void): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath(), args, { windowsHide: true });
    let stderr = '';
    p.stderr.on('data', (d) => {
      const s = d.toString();
      stderr += s;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
      onStderr?.(s);
    });
    p.on('close', (code) => resolve({ code: code ?? 1, stderr }));
    p.on('error', (err) => resolve({ code: 1, stderr: String(err) }));
  });
}

function parseTime(s: string): number {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
  return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0;
}

export interface ProbeInfo {
  duration: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
}

async function probe(file: string): Promise<ProbeInfo> {
  const { stderr } = await run(['-hide_banner', '-i', file]);
  const dur = /Duration: (\d+:\d+:\d+(?:\.\d+)?)/.exec(stderr);
  const video = /Stream #[^\n]*Video: (\w+)[^\n]*?(\d{2,5})x(\d{2,5})[^\n]*?(?:(\d+(?:\.\d+)?) fps)?/.exec(stderr);
  const fps = /(\d+(?:\.\d+)?) fps/.exec(stderr);
  return {
    duration: dur ? parseTime(dur[1]) : 0,
    hasVideo: !!video,
    hasAudio: /Stream #[^\n]*Audio:/.test(stderr),
    width: video ? parseInt(video[2], 10) : 0,
    height: video ? parseInt(video[3], 10) : 0,
    fps: fps ? parseFloat(fps[1]) : 30,
    videoCodec: video ? video[1] : '',
  };
}

function hashKey(...parts: (string | number)[]) {
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

async function ensureDirs() {
  for (const d of Object.values(dirs)) await fsp.mkdir(d(), { recursive: true });
}

function send(channel: string, payload: unknown) {
  win?.webContents.send(channel, payload);
}

// ---------- export session ----------
interface ExportSession {
  proc: ChildProcessWithoutNullStreams;
  done: Promise<{ code: number; stderr: string }>;
  tmpAudio?: string;
  cancelled: boolean;
}
let exportSession: ExportSession | null = null;

const QUALITY_CRF: Record<string, number> = { high: 17, medium: 21, low: 26 };

function registerIpc() {
  ipcMain.handle('dialog:openMedia', async () => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'png', 'jpg', 'jpeg', 'gif', 'webp'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle('media:probe', (_e, file: string) => probe(file));

  // Converts formats Chromium can't play (e.g. some HEVC/ProRes/AVI) into an H.264 proxy.
  ipcMain.handle('media:proxy', async (_e, file: string) => {
    const st = await fsp.stat(file);
    const out = path.join(dirs.cache(), `proxy-${hashKey(file, st.size, st.mtimeMs)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const tmp = out + '.part.mp4';
    const r = await run(
      ['-y', '-i', file, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', tmp],
      (s) => {
        const m = /time=(\d+:\d+:\d+(?:\.\d+)?)/.exec(s);
        if (m && info.duration) send('media:proxyProgress', { file, progress: Math.min(1, parseTime(m[1]) / info.duration) });
      },
    );
    if (r.code !== 0) throw new Error('변환 실패: ' + r.stderr.slice(-400));
    await fsp.rename(tmp, out);
    return out;
  });

  // Creates a reversed copy of a clip range (for the "Reverse" feature).
  ipcMain.handle('media:reverse', async (_e, file: string, inT: number, outT: number) => {
    const out = path.join(dirs.cache(), `rev-${hashKey(file, inT, outT)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const args = ['-y', '-ss', String(inT), '-to', String(outT), '-i', file, '-vf', 'reverse'];
    if (info.hasAudio) args.push('-af', 'areverse', '-c:a', 'aac');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out + '.part.mp4');
    const r = await run(args);
    if (r.code !== 0) throw new Error('되감기 실패: ' + r.stderr.slice(-400));
    await fsp.rename(out + '.part.mp4', out);
    return out;
  });

  // Voice effects / noise removal: writes a processed copy of the whole sound track with the same timing.
  ipcMain.handle('media:audioFx', async (_e, file: string, preset: string, denoise: boolean) => {
    const st = await fsp.stat(file);
    const out = path.join(dirs.cache(), `afx-${hashKey(file, st.size, st.mtimeMs, preset, String(denoise))}.flac`);
    if (fs.existsSync(out)) return out;
    const pitch = (k: number) => [`asetrate=${Math.round(48000 * k)}`, 'aresample=48000', ...atempoChain(1 / k)];
    const PRESETS: Record<string, string[]> = {
      none: [],
      high: pitch(1.45),
      chipmunk: pitch(1.8),
      low: pitch(0.78),
      monster: pitch(0.6),
      robot: ["afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75"],
      echo: ['aecho=0.8:0.85:120|240:0.45|0.25'],
      cave: ['aecho=0.8:0.9:400|800|1200:0.4|0.25|0.15'],
      phone: ['highpass=f=300', 'lowpass=f=3400', 'acompressor=threshold=0.1:ratio=6', 'volume=1.6'],
      radio: ['highpass=f=500', 'lowpass=f=2800', 'acrusher=bits=10:mix=0.25', 'volume=1.5'],
    };
    const chain = ['aresample=48000', ...(denoise ? ['highpass=f=70', 'afftdn=nf=-28:tn=1'] : []), ...(PRESETS[preset] ?? [])];
    const args = ['-y', '-i', file, '-vn', '-af', chain.join(','), '-ac', '2', '-ar', '48000', '-c:a', 'flac', out + '.part.flac'];
    const r = await run(args);
    if (r.code !== 0) throw new Error('소리 효과 실패: ' + r.stderr.slice(-400));
    await fsp.rename(out + '.part.flac', out);
    return out;
  });

  // Audio waveform peaks (50 per second), computed with ffmpeg so any video/audio format works.
  ipcMain.handle('media:peaks', async (_e, file: string) => {
    const st = await fsp.stat(file);
    const cacheFile = path.join(dirs.cache(), `peaks-${hashKey(file, st.size, st.mtimeMs)}.bin`);
    if (fs.existsSync(cacheFile)) {
      const b = await fsp.readFile(cacheFile);
      return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    }
    const RATE = 4000, PER = 80; // 4000 samples/s -> 50 peaks/s
    const peaks: number[] = [];
    let carry: Buffer = Buffer.alloc(0);
    let cur = 0, n = 0;
    await new Promise<void>((resolve) => {
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { windowsHide: true });
      p.stdout.on('data', (chunk: Buffer) => {
        const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
        const usable = buf.length - (buf.length % 2);
        for (let i = 0; i < usable; i += 2) {
          const v = Math.abs(buf.readInt16LE(i));
          if (v > cur) cur = v;
          if (++n === PER) { peaks.push(Math.min(255, Math.round((cur / 32768) * 255))); cur = 0; n = 0; }
        }
        carry = buf.subarray(usable);
      });
      p.stderr.on('data', () => {});
      p.on('close', () => resolve());
      p.on('error', () => resolve());
    });
    const out = Buffer.from(peaks);
    await fsp.writeFile(cacheFile, out).catch(() => {});
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  });

  ipcMain.handle('media:writeBinary', async (_e, name: string, data: ArrayBuffer) => {
    const safe = name.replace(/[^\w.\-]/g, '_');
    const out = path.join(dirs.media(), `${Date.now()}-${safe}`);
    await fsp.writeFile(out, Buffer.from(data));
    return out;
  });

  ipcMain.handle('dialog:saveExport', async (_e, suggested: string) => {
    const ext = path.extname(suggested).slice(1).toLowerCase() || 'mp4';
    const names: Record<string, string> = { mp4: 'MP4 Video', gif: 'GIF', mp3: 'MP3 Audio', wav: 'WAV Audio' };
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath(ext === 'mp3' || ext === 'wav' ? 'music' : 'videos'), suggested),
      filters: [{ name: names[ext] ?? ext.toUpperCase(), extensions: [ext] }],
    });
    return r.canceled ? null : r.filePath;
  });

  ipcMain.handle(
    'export:start',
    async (
      _e,
      opts: { outPath: string; width: number; height: number; fps: number; duration: number; quality: string; audio: AudioSegment[]; cover?: string; format?: 'mp4' | 'gif' },
    ) => {
      if (exportSession) throw new Error('이미 내보내기가 진행 중입니다');
      if (opts.format === 'gif') {
        // animated GIF: best 256-colour palette for the whole clip, loops forever, no sound
        const args = [
          '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${opts.width}x${opts.height}`, '-r', String(opts.fps), '-i', '-',
          '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
          '-loop', '0', '-t', opts.duration.toFixed(3), opts.outPath,
        ];
        const proc = spawn(ffmpegPath(), args, { windowsHide: true });
        let stderr = '';
        proc.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 100_000) stderr = stderr.slice(-50_000); });
        proc.stdin.on('error', () => {});
        const done = new Promise<{ code: number; stderr: string }>((resolve) => proc.on('close', (code) => resolve({ code: code ?? 1, stderr })));
        exportSession = { proc, done, tmpAudio: undefined, cancelled: false };
        return true;
      }
      let tmpAudio: string | undefined;
      if (opts.audio.length) {
        tmpAudio = path.join(dirs.cache(), `mix-${Date.now()}.wav`);
        const r = await run(buildAudioMixArgs(opts.audio, opts.duration, tmpAudio));
        if (r.code !== 0) throw new Error('오디오 합치기 실패: ' + r.stderr.slice(-600));
      }
      const args = [
        '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${opts.width}x${opts.height}`, '-r', String(opts.fps), '-i', '-',
      ];
      if (tmpAudio) args.push('-i', tmpAudio);
      else args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      const cover = opts.cover && fs.existsSync(opts.cover) ? opts.cover : null;
      if (cover) args.push('-i', cover);
      args.push('-map', '0:v', '-map', '1:a');
      // cover picture: stored as the file's thumbnail, and saved next to the video for uploading
      if (cover) {
        args.push('-map', '2:v', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic');
        const ext = path.extname(cover) || '.png';
        fsp.copyFile(cover, opts.outPath.replace(/\.mp4$/i, '') + '-cover' + ext).catch(() => {});
      }
      args.push(
        '-c:v:0', 'libx264', '-preset', 'medium', '-crf', String(QUALITY_CRF[opts.quality] ?? 21), '-pix_fmt:v:0', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k',
        '-t', opts.duration.toFixed(3),
        '-movflags', '+faststart',
        opts.outPath,
      );
      const proc = spawn(ffmpegPath(), args, { windowsHide: true });
      let stderr = '';
      proc.stderr.on('data', (d) => {
        stderr += d.toString();
        if (stderr.length > 100_000) stderr = stderr.slice(-50_000);
      });
      proc.stdin.on('error', () => {});
      const done = new Promise<{ code: number; stderr: string }>((resolve) =>
        proc.on('close', (code) => resolve({ code: code ?? 1, stderr })),
      );
      exportSession = { proc, done, tmpAudio, cancelled: false };
      return true;
    },
  );

  // sound only: mix every clip's sound, then save as MP3 (or WAV)
  // the whole timeline's sound as 16 kHz mono float samples (input for speech recognition)
  ipcMain.handle('audio:timelinePcm', async (_e, duration: number, segs: AudioSegment[]) => {
    if (!segs.length) return null;
    const mix = path.join(dirs.cache(), `asr-${Date.now()}.wav`);
    const r = await run(buildAudioMixArgs(segs, duration, mix));
    if (r.code !== 0) throw new Error('오디오 합치기 실패: ' + r.stderr.slice(-600));
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', mix, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { windowsHide: true });
      p.stdout.on('data', (d: Buffer) => chunks.push(d));
      p.on('error', reject);
      p.on('close', () => resolve());
    });
    fsp.unlink(mix).catch(() => {});
    const buf = Buffer.concat(chunks);
    return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 4)));
  });

  ipcMain.handle('export:audioOnly', async (_e, outPath: string, duration: number, segs: AudioSegment[]) => {
    if (!segs.length) throw new Error('소리가 있는 클립이 없어요');
    const wav = outPath.toLowerCase().endsWith('.wav');
    const mix = wav ? outPath : path.join(dirs.cache(), `mix-${Date.now()}.wav`);
    const r = await run(buildAudioMixArgs(segs, duration, mix));
    if (r.code !== 0) throw new Error('오디오 합치기 실패: ' + r.stderr.slice(-600));
    if (!wav) {
      const e = await run(['-y', '-i', mix, '-c:a', 'libmp3lame', '-b:a', '192k', outPath]);
      fsp.unlink(mix).catch(() => {});
      if (e.code !== 0) throw new Error('MP3 저장 실패: ' + e.stderr.slice(-600));
    }
    return true;
  });

  ipcMain.handle('export:frame', async (_e, frame: Uint8Array) => {
    const s = exportSession;
    if (!s) throw new Error('내보내기 세션 없음');
    const ok = s.proc.stdin.write(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength));
    if (!ok) await new Promise<void>((res) => s.proc.stdin.once('drain', () => res()));
    return true;
  });

  ipcMain.handle('export:finish', async () => {
    const s = exportSession;
    if (!s) throw new Error('내보내기 세션 없음');
    s.proc.stdin.end();
    const r = await s.done;
    exportSession = null;
    if (s.tmpAudio) fsp.unlink(s.tmpAudio).catch(() => {});
    if (r.code !== 0 && !s.cancelled) throw new Error('인코딩 실패: ' + r.stderr.slice(-600));
    return true;
  });

  ipcMain.handle('export:cancel', async () => {
    const s = exportSession;
    if (!s) return true;
    s.cancelled = true;
    s.proc.kill('SIGKILL');
    await s.done;
    exportSession = null;
    if (s.tmpAudio) fsp.unlink(s.tmpAudio).catch(() => {});
    return true;
  });

  // ---------- projects ----------
  const safeId = (id: string) => id.replace(/[^\w\-]/g, '');
  ipcMain.handle('project:list', async () => {
    const files = (await fsp.readdir(dirs.projects())).filter((f) => f.endsWith('.moa'));
    const out = [];
    for (const f of files) {
      try {
        const json = JSON.parse(await fsp.readFile(path.join(dirs.projects(), f), 'utf8'));
        out.push({ id: json.id, name: json.name, updatedAt: json.updatedAt, thumbnail: json.thumbnail ?? null, aspect: json.width / json.height });
      } catch {
        /* skip broken file */
      }
    }
    return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  });
  ipcMain.handle('project:save', async (_e, id: string, json: string) => {
    const file = path.join(dirs.projects(), safeId(id) + '.moa');
    await fsp.writeFile(file + '.tmp', json, 'utf8');
    await fsp.rename(file + '.tmp', file);
    return true;
  });
  ipcMain.handle('project:load', async (_e, id: string) =>
    fsp.readFile(path.join(dirs.projects(), safeId(id) + '.moa'), 'utf8'),
  );
  ipcMain.handle('project:delete', async (_e, id: string) => {
    await fsp.unlink(path.join(dirs.projects(), safeId(id) + '.moa')).catch(() => {});
    return true;
  });

  // ---------- templates ----------
  ipcMain.handle('template:list', async () => {
    const files = (await fsp.readdir(dirs.templates())).filter((f) => f.endsWith('.moatpl'));
    const out: string[] = [];
    for (const f of files) out.push(await fsp.readFile(path.join(dirs.templates(), f), 'utf8'));
    return out;
  });
  ipcMain.handle('template:save', async (_e, id: string, json: string) => {
    await fsp.writeFile(path.join(dirs.templates(), safeId(id) + '.moatpl'), json, 'utf8');
    return true;
  });
  ipcMain.handle('template:delete', async (_e, id: string) => {
    await fsp.unlink(path.join(dirs.templates(), safeId(id) + '.moatpl')).catch(() => {});
    return true;
  });
  ipcMain.handle('template:exportFile', async (_e, name: string, json: string) => {
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath('documents'), name.replace(/[\\/:*?"<>|]/g, '_') + '.moatpl'),
      filters: [{ name: 'Movie Edit App Template', extensions: ['moatpl'] }],
    });
    if (r.canceled || !r.filePath) return false;
    await fsp.writeFile(r.filePath, json, 'utf8');
    return true;
  });
  ipcMain.handle('template:importFile', async () => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Movie Edit App Template', extensions: ['moatpl'] }],
    });
    if (r.canceled) return [];
    const out: string[] = [];
    for (const f of r.filePaths) {
      const text = await fsp.readFile(f, 'utf8');
      if (text.length > 20 * 1024 * 1024) continue; // refuse oversized files
      out.push(text);
    }
    return out;
  });

  // ---------- plain text files (subtitles) ----------
  ipcMain.handle('file:saveText', async (_e, name: string, ext: string, text: string) => {
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return false;
    await fsp.writeFile(r.filePath, text, 'utf8');
    return true;
  });
  ipcMain.handle('file:saveBinary', async (_e, name: string, ext: string, data: ArrayBuffer) => {
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(app.getPath('pictures'), name),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    await fsp.writeFile(r.filePath, Buffer.from(data));
    return r.filePath;
  });
  ipcMain.handle('file:openText', async (_e, ext: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled) return null;
    return fsp.readFile(r.filePaths[0], 'utf8');
  });

  ipcMain.handle('shell:showItem', (_e, p: string) => shell.showItemInFolder(p));

  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('update:check', async () => {
    try {
      return await checkForUpdate();
    } catch {
      return null;
    }
  });
  ipcMain.handle('update:install', (_e, info: UpdateInfo) => installUpdate(info, win));
}

app.whenReady().then(async () => {
  await ensureDirs();
  protocol.handle('moa', serveFile);
  registerIpc();
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- frame decoders used by export (ffmpeg -> raw RGBA frames) ----------
interface Decoder {
  proc: ChildProcessWithoutNullStreams;
  frameSize: number;
  chunks: Buffer[];
  buffered: number;
  ended: boolean;
  waiter: (() => void) | null;
}
const decoders = new Map<string, Decoder>();

ipcMain.handle(
  'decoder:open',
  (_e, id: string, o: { path: string; in: number; sourceLen: number; speed: number; fps: number; width: number; height: number }) => {
    const vf = [
      `setpts=(PTS-STARTPTS)/${o.speed.toFixed(6)}`,
      `fps=${o.fps}`,
      `scale=${o.width}:${o.height}:flags=bicubic`,
    ].join(',');
    const args = ['-v', 'error', '-ss', o.in.toFixed(4), '-t', o.sourceLen.toFixed(4), '-i', o.path, '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'];
    const proc = spawn(ffmpegPath(), args, { windowsHide: true });
    const d: Decoder = { proc, frameSize: o.width * o.height * 4, chunks: [], buffered: 0, ended: false, waiter: null };
    proc.stdout.on('data', (c: Buffer) => {
      d.chunks.push(c);
      d.buffered += c.length;
      if (d.buffered > d.frameSize * 4) proc.stdout.pause();
      d.waiter?.();
    });
    const finish = () => { d.ended = true; d.waiter?.(); };
    proc.stdout.on('end', finish);
    proc.on('close', finish);
    proc.on('error', finish);
    proc.stderr.on('data', () => {});
    decoders.set(id, d);
    return true;
  },
);

ipcMain.handle('decoder:read', async (_e, id: string) => {
  const d = decoders.get(id);
  if (!d) return null;
  while (d.buffered < d.frameSize && !d.ended) {
    d.proc.stdout.resume();
    await new Promise<void>((res) => { d.waiter = res; });
    d.waiter = null;
  }
  if (d.buffered < d.frameSize) return null;
  const all = d.chunks.length === 1 ? d.chunks[0] : Buffer.concat(d.chunks);
  const frame = Buffer.from(all.subarray(0, d.frameSize)); // copy, the rest stays buffered
  const rest = all.subarray(d.frameSize);
  d.chunks = rest.length ? [rest] : [];
  d.buffered = rest.length;
  if (d.buffered <= d.frameSize * 4) d.proc.stdout.resume();
  return new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength);
});

ipcMain.handle('decoder:close', (_e, id: string) => {
  const d = decoders.get(id);
  if (d) {
    d.proc.kill('SIGKILL');
    decoders.delete(id);
  }
  return true;
});
