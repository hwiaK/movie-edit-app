// LUTs: .cube colour tables (camera log -> normal colour, or a look someone made).
// Kept in <userData>/luts as lut-<hash>.cube, with a .json side file holding the display name. Taking one off the list
// removes only the side file, so projects that already use it keep their colour.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export interface LutMeta { id: string; name: string }
export interface LutTable { size: number; data: Float32Array }
interface PackedLut extends LutMeta { gz: string }

export const LUT_ID = /^lut-[0-9a-f]+$/;
const MAX_FILE = 64 * 1024 * 1024;

/**
 * reads a .cube file into a 3D table for colours 0..1, red changing fastest. `plain` = the file is exactly that already;
 * tables of one dimension or for another input range are turned into one (ffmpeg and the preview only know plain ones).
 */
export function parseCube(text: string): LutTable & { plain: boolean } {
  let size3 = 0, size1 = 0;
  let lo = [0, 0, 0], hi = [1, 1, 1];
  const nums: number[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const w = line.split(/\s+/);
    if (/^[-+.\d]/.test(line)) {
      if (w.length < 3) throw new Error('숫자가 모자란 줄이 있어요');
      for (let i = 0; i < 3; i++) nums.push(Number(w[i]));
      continue;
    }
    const v = w.slice(1).map(Number);
    switch (w[0].toUpperCase()) {
      case 'LUT_3D_SIZE': size3 = v[0]; break;
      case 'LUT_1D_SIZE': size1 = v[0]; break;
      case 'DOMAIN_MIN': lo = v.slice(0, 3); break;
      case 'DOMAIN_MAX': hi = v.slice(0, 3); break;
      case 'LUT_3D_INPUT_RANGE':
      case 'LUT_1D_INPUT_RANGE': lo = [v[0], v[0], v[0]]; hi = [v[1], v[1], v[1]]; break;
      default: break; // TITLE and notes of other programs
    }
  }
  if (size3 && size1) throw new Error('1D와 3D가 섞인 LUT는 아직 읽지 못해요');
  const size = size3 || size1;
  if (!Number.isInteger(size) || size < 2 || size > (size3 ? 129 : 65536)) throw new Error('LUT(.cube) 파일이 아니에요');
  if (nums.length !== (size3 ? size ** 3 : size) * 3) throw new Error('파일이 잘렸거나 망가졌어요');
  if (nums.some((n) => !Number.isFinite(n)) || [...lo, ...hi].some((n) => !Number.isFinite(n)) || hi.some((h, i) => h <= lo[i])) throw new Error('읽을 수 없는 숫자가 있어요');

  const plain = !!size3 && lo.every((n) => n === 0) && hi.every((n) => n === 1);
  if (plain) return { size, data: Float32Array.from(nums), plain };

  // where colour v (0..1) of channel c falls in the table
  const at = (v: number, c: number) => Math.min(1, Math.max(0, (v - lo[c]) / (hi[c] - lo[c]))) * (size - 1);
  const N = size3 ? Math.max(33, size) : 65;
  const data = new Float32Array(N ** 3 * 3);
  const axis = [0, 1, 2].map((c) => Array.from({ length: N }, (_, i) => { const p = at(i / (N - 1), c), i0 = Math.min(size - 2, Math.floor(p)); return { i0, f: p - i0 }; }));
  let o = 0;
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const R = axis[0][r], G = axis[1][g], B = axis[2][b];
    for (let c = 0; c < 3; c++) {
      if (size1) {
        const a = [R, G, B][c];
        data[o++] = nums[a.i0 * 3 + c] * (1 - a.f) + nums[(a.i0 + 1) * 3 + c] * a.f;
        continue;
      }
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const x = k & 1, y = (k >> 1) & 1, z = k >> 2;
        const weight = (x ? R.f : 1 - R.f) * (y ? G.f : 1 - G.f) * (z ? B.f : 1 - B.f);
        if (weight) sum += weight * nums[(((B.i0 + z) * size + G.i0 + y) * size + R.i0 + x) * 3 + c];
      }
      data[o++] = sum;
    }
  }
  return { size: N, data, plain };
}

function writeCube(t: LutTable) {
  const out = [`LUT_3D_SIZE ${t.size}`];
  for (let i = 0; i < t.data.length; i += 3) out.push(`${t.data[i].toFixed(6)} ${t.data[i + 1].toFixed(6)} ${t.data[i + 2].toFixed(6)}`);
  return out.join('\n') + '\n';
}

const idOf = (text: string) => 'lut-' + crypto.createHash('sha1').update(text).digest('hex').slice(0, 16);

export class LutShelf {
  constructor(private dir: () => string) {}
  private cube = (id: string) => path.join(this.dir(), id + '.cube');
  private side = (id: string) => path.join(this.dir(), id + '.json');

  async list(): Promise<LutMeta[]> {
    const out: LutMeta[] = [];
    for (const f of await fsp.readdir(this.dir()).catch(() => [] as string[])) {
      if (!f.endsWith('.json')) continue;
      try { out.push(JSON.parse(await fsp.readFile(path.join(this.dir(), f), 'utf8'))); } catch { /* skip */ }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  }

  async read(id: string): Promise<LutTable | null> {
    if (!LUT_ID.test(id)) return null;
    try {
      const { size, data } = parseCube(await fsp.readFile(this.cube(id), 'utf8'));
      return { size, data };
    } catch { return null; }
  }

  private async put(text: string, name: string): Promise<LutMeta> {
    const t = parseCube(text);
    if (!t.plain) text = writeCube(t);
    // the same file again (older versions numbered files another way)
    for (const m of await this.list()) {
      if (m.name === name && LUT_ID.test(m.id) && (await fsp.readFile(this.cube(m.id), 'utf8').catch(() => '')) === text) return m;
    }
    const meta = { id: idOf(text), name };
    await fsp.writeFile(this.cube(meta.id), text);
    await fsp.writeFile(this.side(meta.id), JSON.stringify(meta));
    return meta;
  }

  /** adds .cube files, and the ones inside folders (LUT packs) */
  async add(paths: string[]): Promise<{ added: LutMeta[]; failed: string[] }> {
    const files: string[] = [];
    const look = async (p: string, depth: number) => {
      const st = await fsp.stat(p).catch(() => null);
      if (st?.isDirectory()) {
        if (depth > 4) return;
        for (const n of (await fsp.readdir(p).catch(() => [] as string[])).sort()) if (!n.startsWith('.')) await look(path.join(p, n), depth + 1);
      } else if (/\.cube$/i.test(p)) files.push(p);
    };
    for (const p of paths) await look(p, 0);
    const added: LutMeta[] = [], failed: string[] = [];
    for (const f of files) {
      try {
        if ((await fsp.stat(f)).size > MAX_FILE) throw new Error('파일이 너무 커요');
        const m = await this.put(await fsp.readFile(f, 'utf8'), path.basename(f).replace(/\.cube$/i, '').normalize('NFC'));
        if (!added.some((a) => a.id === m.id)) added.push(m);
      } catch (e) { failed.push(`${path.basename(f)}: ${(e as Error).message}`); }
    }
    return { added, failed };
  }

  async remove(id: string) {
    if (LUT_ID.test(id)) await fsp.unlink(this.side(id)).catch(() => {});
  }

  /** the LUTs a project or template uses, to travel inside its file */
  async pack(json: string): Promise<PackedLut[]> {
    const names = new Map<string, string>();
    for (const m of json.matchAll(/"lut":\{"id":"(lut-[0-9a-f]+)","name":("(?:[^"\\]|\\.)*")/g)) names.set(m[1], JSON.parse(m[2]));
    const out: PackedLut[] = [];
    for (const [id, name] of names) {
      const text = await fsp.readFile(this.cube(id)).catch(() => null);
      if (text) out.push({ id, name, gz: zlib.gzipSync(text).toString('base64') });
    }
    return out;
  }

  /** puts the LUTs that came with a file on this computer; ones already here stay as they are */
  async unpack(list: unknown) {
    if (!Array.isArray(list)) return;
    for (const l of list as Partial<PackedLut>[]) {
      try {
        if (!l || typeof l.id !== 'string' || !LUT_ID.test(l.id) || typeof l.gz !== 'string') continue;
        if (await fsp.access(this.cube(l.id)).then(() => true, () => false)) continue;
        const text = zlib.gunzipSync(Buffer.from(l.gz, 'base64'), { maxOutputLength: MAX_FILE }).toString('utf8');
        parseCube(text);
        await fsp.writeFile(this.cube(l.id), text);
        await fsp.writeFile(this.side(l.id), JSON.stringify({ id: l.id, name: String(l.name ?? 'LUT') }));
      } catch (e) { console.error('lut in file:', e); }
    }
  }
}
