import { detectBeats } from './beats';
import { Curves, matchSounds, readCurves } from './soundSync';
import { listVoices, speak } from './tts';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, screen, shell } from 'electron';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { atempoChain, mixAudio, AudioSegment } from './audioMix';
import { checkForUpdate, installUpdate, UpdateInfo } from './updater';
import { aiAsk, aiModels, aiOpen, aiSetGeminiKey, aiStatus } from './ai';
import { cancelSignIn, signIn as chatgptSignIn, signOut as chatgptSignOut } from './chatgpt';
import { keyStatus as claudeKeyStatus, pickShorts, setKey as claudeSetKey, ShortsAsk } from './claude';
import { HISS_N, isHiss } from './hiss';
import { LUT_ID, LutShelf } from './luts';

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
  luts: () => path.join(dataDir(), 'luts'),
};
const luts = new LutShelf(dirs.luts);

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

/** an Edit-menu command for the text field that is being typed in */
function editText(cmd: string) {
  const w = win?.webContents;
  if (cmd === 'undo') w?.undo();
  else if (cmd === 'redo') w?.redo();
  else if (cmd === 'cut') w?.cut();
  else if (cmd === 'copy') w?.copy();
  else if (cmd === 'paste') w?.paste();
  else if (cmd === 'selectAll') w?.selectAll();
}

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
      { type: 'separator' },
      { label: '찾기 및 바꾸기…', accelerator: 'CmdOrCtrl+F', click: forward('find') },
    ],
  };
  const template: Electron.MenuItemConstructorOptions[] = [];
  if (process.platform === 'darwin') {
    template.push({
      label: app.name,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }],
    });
  }
  const file: Electron.MenuItemConstructorOptions = {
    label: '파일',
    submenu: [
      { label: '프로젝트 파일 열기…', accelerator: 'CmdOrCtrl+O', click: forward('openFile') },
      { type: 'separator' },
      { label: '프로젝트 파일로 저장… (.moa)', accelerator: 'Shift+CmdOrCtrl+S', click: forward('saveFile') },
      { label: '보관함으로 저장… (영상까지 한 폴더에)', click: forward('saveArchive') },
    ],
  };
  template.push(file, edit, {
    label: '창',
    submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, ...(process.platform === 'darwin' ? [{ role: 'close' } as const] : [])],
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** window size/place from last time, kept inside a screen that is still connected */
function startBounds() {
  const file = path.join(dataDir(), 'window.json');
  let saved: { x: number; y: number; width: number; height: number } | null = null;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first start */ }
  const area = (saved ? screen.getDisplayMatching(saved) : screen.getPrimaryDisplay()).workArea;
  // never bigger than the usable part of the screen (menu bar and Dock excluded)
  const width = Math.min(saved?.width ?? 1440, area.width), height = Math.min(saved?.height ?? 900, area.height);
  const inside = saved && saved.x >= area.x && saved.y >= area.y && saved.x + width <= area.x + area.width && saved.y + height <= area.y + area.height;
  return {
    width, height,
    x: inside ? saved!.x : Math.round(area.x + (area.width - width) / 2),
    y: inside ? saved!.y : Math.round(area.y + (area.height - height) / 2),
    minWidth: Math.min(1000, area.width), minHeight: Math.min(640, area.height),
    save: () => {
      if (!win || win.isDestroyed() || win.isFullScreen() || win.isMaximized() || win.isMinimized()) return;
      fs.writeFileSync(file, JSON.stringify(win.getBounds()));
    },
  };
}

function createWindow() {
  const b = startBounds();
  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: b.minWidth,
    minHeight: b.minHeight,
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
  // right click in a text field: the usual cut, copy and paste
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    const item = (label: string, cmd: string, enabled: boolean) => ({ label, enabled, click: () => editText(cmd) });
    Menu.buildFromTemplate([
      item('잘라내기', 'cut', p.editFlags.canCut), item('복사', 'copy', p.editFlags.canCopy),
      item('붙여넣기', 'paste', p.editFlags.canPaste), { type: 'separator' }, item('모두 선택', 'selectAll', p.editFlags.canSelectAll),
    ]).popup({ window: win! });
  });
  let saveTimer: NodeJS.Timeout | null = null;
  const later = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { b.save(); } catch { /* ignore */ } }, 500); };
  // macOS sometimes gives the window a huge size when its edge is pressed (seen on a user's Mac:
  // a click on the corner made it wider than the screen). A resize can never make the window
  // poke out of the usable screen area: a person can't drag past the screen edge anyway.
  const fitTo = (r: Electron.Rectangle) => {
    const a = screen.getDisplayMatching(r).workArea;
    const right = a.x + a.width, bottom = a.y + a.height;
    const out = { ...r };
    if (out.width > a.width) { out.width = a.width; out.x = a.x; }
    if (out.height > a.height) { out.height = a.height; out.y = a.y; }
    if (out.x + out.width > right) out.width = Math.max(b.minWidth, right - out.x);
    if (out.y + out.height > bottom) out.height = Math.max(b.minHeight, bottom - out.y);
    if (out.x + out.width > right) out.x = right - out.width;
    if (out.y + out.height > bottom) out.y = bottom - out.height;
    return out;
  };
  const same = (p: Electron.Rectangle, q: Electron.Rectangle) => p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height;
  win.on('will-resize', (e, nb) => {
    if (!win || win.isFullScreen()) return;
    const cur = win.getBounds();
    const a = screen.getDisplayMatching(cur).workArea;
    // only step in when the new size grows past the screen edge
    const growsOut = (nb.x + nb.width > a.x + a.width && nb.x + nb.width > cur.x + cur.width) || (nb.y + nb.height > a.y + a.height && nb.y + nb.height > cur.y + cur.height) || nb.width > a.width || nb.height > a.height;
    if (!growsOut) return;
    e.preventDefault();
    const fit = fitTo(nb);
    if (!same(fit, cur)) win.setBounds(fit);
  });
  let fixing = false;
  win.on('resize', () => {
    later();
    if (!win || fixing || win.isFullScreen() || win.isMaximized() || win.isMinimized()) return;
    const cur = win.getBounds();
    const a = screen.getDisplayMatching(cur).workArea;
    if (cur.width <= a.width && cur.height <= a.height && cur.x + cur.width <= a.x + a.width && cur.y + cur.height <= a.y + a.height) return;
    const fit = fitTo(cur);
    if (same(fit, cur)) return;
    fixing = true;
    setTimeout(() => { try { if (win && !win.isDestroyed()) win.setBounds(fit); } finally { fixing = false; } }, 0);
  });
  win.on('move', later);
  // the last changes are saved a moment after they are made: make sure that has happened before the window goes
  let mayClose = false;
  win.on('close', (e) => {
    const w = win;
    if (mayClose || !w || w.webContents.isCrashed() || w.webContents.isLoading()) return;
    e.preventDefault();
    if (exporting && dialog.showMessageBoxSync(w, {
      type: 'question', message: '영상을 내보내는 중이에요', detail: '지금 닫으면 내보내기가 멈추고 영상이 저장되지 않아요.', buttons: ['계속 내보내기', '멈추고 닫기'], defaultId: 0, cancelId: 0,
    }) === 0) { quitting = false; return; }
    const finish = () => {
      if (mayClose) return;
      mayClose = true;
      clearTimeout(timer);
      ipcMain.removeListener('app:saved', finish);
      if (exportSession) { exportSession.cancelled = true; exportSession.proc.kill('SIGKILL'); fs.rmSync(exportSession.part, { force: true }); exportSession = null; exporting = false; }
      if (!w.isDestroyed()) w.close();
      if (quitting) app.quit();
    };
    const timer = setTimeout(finish, 4000); // never get stuck
    ipcMain.once('app:saved', finish);
    w.webContents.send('app:closing');
  });
  // Block navigation away from the app and new windows (security).
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const devUrl = process.env.MOA_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

// ---------- helpers ----------
function run(args: string[], onStderr?: (s: string) => void, cwd?: string): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath(), args, { windowsHide: true, cwd });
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

/** half-made files left behind when the app was closed in the middle of something */
async function sweepCache() {
  for (const f of await fsp.readdir(dirs.cache()).catch(() => [] as string[])) {
    if (/^(mix|asr)-|\.part/.test(f)) await fsp.unlink(path.join(dirs.cache(), f)).catch(() => {});
  }
}

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------- export session ----------
interface ExportSession {
  proc: ChildProcessWithoutNullStreams;
  done: Promise<{ code: number; stderr: string }>;
  tmpAudio?: string;
  cancelled: boolean;
  /** the video is written next to its final place and only takes that name when it is complete */
  part: string;
  outPath: string;
  cover?: string;
}
let exportSession: ExportSession | null = null;
/** true from the start of an export (mixing the sound comes first) until it is finished or stopped */
let exporting = false;

/** what went wrong, in plain words, from ffmpeg's messages */
function exportError(stderr: string): Error {
  if (/No space left|ENOSPC/i.test(stderr)) return new Error('저장할 곳에 남은 공간이 부족해요. 공간을 비우거나 다른 곳에 저장해 주세요.');
  if (/Permission denied|Operation not permitted|Read-only file system/i.test(stderr)) return new Error('이 폴더에는 저장할 수 없어요. 다른 폴더를 골라 주세요.');
  if (/No such file or directory/i.test(stderr)) return new Error('저장할 폴더나 원본 파일을 찾을 수 없어요. 저장할 곳과 영상 파일이 그대로 있는지 확인해 주세요.');
  return new Error('인코딩 실패: ' + stderr.slice(-600));
}

/** saving over a video that the project uses would destroy it */
async function checkOutPath(outPath: string, sources: string[]) {
  const real = async (p: string) => fsp.realpath(p).catch(() => path.resolve(p));
  const same = (a: string, b: string) => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());
  const o = await real(outPath);
  for (const s of new Set(sources)) {
    if (s && !s.startsWith('data:') && same(await real(s), o)) throw new Error('이 프로젝트에 쓰인 원본 파일 위에는 저장할 수 없어요. 다른 이름으로 저장해 주세요.');
  }
}
const partOf = (outPath: string) => path.join(path.dirname(outPath), `.${path.basename(outPath, path.extname(outPath))}.part-${Date.now()}${path.extname(outPath)}`);

/** starts the encoder that eats raw pictures; its end also wakes up anyone waiting to write */
function startEncoder(args: string[]) {
  const proc = spawn(ffmpegPath(), args, { windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 100_000) stderr = stderr.slice(-50_000); });
  proc.stdin.on('error', () => {});
  const done = new Promise<{ code: number; stderr: string }>((resolve) => {
    proc.on('close', (code) => resolve({ code: code ?? 1, stderr }));
    proc.on('error', (e) => resolve({ code: 1, stderr: String(e) }));
  });
  return { proc, done };
}
/** mixes the timeline's sound with ffmpeg */
const mix = (segs: AudioSegment[], duration: number, out: string) => mixAudio(segs, duration, out, run, path.join(dirs.cache(), `mix-${Date.now()}-tmp`));

const QUALITY_CRF: Record<string, number> = { high: 17, medium: 21, low: 26 };

function registerIpc() {
  ipcMain.handle('dialog:openMedia', async () => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'aif', 'aiff', 'caf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'srt', 'vtt'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle('media:probe', (_e, file: string) => probe(file));

  // a folder of videos and separately recorded sound
  ipcMain.handle('media:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: '영상과 녹음 파일이 들어 있는 폴더 고르기' });
    return r.canceled || !r.filePaths[0] ? null : { folder: r.filePaths[0], files: await mediaInFolder(r.filePaths[0]) };
  });
  // dropped files: a folder among them is replaced by the media in it
  ipcMain.handle('media:expand', async (_e, paths: string[]) => {
    let folder = '';
    const files: string[] = [];
    for (const p of paths) {
      if (await fsp.stat(p).then((s) => s.isDirectory(), () => false)) { folder ||= p; files.push(...(await mediaInFolder(p))); } else files.push(p);
    }
    return { folder, files };
  });
  // finds where in the recordings each video was filmed, by their sound
  ipcMain.handle('media:matchSound', async (_e, videos: string[], audios: string[]) => {
    const all = [...videos, ...audios];
    const curves: (Curves | null)[] = all.map(() => null);
    let next = 0, done = 0;
    const worker = async () => {
      while (next < all.length) {
        const i = next++;
        curves[i] = await readCurves(ffmpegPath(), all[i]).catch(() => null);
        send('media:matchProgress', (++done / all.length) * 0.6);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return matchSounds(curves.slice(0, videos.length), curves.slice(videos.length), (p) => send('media:matchProgress', 0.6 + p * 0.4));
  });
  // sound files the built-in player can't play (AIFF, Apple Lossless…): a lossless copy it can play
  ipcMain.handle('media:audioCopy', async (_e, file: string) => {
    const st = await fsp.stat(file);
    const out = path.join(dirs.cache(), `sound-${hashKey(file, st.size, st.mtimeMs)}.flac`);
    if (fs.existsSync(out)) return out;
    const r = await run(['-y', '-i', file, '-map', '0:a:0', '-c:a', 'flac', out + '.part.flac']);
    if (r.code !== 0) throw new Error('소리 변환 실패: ' + r.stderr.slice(-400));
    await fsp.rename(out + '.part.flac', out);
    return out;
  });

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
  // ffmpeg keeps every picture of a reversed range in memory, so a long clip is reversed in short pieces, last one first.
  ipcMain.handle('media:reverse', async (_e, file: string, inT: number, outT: number) => {
    const out = path.join(dirs.cache(), `rev2-${hashKey(file, inT, outT)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const fps = Math.min(120, info.fps || 30);
    const total = Math.max(1, Math.round((outT - inT) * fps));
    const per = Math.max(8, Math.min(120, Math.floor(400e6 / (Math.max(1, info.width * info.height) * 3))));
    const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'];
    const base = out.replace(/\.mp4$/, '');
    const parts: string[] = [];
    const list = base + '.txt', snd = base + '.part.wav';
    try {
      for (let end = total; end > 0; end -= per) {
        const start = Math.max(0, end - per), part = `${base}.part${parts.length}.mp4`;
        parts.push(part);
        const r = await run(['-y', '-ss', (inT + start / fps).toFixed(5), '-i', file, '-an', '-vf', `setpts=PTS-STARTPTS,fps=${fps},trim=end_frame=${end - start},reverse,setpts=N/(${fps}*TB)`, '-r', String(fps), ...enc, part]);
        if (r.code !== 0) throw new Error('되감기 실패: ' + r.stderr.slice(-400));
        send('media:proxyProgress', { file, progress: (total - start) / total });
      }
      await fsp.writeFile(list, parts.map((p) => `file '${path.basename(p)}'`).join('\n'));
      const args = ['-y', '-f', 'concat', '-safe', '0', '-i', list];
      if (info.hasAudio) {
        const a = await run(['-y', '-ss', String(inT), '-to', String(outT), '-i', file, '-vn', '-af', 'areverse', snd]);
        if (a.code !== 0) throw new Error('되감기 실패: ' + a.stderr.slice(-400));
        args.push('-i', snd, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k');
      }
      const r = await run([...args, '-c:v', 'copy', out + '.part.mp4']);
      if (r.code !== 0) throw new Error('되감기 실패: ' + r.stderr.slice(-400));
      await fsp.rename(out + '.part.mp4', out);
    } finally {
      for (const f of [...parts, list, snd]) await fsp.unlink(f).catch(() => {});
    }
    return out;
  });

  // recordings come as WebM without a length and can't be jumped around in: keep them as WAV
  ipcMain.handle('media:toWav', async (_e, file: string) => {
    const out = file.replace(/\.\w+$/, '') + '.wav';
    const r = await run(['-y', '-i', file, '-vn', '-ar', '48000', out]);
    if (r.code !== 0) throw new Error('녹음 저장 실패: ' + r.stderr.slice(-400));
    if (out !== file) await fsp.unlink(file).catch(() => {});
    return out;
  });

  // iPhone photos (HEIC): the Mac's own converter turns them into JPEG
  ipcMain.handle('media:heic', async (_e, file: string) => {
    if (process.platform !== 'darwin') throw new Error('아이폰 HEIC 사진은 맥에서만 바로 열 수 있어요. JPG로 바꿔서 넣어 주세요');
    const st = await fsp.stat(file);
    const out = path.join(dirs.media(), `heic-${hashKey(file, st.size, st.mtimeMs)}.jpg`);
    if (fs.existsSync(out)) return out;
    const code = await new Promise<number>((res) => {
      const p = spawn('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', file, '--out', out]);
      p.on('close', (c) => res(c ?? 1));
      p.on('error', () => res(1));
    });
    if (code !== 0 || !fs.existsSync(out)) throw new Error('HEIC 사진을 바꾸지 못했어요');
    return out;
  });

  // files a project points to that are no longer there
  ipcMain.handle('media:missing', async (_e, files: string[]) => {
    const out: string[] = [];
    for (const f of new Set(files)) if (f && !f.startsWith('data:') && !(await exists(f))) out.push(f);
    return out;
  });
  // the same check, and what became of them: found under a name that only looks the same, or on a disk that is unplugged
  ipcMain.handle('media:whereNow', async (_e, files: string[]) => {
    const moved: Record<string, string> = {}, missing: string[] = [], unplugged = new Set<string>();
    const lists = new Map<string, Promise<string[]>>();
    for (const f of new Set(files)) {
      if (!f || f.startsWith('data:') || (await exists(f))) continue;
      const now = await sameNamed(f, lists);
      if (now) { moved[f] = now; continue; }
      missing.push(f);
      const disk = /^\/Volumes\/([^/]+)/.exec(f)?.[1] ?? /^([a-z]:)\\/i.exec(f)?.[1];
      if (disk && !(await exists(disk.endsWith(':') ? disk + '\\' : '/Volumes/' + disk))) unplugged.add(disk.normalize('NFC'));
    }
    return { moved, missing, unplugged: [...unplugged] };
  });
  // asks for a folder and finds files in it by name: { old path: new path }
  ipcMain.handle('media:findInFolder', async (_e, files: string[]) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: '영상이 들어 있는 폴더 고르기' });
    if (r.canceled || !r.filePaths[0]) return null;
    return Object.fromEntries(await findFiles(r.filePaths[0], files));
  });

  // Speed curve: re-times a clip range so its speed changes smoothly (points = speeds spread evenly over the source range).
  ipcMain.handle('media:speedCurve', async (_e, file: string, inT: number, outT: number, points: number[], fps: number) => {
    const out = path.join(dirs.cache(), `curve-${hashKey(file, inT, outT, points.join(','), fps)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const N = 40, span = outT - inT;
    const speedAt = (u: number) => {
      const x = Math.min(1, Math.max(0, u)) * (points.length - 1);
      const i = Math.min(points.length - 2, Math.floor(x));
      return points[i] + (points[i + 1] - points[i]) * (x - i);
    };
    const segs: { a: number; b: number; s: number; o: number }[] = [];
    let o = 0;
    for (let k = 0; k < N; k++) {
      const a = (span * k) / N, b = (span * (k + 1)) / N, s = Math.min(8, Math.max(0.1, speedAt((k + 0.5) / N)));
      segs.push({ a, b, s, o });
      o += (b - a) / s;
    }
    // output time as a piecewise-linear function of the input time T (nested ifs, innermost = last segment)
    let expr = '';
    for (let k = N - 1; k >= 0; k--) {
      const g = segs[k];
      const lin = `(${g.o.toFixed(6)}+(T-${g.a.toFixed(6)})/${g.s.toFixed(6)})`;
      expr = k === N - 1 ? lin : `if(lt(T\\,${g.b.toFixed(6)})\\,${lin}\\,${expr})`;
    }
    const vf = `setpts=PTS-STARTPTS,setpts=${expr}/TB,fps=${fps}`;
    const args = ['-y', '-ss', String(inT), '-to', String(outT), '-i', file, '-filter_complex'];
    let fc = `[0:v]${vf}[v]`;
    if (info.hasAudio) {
      const cuts = segs.slice(1).map((g) => g.a.toFixed(4)).join('|');
      fc += `;[0:a]asetpts=PTS-STARTPTS,asegment=timestamps=${cuts}` + segs.map((_, k) => `[as${k}]`).join('');
      fc += segs.map((g, k) => `;[as${k}]asetpts=PTS-STARTPTS${atempoChain(g.s).map((x) => ',' + x).join('')}[at${k}]`).join('');
      fc += ';' + segs.map((_, k) => `[at${k}]`).join('') + `concat=n=${N}:v=0:a=1[a]`;
    }
    args.push(fc, '-map', '[v]');
    if (info.hasAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out + '.part.mp4');
    const r = await run(args);
    if (r.code !== 0) throw new Error('속도 곡선 실패: ' + r.stderr.slice(-600));
    await fsp.rename(out + '.part.mp4', out);
    return out;
  });

  // ---- LUTs (.cube colour tables, e.g. DJI D-Log M or Apple Log to normal colour) ----
  ipcMain.handle('lut:list', () => luts.list());
  ipcMain.handle('lut:read', (_e, id: string) => luts.read(id));
  ipcMain.handle('lut:add', (_e, paths: string[]) => luts.add(paths));
  ipcMain.handle('lut:import', async () => {
    const r = await dialog.showOpenDialog(win!, {
      // on a Mac one window picks files and folders alike
      properties: ['openFile', 'multiSelections', ...(process.platform === 'darwin' ? ['openDirectory' as const] : [])],
      filters: [{ name: 'LUT (.cube)', extensions: ['cube'] }],
    });
    return r.canceled ? { added: [], failed: [] } : luts.add(r.filePaths);
  });
  ipcMain.handle('lut:remove', (_e, id: string) => luts.remove(id));
  // makes a colour-corrected copy of a clip range: the LUT is applied by ffmpeg on the original (10-bit) pictures
  ipcMain.handle('media:applyLut', async (_e, file: string, inT: number, outT: number, lutId: string, strength: number) => {
    if (!LUT_ID.test(lutId)) throw new Error('bad lut');
    const out = path.join(dirs.cache(), `graded-${hashKey(file, inT, outT, lutId, strength)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const dur = Math.max(0.1, outT - inT);
    const progress = (s: string) => {
      const m = /time=(\d+:\d+:[\d.]+)/.exec(s);
      if (m) send('media:proxyProgress', { file, progress: Math.min(1, parseTime(m[1]) / dur) });
    };
    const vf = lutChain(lutId, strength) + ',format=yuv420p';
    const args = ['-y', '-ss', String(inT), '-to', String(outT), '-i', file, '-vf', vf, '-c:v', 'libx264', '-preset', 'fast', '-crf', '15'];
    if (info.hasAudio) args.push('-c:a', 'aac', '-b:a', '192k');
    args.push(out + '.part.mp4');
    const r = await run(args, progress, dirs.luts());
    if (r.code !== 0) throw new Error('LUT 적용 실패: ' + r.stderr.slice(-600));
    await fsp.rename(out + '.part.mp4', out);
    return out;
  });

  // Stabilization (two passes of vid.stab; falls back to the simpler deshake filter when vid.stab is missing).
  ipcMain.handle('media:stabilize', async (_e, file: string, inT: number, outT: number, strength: number) => {
    const out = path.join(dirs.cache(), `stab-${hashKey(file, inT, outT, strength)}.mp4`);
    if (fs.existsSync(out)) return out;
    const info = await probe(file);
    const dur = Math.max(0.1, outT - inT);
    const progress = (s: string) => {
      const m = /time=(\d+:\d+:[\d.]+)/.exec(s);
      if (m) send('media:proxyProgress', { file, progress: Math.min(1, parseTime(m[1]) / dur) });
    };
    const cwd = dirs.cache();
    const trf = `stab-${hashKey(file, inT, outT)}.trf`; // relative name: no path escaping problems in the filter string
    const range = ['-ss', String(inT), '-to', String(outT), '-i', file];
    const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'];
    if (info.hasAudio) enc.push('-c:a', 'aac', '-b:a', '192k');
    const smoothing = [10, 20, 40][Math.max(0, Math.min(2, strength))];
    let r = await run(['-y', ...range, '-vf', `vidstabdetect=shakiness=6:accuracy=15:result=${trf}`, '-f', 'null', '-'], progress, cwd);
    if (r.code === 0) {
      r = await run(['-y', ...range, '-vf', `vidstabtransform=input=${trf}:smoothing=${smoothing}:optzoom=1:interpol=bicubic,unsharp=5:5:0.6:3:3:0.3`, ...enc, out + '.part.mp4'], progress, cwd);
    }
    if (r.code !== 0) {
      r = await run(['-y', ...range, '-vf', `deshake=rx=${[16, 32, 64][Math.max(0, Math.min(2, strength))]}:ry=${[16, 32, 64][Math.max(0, Math.min(2, strength))]}:edge=mirror`, ...enc, out + '.part.mp4'], progress);
    }
    await fsp.unlink(path.join(cwd, trf)).catch(() => {});
    if (r.code !== 0) throw new Error('손떨림 보정 실패: ' + r.stderr.slice(-600));
    await fsp.rename(out + '.part.mp4', out);
    return out;
  });

  // Voice effects / noise removal: writes a processed copy of the whole sound track with the same timing.
  ipcMain.handle('media:audioFx', async (_e, file: string, preset: string, denoise: boolean) => {
    const st = await fsp.stat(file);
    const out = path.join(dirs.cache(), `afx2-${hashKey(file, st.size, st.mtimeMs, preset, String(denoise))}.flac`);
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
      // phone: very narrow band, low sample rate, crunchy and squashed
      phone: [
        'highpass=f=500', 'highpass=f=500', 'lowpass=f=2600', 'lowpass=f=2600', 'equalizer=f=1400:t=q:w=1.2:g=9',
        'aresample=8000', 'acrusher=bits=8:mode=log:mix=0.5', 'aresample=48000',
        'acompressor=threshold=0.03:ratio=12:attack=3:release=60:makeup=4', 'alimiter=limit=0.9',
      ],
      // old radio: boxy mid boost, saturation, a gentle wobble and hiss (hiss is mixed in below)
      radio: [
        'highpass=f=280', 'highpass=f=280', 'lowpass=f=3800', 'lowpass=f=3800', 'equalizer=f=900:t=q:w=0.8:g=10',
        'volume=4', 'asoftclip=type=tanh', 'tremolo=f=5:d=0.12', 'volume=0.6',
      ],
    };
    const chain = ['aresample=48000', ...(denoise ? ['highpass=f=70', 'afftdn=nf=-28:tn=1'] : []), ...(PRESETS[preset] ?? [])];
    const args = ['-y', '-i', file, '-vn'];
    if (preset === 'radio') {
      args.push('-filter_complex', `[0:a]${chain.join(',')}[v];anoisesrc=c=pink:r=48000:a=0.05,highpass=f=1500,lowpass=f=5000[n];[v][n]amix=inputs=2:duration=first:normalize=0[a]`, '-map', '[a]');
    } else args.push('-af', chain.join(','));
    args.push('-ac', '2', '-ar', '48000', '-c:a', 'flac', out + '.part.flac');
    const r = await run(args);
    if (r.code !== 0) throw new Error('소리 효과 실패: ' + r.stderr.slice(-400));
    await fsp.rename(out + '.part.flac', out);
    return out;
  });

  // Audio waveform peaks (50 per second), computed with ffmpeg so any video/audio format works.
  // loudness in dB every 20 ms (max of neighbours, like the auto-edit tool) for cutting pauses
  ipcMain.handle('claude:keyStatus', () => claudeKeyStatus());
  ipcMain.handle('claude:setKey', (_e, key: string | null) => claudeSetKey(key));
  ipcMain.handle('claude:openConsole', () => shell.openExternal('https://console.anthropic.com/settings/keys'));
  ipcMain.handle('ai:status', () => aiStatus());
  ipcMain.handle('ai:models', (_e, provider: string) => aiModels(provider));
  ipcMain.handle('ai:ask', (_e, provider: string, prompt: string, model?: string) => aiAsk(provider, prompt, model));
  ipcMain.handle('ai:setGeminiKey', (_e, key: string | null) => aiSetGeminiKey(key));
  ipcMain.handle('edit:text', (_e, cmd: string) => editText(cmd));
  ipcMain.handle('edit:clipboard', () => clipboard.readText());
  ipcMain.handle('ai:open', (_e, page: string) => aiOpen(page));
  ipcMain.handle('ai:chatgptSignIn', () => chatgptSignIn());
  ipcMain.handle('ai:chatgptCancel', () => cancelSignIn());
  ipcMain.handle('ai:chatgptSignOut', () => chatgptSignOut());
  ipcMain.handle('claude:pickShorts', (_e, ask: ShortsAsk) => pickShorts(ask));
  // and, from the same reading, which of those pieces are only air (breaths)
  const listenTo = async (file: string, what: 'levels' | 'hiss') => {
    const st = await fsp.stat(file);
    const cache = (k: string) => path.join(dirs.cache(), `${k}2-${hashKey(file, st.size, st.mtimeMs)}.bin`);
    const cacheFile = cache(what);
    if (fs.existsSync(cacheFile)) {
      const b = await fsp.readFile(cacheFile);
      return what === 'hiss' ? new Uint8Array(b) : new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    }
    const RATE = 16000, HOPN = HISS_N; // 20 ms
    const out: number[] = [], air: number[] = [], piece = new Float32Array(HOPN);
    let carry: Buffer = Buffer.alloc(0);
    let sum = 0, n = 0;
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', file, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { windowsHide: true });
      p.stdout.on('data', (chunk: Buffer) => {
        const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
        const usable = buf.length - (buf.length % 2);
        for (let i = 0; i < usable; i += 2) {
          const v = buf.readInt16LE(i) / 32768;
          sum += v * v;
          piece[n] = v;
          if (++n === HOPN) { air.push(isHiss(piece) ? 1 : 0); out.push(20 * Math.log10(Math.sqrt(sum / HOPN) + 1e-7)); sum = 0; n = 0; }
        }
        carry = buf.subarray(usable);
      });
      p.stderr.on('data', () => {});
      p.on('close', (code) => (code === 0 || out.length ? resolve() : reject(new Error('소리를 읽지 못했어요'))));
      p.on('error', reject);
    });
    const db = new Float32Array(out.length);
    for (let i = 0; i < out.length; i++) db[i] = Math.max(out[i], out[i - 1] ?? -200, out[i + 1] ?? -200);
    const hiss = Uint8Array.from(air);
    await fsp.writeFile(cache('levels'), Buffer.from(db.buffer)).catch(() => {});
    await fsp.writeFile(cache('hiss'), hiss).catch(() => {});
    return what === 'hiss' ? hiss : db;
  };
  ipcMain.handle('media:levels', (_e, file: string) => listenTo(file, 'levels'));
  ipcMain.handle('media:hiss', (_e, file: string) => listenTo(file, 'hiss'));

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
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', file, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { windowsHide: true });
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

  // Filmstrip: small frames along a video (one image of tiles) for the timeline clips
  ipcMain.handle('media:filmstrip', async (_e, file: string) => {
    const st = await fsp.stat(file);
    const info = await probe(file);
    const dur = info.duration || 1;
    const count = Math.max(2, Math.min(120, Math.ceil(dur / 0.5)));
    const interval = dur / count;
    const COLS = 12, rows = Math.ceil(count / COLS);
    const out = path.join(dirs.cache(), `strip-${hashKey(file, st.size, st.mtimeMs, count)}.jpg`);
    const meta = { path: out, count, interval, cols: COLS, rows, tileH: 72 };
    if (fs.existsSync(out)) return meta;
    // long files: only decode key frames (much faster; times are close enough for little pictures)
    const fast = dur > 90 ? ['-skip_frame', 'nokey'] : [];
    const r = await run(['-y', ...fast, '-i', file, '-an', '-vf', `fps=${(1 / interval).toFixed(6)},scale=-2:72,tile=${COLS}x${rows}`, '-frames:v', '1', '-q:v', '4', out + '.part.jpg']);
    if (r.code !== 0) throw new Error('filmstrip failed: ' + r.stderr.slice(-300));
    await fsp.rename(out + '.part.jpg', out);
    return meta;
  });

  // Beat detection: spectral-flux onsets -> tempo by autocorrelation -> beat times by dynamic programming.
  ipcMain.handle('media:beats', async (_e, file: string) => {
    const st = await fsp.stat(file);
    const cacheFile = path.join(dirs.cache(), `beats-${hashKey(file, st.size, st.mtimeMs)}.json`);
    if (fs.existsSync(cacheFile)) return JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
    const SR = 11025;
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve) => {
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', 'pipe:1'], { windowsHide: true });
      p.stdout.on('data', (c: Buffer) => chunks.push(c));
      p.stderr.on('data', () => {});
      p.on('close', () => resolve());
      p.on('error', () => resolve());
    });
    const buf = Buffer.concat(chunks);
    const n = Math.floor(buf.length / 2);
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(i * 2) / 32768;
    const res = detectBeats(x, SR);
    await fsp.writeFile(cacheFile, JSON.stringify(res)).catch(() => {});
    return res;
  });

  ipcMain.handle('tts:voices', () => listVoices().catch(() => []));
  ipcMain.handle('tts:speak', async (_e, text: string, voice: string, rate: number) => {
    const out = path.join(dirs.media(), `tts-${Date.now()}-${hashKey(text, voice, rate)}.wav`);
    await speak(text, voice, rate, out);
    return out;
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
      opts: { outPath: string; width: number; height: number; fps: number; duration: number; quality: string; audio: AudioSegment[]; sources?: string[]; cover?: string; format?: 'mp4' | 'gif' },
    ) => {
      if (exporting) throw new Error('이미 내보내기가 진행 중입니다');
      exporting = true;
      let tmpAudio: string | undefined;
      try {
        await checkOutPath(opts.outPath, opts.sources ?? []);
        const part = partOf(opts.outPath);
        // find out right away if this place can't be written to, not after an hour of work
        await fsp.writeFile(part, '').catch((e) => { throw exportError(e.code === 'ENOENT' ? 'No such file or directory' : e.code === 'ENOSPC' ? 'ENOSPC' : 'Permission denied'); });
        await fsp.unlink(part).catch(() => {});
        if (opts.format === 'gif') {
          // animated GIF: best 256-colour palette for the whole clip, loops forever, no sound
          const enc = startEncoder([
            '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${opts.width}x${opts.height}`, '-r', String(opts.fps), '-i', '-',
            '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
            '-loop', '0', '-t', opts.duration.toFixed(3), part,
          ]);
          exportSession = { ...enc, cancelled: false, part, outPath: opts.outPath };
          return true;
        }
        if (opts.audio.length) {
          tmpAudio = path.join(dirs.cache(), `mix-${Date.now()}.wav`);
          const r = await mix(opts.audio, opts.duration, tmpAudio);
          if (r.code !== 0) throw exportError(r.stderr);
        }
        const args = [
          '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${opts.width}x${opts.height}`, '-r', String(opts.fps), '-i', '-',
        ];
        if (tmpAudio) args.push('-i', tmpAudio);
        else args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
        const cover = opts.cover && fs.existsSync(opts.cover) ? opts.cover : undefined;
        if (cover) args.push('-i', cover);
        args.push('-map', '0:v', '-map', '1:a');
        // cover picture: stored as the file's thumbnail, and saved next to the video for uploading
        if (cover) args.push('-map', '2:v', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic');
        args.push(
          '-c:v:0', 'libx264', '-preset', 'medium', '-crf', String(QUALITY_CRF[opts.quality] ?? 21), '-pix_fmt:v:0', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k',
          '-t', opts.duration.toFixed(3),
          '-movflags', '+faststart',
          part,
        );
        exportSession = { ...startEncoder(args), tmpAudio, cancelled: false, part, outPath: opts.outPath, cover };
        return true;
      } catch (e) {
        exporting = false;
        if (tmpAudio) fsp.unlink(tmpAudio).catch(() => {});
        throw e;
      }
    },
  );

  // sound only: mix every clip's sound, then save as MP3 (or WAV)
  // the whole timeline's sound as 16 kHz mono float samples (input for speech recognition)
  ipcMain.handle('audio:timelinePcm', async (_e, duration: number, segs: AudioSegment[]) => {
    if (!segs.length) return null;
    const wav = path.join(dirs.cache(), `asr-${Date.now()}.wav`);
    const r = await mix(segs, duration, wav);
    if (r.code !== 0) throw new Error('오디오 합치기 실패: ' + r.stderr.slice(-600));
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpegPath(), ['-v', 'error', '-i', wav, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { windowsHide: true });
      p.stdout.on('data', (d: Buffer) => chunks.push(d));
      p.on('error', reject);
      p.on('close', () => resolve());
    });
    fsp.unlink(wav).catch(() => {});
    const buf = Buffer.concat(chunks);
    return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 4)));
  });

  ipcMain.handle('export:audioOnly', async (_e, outPath: string, duration: number, segs: AudioSegment[]) => {
    if (!segs.length) throw new Error('소리가 있는 클립이 없어요');
    await checkOutPath(outPath, segs.map((s) => s.path));
    const wav = path.join(dirs.cache(), `mix-${Date.now()}.wav`);
    const part = partOf(outPath);
    try {
      const r = await mix(segs, duration, wav);
      if (r.code !== 0) throw exportError(r.stderr);
      const e = await run(['-y', '-i', wav, ...(/\.wav$/i.test(outPath) ? ['-c', 'copy'] : ['-c:a', 'libmp3lame', '-b:a', '192k']), part]);
      if (e.code !== 0) throw exportError(e.stderr);
      await fsp.rename(part, outPath);
    } finally {
      await fsp.unlink(wav).catch(() => {});
      await fsp.unlink(part).catch(() => {});
    }
    return true;
  });

  ipcMain.handle('export:frame', async (_e, frame: Uint8Array) => {
    const s = exportSession;
    if (!s) throw new Error('내보내기 세션 없음');
    const ended = async () => { throw exportError((await s.done).stderr); };
    if (s.proc.exitCode !== null || s.proc.signalCode !== null || s.proc.stdin.destroyed) await ended();
    const ok = s.proc.stdin.write(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength));
    // the encoder may stop while we wait (disk full…): then say so instead of waiting forever
    if (!ok) {
      let drained: () => void = () => {};
      const drain = new Promise<'drain'>((res) => { drained = () => res('drain'); s.proc.stdin.once('drain', drained); });
      const first = await Promise.race([drain, s.done.then(() => 'end' as const)]);
      s.proc.stdin.removeListener('drain', drained);
      if (first === 'end') await ended();
    }
    return true;
  });

  ipcMain.handle('export:finish', async () => {
    const s = exportSession;
    if (!s) throw new Error('내보내기 세션 없음');
    s.proc.stdin.end();
    const r = await s.done;
    exportSession = null;
    exporting = false;
    if (s.tmpAudio) fsp.unlink(s.tmpAudio).catch(() => {});
    if (r.code !== 0) {
      await fsp.unlink(s.part).catch(() => {});
      throw exportError(r.stderr);
    }
    await fsp.rename(s.part, s.outPath).catch(async (e) => {
      await fsp.unlink(s.part).catch(() => {});
      throw new Error(e.code === 'EBUSY' || e.code === 'EPERM' ? '같은 이름의 파일이 다른 프로그램에서 열려 있어요. 닫고 다시 내보내 주세요.' : String(e.message));
    });
    if (s.cover) await fsp.copyFile(s.cover, s.outPath.replace(/\.mp4$/i, '') + '-cover' + (path.extname(s.cover) || '.png')).catch(() => {});
    return true;
  });

  ipcMain.handle('export:cancel', async () => {
    const s = exportSession;
    if (!s) return true;
    s.cancelled = true;
    s.proc.kill('SIGKILL');
    await s.done;
    exportSession = null;
    exporting = false;
    if (s.tmpAudio) fsp.unlink(s.tmpAudio).catch(() => {});
    await fsp.unlink(s.part).catch(() => {});
    return true;
  });

  // ---------- projects ----------
  let saving: Promise<void> = Promise.resolve();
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
    // one after the other: two saves at once would write into the same temporary file
    const job = saving.then(async () => {
      await fsp.writeFile(file + '.tmp', json, 'utf8');
      await fsp.rename(file + '.tmp', file);
    });
    saving = job.catch(() => {});
    await job;
    return true;
  });
  ipcMain.handle('project:load', async (_e, id: string) =>
    fsp.readFile(path.join(dirs.projects(), safeId(id) + '.moa'), 'utf8'),
  );
  ipcMain.handle('project:delete', async (_e, id: string) => {
    await fsp.unlink(path.join(dirs.projects(), safeId(id) + '.moa')).catch(() => {});
    return true;
  });

  // ---------- project files the user keeps (like a Final Cut library) ----------
  ipcMain.handle('projectfile:save', (_e, json: string, name: string, archive: boolean) => saveProjectFile(json, name, archive));
  ipcMain.handle('projectfile:open', (_e, file?: string) => openProjectFile(file));
  ipcMain.handle('projectfile:pending', () => { const f = pendingOpen; pendingOpen = null; return f; });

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
    // the LUTs it uses go along, so the template looks the same on another computer
    const packed = await luts.pack(json);
    await fsp.writeFile(r.filePath, packed.length ? JSON.stringify({ ...JSON.parse(json), luts: packed }) : json, 'utf8');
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
      let text = await fsp.readFile(f, 'utf8');
      if (text.length > 60 * 1024 * 1024) continue; // refuse oversized files
      try {
        const { luts: packed, ...rest } = JSON.parse(text);
        if (packed) { await luts.unpack(packed); text = JSON.stringify(rest); }
      } catch { /* not a template: the page says so */ }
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
    const exts = ext === 'srt' ? ['srt', 'vtt'] : [ext];
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: exts.map((x) => x.toUpperCase()).join(', '), extensions: exts }] });
    if (r.canceled) return null;
    return fsp.readFile(r.filePaths[0], 'utf8');
  });
  // subtitle files picked or dropped by the user (only these text types are read)
  ipcMain.handle('file:readCaptions', async (_e, p: string) => {
    if (!/\.(srt|vtt)$/i.test(p)) throw new Error('not a subtitle file');
    const buf = await fsp.readFile(p);
    // UTF-8 first; Korean subtitle files are often saved as EUC-KR (CP949)
    const utf = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    if (!utf.includes('\uFFFD')) return utf;
    try { return new TextDecoder('euc-kr').decode(buf); } catch { return utf; }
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

// a .moa double-clicked in Finder / Explorer: hand it to the page (or keep it until the page asks)
let pendingOpen: string | null = process.argv.find((a) => /\.moa$/i.test(a)) ?? null;
function openFromOs(file: string) {
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
    win.webContents.send('projectfile:openRequest', file);
    if (win.isMinimized()) win.restore();
    win.focus();
  } else pendingOpen = file;
}
app.on('open-file', (e, file) => { e.preventDefault(); openFromOs(file); });
if (!app.requestSingleInstanceLock()) app.quit();
else app.on('second-instance', (_e, argv) => { const f = argv.find((a) => /\.moa$/i.test(a)); if (f) openFromOs(f); else if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

type PMedia = { id: string; path: string; playPath: string; name: string; thumb?: string };
type PTrack = { clips: { sticker?: { kind: string; value: string }; voice?: { file: string } }[] };
type PFile = { id: string; name: string; media: PMedia[]; tracks: PTrack[]; compounds?: Record<string, { tracks?: PTrack[] }>; savedFrom?: string; luts?: unknown };
/** every clip, also the ones inside compound clips */
const clipsOf = (p: PFile) => [...p.tracks, ...Object.values(p.compounds ?? {}).flatMap((d) => d.tracks ?? [])].flatMap((t) => t.clips ?? []);
const exists = (p: string) => fsp.access(p).then(() => true, () => false);

/** .moa = the project as JSON. Archive = a folder with the .moa and copies of every file it uses (paths stored relative). */
async function saveProjectFile(json: string, name: string, archive: boolean): Promise<string | null> {
  const clean = (name || '프로젝트').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  const r = await dialog.showSaveDialog(win!, {
    title: archive ? '보관함으로 저장 (영상까지 한 폴더에)' : '프로젝트 파일로 저장',
    defaultPath: path.join(app.getPath('documents'), archive ? clean + ' 보관함' : clean + '.moa'),
    filters: archive ? [] : [{ name: 'Movie Edit App 프로젝트', extensions: ['moa'] }],
    buttonLabel: '저장',
  });
  if (r.canceled || !r.filePath) return null;
  const p = JSON.parse(json) as PFile;
  const packed = await luts.pack(json);
  if (packed.length) p.luts = packed;
  if (!archive) {
    const out = /\.moa$/i.test(r.filePath) ? r.filePath : r.filePath + '.moa';
    await fsp.writeFile(out, JSON.stringify(p), 'utf8');
    return out;
  }
  const folder = r.filePath.replace(/\.moa$/i, '');
  const mediaDir = path.join(folder, 'media');
  await fsp.mkdir(mediaDir, { recursive: true });
  const used = new Set<string>();
  const copied = new Map<string, string>();
  const copy = async (src: string): Promise<string> => {
    if (!src || src.startsWith('data:') || src.startsWith('./')) return src;
    const hit = copied.get(src);
    if (hit) return hit;
    if (!(await exists(src))) return src;
    const ext = path.extname(src);
    const base = path.basename(src, ext).replace(/[\\/:*?"<>|]/g, '_');
    let nm = base + ext, i = 2;
    while (used.has(nm.toLowerCase())) nm = `${base} ${i++}${ext}`;
    used.add(nm.toLowerCase());
    win?.webContents.send('projectfile:progress', `영상 모으는 중… ${path.basename(src)}`);
    await fsp.copyFile(src, path.join(mediaDir, nm));
    const rel = './media/' + nm;
    copied.set(src, rel);
    return rel;
  };
  for (const m of p.media) {
    const orig = m.path;
    m.path = await copy(m.path);
    m.playPath = m.playPath === orig ? m.path : await copy(m.playPath);
  }
  for (const c of clipsOf(p)) {
    if (c.sticker?.kind === 'image') c.sticker.value = await copy(c.sticker.value);
    if (c.voice?.file) c.voice.file = await copy(c.voice.file);
  }
  const out = path.join(folder, path.basename(folder) + '.moa');
  await fsp.writeFile(out, JSON.stringify(p), 'utf8');
  return out;
}

/** finds a file by name in a folder (a few levels deep) */
const FOLDER_MEDIA = /\.(mp4|mov|m4v|webm|mkv|avi|mp3|wav|m4a|aac|ogg|flac|opus|aif|aiff|caf|png|jpe?g|gif|webp|heic|heif)$/i;
const FOLDER_SOUND = /\.(mp3|wav|m4a|aac|ogg|flac|opus|aif|aiff|caf)$/i;
const FOLDER_VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
/** the media in a folder, by name (01, 2, 10 in counting order); its subfolders only when it has no video or no sound itself */
async function mediaInFolder(dir: string): Promise<string[]> {
  const read = async (d: string) => (await fsp.readdir(d, { withFileTypes: true }).catch(() => [] as import('node:fs').Dirent[])).filter((e) => !e.name.startsWith('.'));
  const media = (d: string, list: import('node:fs').Dirent[]) => list.filter((e) => !e.isDirectory() && FOLDER_MEDIA.test(e.name)).map((e) => path.join(d, e.name));
  const top = await read(dir);
  const files = media(dir, top);
  if (!files.some((f) => FOLDER_SOUND.test(f)) || !files.some((f) => FOLDER_VIDEO.test(f))) {
    // 편집결과 = what the auto-edit tool made from this folder
    for (const e of top) if (e.isDirectory() && e.name.normalize('NFC') !== '편집결과') { const sub = path.join(dir, e.name); files.push(...media(sub, await read(sub))); }
  }
  return files.sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
}

/** one spelling for a name: Korean letters can be stored joined or in pieces, which looks the same but isn't */
const plainName = (x: string) => x.normalize('NFC').toLowerCase();

/** all files in a folder (four levels down) with one of these names */
async function findByName(dir: string, names: Set<string>, found: Map<string, string[]>, depth = 0): Promise<void> {
  if (depth > 4) return;
  let entries: import('node:fs').Dirent[] = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name), name = plainName(e.name);
    if (e.isDirectory()) await findByName(full, names, found, depth + 1);
    else if (names.has(name)) found.set(name, [...(found.get(name) ?? []), full]);
  }
}

/** where these files are inside a folder; of several with the same name, the one whose folders match the old place best */
async function findFiles(dir: string, files: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string[]>(), out = new Map<string, string>();
  await findByName(dir, new Set(files.map((f) => plainName(path.basename(f)))), found);
  for (const f of files) {
    const was = plainName(f).split(/[\\/]/).reverse();
    const same = (x: string) => { const now = plainName(x).split(/[\\/]/).reverse(); let k = 0; while (k < was.length && was[k] === now[k]) k++; return k; };
    const best = (found.get(plainName(path.basename(f))) ?? []).reduce<string | null>((a, b) => (a === null || same(b) > same(a) ? b : a), null);
    if (best) out.set(f, best);
  }
  return out;
}

/** the same path spelled another way, or on a disk the Mac now calls "Name 1" because the old name was still taken */
async function sameNamed(file: string, lists: Map<string, Promise<string[]>>): Promise<string | null> {
  const root = path.parse(file).root;
  const list = (d: string) => { if (!lists.has(d)) lists.set(d, fsp.readdir(d).catch(() => [])); return lists.get(d)!; };
  let at = [root];
  for (const part of file.slice(root.length).split(path.sep)) {
    const want = part.normalize('NFC'), next: string[] = [];
    for (const d of at) {
      const disks = d === '/Volumes';
      for (const n of await list(d)) {
        const name = n.normalize('NFC');
        if (name === want || (disks && name.replace(/ \d+$/, '') === want.replace(/ \d+$/, ''))) next.push(path.join(d, n));
      }
    }
    if (!next.length) return null;
    at = next;
  }
  return at.length === 1 ? at[0] : null;
}

async function openProjectFile(file?: string): Promise<{ json: string; file: string; missing: number } | null> {
  if (!file) {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Movie Edit App 프로젝트', extensions: ['moa'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    file = r.filePaths[0];
  }
  const p = JSON.parse(await fsp.readFile(file, 'utf8')) as PFile;
  if (!Array.isArray(p.media) || !Array.isArray(p.tracks)) throw new Error('Movie Edit App 프로젝트 파일이 아니에요');
  await luts.unpack(p.luts);
  delete p.luts;
  const dir = path.dirname(file);
  // where every referenced file is now: relative to the .moa, as saved, or next to the .moa
  const resolve = async (src: string): Promise<string | null> => {
    if (!src || src.startsWith('data:')) return src;
    if (src.startsWith('./')) { const f = path.join(dir, src.slice(2)); return (await exists(f)) ? f : null; }
    if (await exists(src)) return src;
    for (const f of [path.join(dir, 'media', path.basename(src)), path.join(dir, path.basename(src))]) if (await exists(f)) return f;
    return null;
  };
  const lost: { set: (v: string) => void; name: string; src: string }[] = [];
  const fix = async (src: string, set: (v: string) => void) => {
    const f = await resolve(src);
    if (f) set(f); else lost.push({ set, src, name: path.basename(src.replace(/^\.\//, '')) });
  };
  for (const m of p.media) {
    const same = m.playPath === m.path;
    const old = m.path;
    await fix(m.path, (v) => { if (same || m.playPath === old) m.playPath = v; m.path = v; });
    if (same) continue;
    const copyOf = await resolve(m.playPath);
    if (copyOf) m.playPath = copyOf;
    else { m.playPath = m.path; delete m.thumb; } // the compatible copy is gone: the page makes a new one from the original
  }
  for (const c of clipsOf(p)) {
    if (c.sticker?.kind === 'image') { const s = c.sticker; await fix(s.value, (v) => { s.value = v; }); }
    if (c.voice?.file) c.voice.file = (await resolve(c.voice.file)) ?? ''; // '' = the page makes it again
  }
  if (lost.length) {
    const ask = await dialog.showMessageBox(win!, {
      type: 'question',
      message: `영상·사진 ${lost.length}개를 찾지 못했어요`,
      detail: '파일을 옮겼다면, 들어 있는 폴더를 고르면 이름으로 찾아서 다시 연결해요.\n\n' + [...new Set(lost.map((l) => l.name))].slice(0, 8).join('\n'),
      buttons: ['폴더 고르기…', '그냥 열기'],
      defaultId: 0,
      cancelId: 1,
    });
    if (ask.response === 0) {
      const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: '영상이 들어 있는 폴더 고르기' });
      if (!r.canceled && r.filePaths[0]) {
        const found = await findFiles(r.filePaths[0], lost.map((l) => l.src));
        for (let i = lost.length - 1; i >= 0; i--) {
          const f = found.get(lost[i].src);
          if (f) { lost[i].set(f); lost.splice(i, 1); }
        }
      }
    }
  }
  p.savedFrom = file;
  return { json: JSON.stringify(p), file, missing: lost.length };
}

app.whenReady().then(async () => {
  await ensureDirs();
  await sweepCache();
  protocol.handle('moa', serveFile);
  registerIpc();
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

let quitting = false;
app.on('before-quit', () => { quitting = true; });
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

/** ffmpeg filters for a LUT at some strength; run in the luts folder, so no path needs escaping */
function lutChain(id: string, strength: number) {
  const k = Math.max(0, Math.min(1, strength)), lut = `lut3d=file=${id}.cube:interp=tetrahedral`;
  return k >= 0.999 ? lut : `split[a][b];[b]${lut}[l];[l][a]blend=all_mode=normal:all_opacity=${k.toFixed(3)}`;
}

ipcMain.handle(
  'decoder:open',
  (_e, id: string, o: { path: string; in: number; sourceLen: number; speed: number; fps: number; width: number; height: number; lut?: { id: string; strength: number } }) => {
    const vf = [
      `setpts=(PTS-STARTPTS)/${o.speed.toFixed(6)}`,
      `fps=${o.fps}`,
      `scale=${o.width}:${o.height}:flags=bicubic`,
      // the LUT works on the camera's full colour depth (10-bit log footage would show steps in the sky otherwise)
      ...(o.lut && LUT_ID.test(o.lut.id) ? ['format=gbrp16le', lutChain(o.lut.id, o.lut.strength)] : []),
    ].join(',');
    const args = ['-v', 'error', '-ss', o.in.toFixed(4), '-t', o.sourceLen.toFixed(4), '-i', o.path, '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'];
    const proc = spawn(ffmpegPath(), args, { windowsHide: true, cwd: o.lut ? dirs.luts() : undefined });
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
