// Small secrets (API keys, sign-in tokens), kept encrypted on this computer with Electron safeStorage.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const fileOf = (name: string) => path.join(app.getPath('userData'), name + '.bin');

export function readSecret(name: string): string | null {
  try {
    const b = fs.readFileSync(fileOf(name));
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8');
  } catch {
    return null;
  }
}

export function writeSecret(name: string, value: string | null) {
  const f = fileOf(name);
  if (!value) return fs.rmSync(f, { force: true });
  // written next to it first, so that a crash never leaves half a file
  fs.writeFileSync(f + '.new', safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value) : Buffer.from(value, 'utf8'), { mode: 0o600 });
  fs.renameSync(f + '.new', f);
}

export function secretStatus(name: string) {
  const k = readSecret(name);
  return { hasKey: !!k, hint: k ? `…${k.slice(-4)}` : '' };
}
