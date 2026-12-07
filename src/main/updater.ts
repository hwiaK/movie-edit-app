import { app, BrowserWindow, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Where new versions are published (GitHub Releases). Works without signing certificates:
// Windows runs the new installer silently; on Mac the app swaps its own bundle and restarts.
const RELEASES_API = 'https://api.github.com/repos/hwiaK/movie-edit-app/releases/latest';

export interface UpdateInfo {
  version: string;
  notes: string;
  pageUrl: string;
  assetUrl: string | null;
  assetName: string | null;
}

function newer(a: string, b: string) {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return true;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return false;
  }
  return false;
}

function pickAsset(assets: { name: string; browser_download_url: string }[]) {
  const byExt = (re: RegExp) => assets.find((a) => re.test(a.name));
  if (process.platform === 'darwin') return byExt(new RegExp(`mac-${process.arch}\\.zip$`)) ?? byExt(/mac.*\.zip$/);
  if (process.platform === 'win32') return byExt(/\.exe$/);
  return byExt(/\.AppImage$/);
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!app.isPackaged) return null;
  const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'movie-edit-app' } });
  if (!res.ok) return null;
  const rel = (await res.json()) as { tag_name: string; body?: string; html_url: string; assets: { name: string; browser_download_url: string }[] };
  if (!newer(rel.tag_name, app.getVersion())) return null;
  const a = pickAsset(rel.assets ?? []);
  return { version: rel.tag_name.replace(/^v/, ''), notes: rel.body ?? '', pageUrl: rel.html_url, assetUrl: a?.browser_download_url ?? null, assetName: a?.name ?? null };
}

async function download(url: string, dest: string, onProgress: (p: number) => void) {
  const res = await fetch(url, { headers: { 'User-Agent': 'movie-edit-app' } });
  if (!res.ok || !res.body) throw new Error(`다운로드 실패 (${res.status})`);
  const total = Number(res.headers.get('content-length') ?? 0);
  const out = fs.createWriteStream(dest);
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(value)) await new Promise((r) => out.once('drain', r));
    if (total) onProgress(got / total);
  }
  await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
}

function run(cmd: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'ignore' });
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`${cmd} exited ${c}`))));
    p.on('error', reject);
  });
}

export async function installUpdate(info: UpdateInfo, win: BrowserWindow | null) {
  const progress = (p: number) => win?.webContents.send('update:progress', p);
  if (!info.assetUrl || process.platform === 'linux') {
    await shell.openExternal(info.pageUrl);
    return 'opened';
  }
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'movie-edit-update-'));
  const file = path.join(dir, info.assetName ?? 'update');
  await download(info.assetUrl, file, progress);

  if (process.platform === 'win32') {
    // NSIS installer: /S = silent, --force-run = start the app again when done
    spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 300);
    return 'installing';
  }

  // macOS: unpack the new .app, then a tiny script replaces the running app after it quits and reopens it.
  const unpacked = path.join(dir, 'unpacked');
  await fsp.mkdir(unpacked);
  await run('/usr/bin/ditto', ['-x', '-k', file, unpacked]);
  const newApp = (await fsp.readdir(unpacked)).find((n) => n.endsWith('.app'));
  if (!newApp) throw new Error('업데이트 파일에 앱이 없어요');
  const current = process.execPath.replace(/\/Contents\/MacOS\/[^/]+$/, '');
  if (!current.endsWith('.app')) throw new Error('앱 위치를 찾지 못했어요');
  const script = path.join(dir, 'swap.sh');
  await fsp.writeFile(
    script,
    `#!/bin/sh
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
rm -rf "${current}.old"
mv "${current}" "${current}.old" && mv "${path.join(unpacked, newApp)}" "${current}" && rm -rf "${current}.old"
xattr -cr "${current}" 2>/dev/null
open "${current}"
`,
    { mode: 0o755 },
  );
  spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 300);
  return 'installing';
}
