// Text to speech with the voices built into the computer (free, works offline).
// macOS: `say`; Windows: System.Speech through PowerShell; Linux: espeak-ng when installed.
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export interface Voice { id: string; name: string; lang: string }

function exec(cmd: string, args: string[], input?: string): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('close', (code) => resolve({ code: code ?? 1, out, err }));
    p.on('error', (e) => resolve({ code: 1, out, err: String(e) }));
    if (input !== undefined) { p.stdin.write(input); p.stdin.end(); }
  });
}

// PowerShell gets its script through -EncodedCommand (UTF-16LE base64): no quoting problems with any text
const ps = (script: string) => exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]);

export async function listVoices(): Promise<Voice[]> {
  if (process.platform === 'darwin') {
    const r = await exec('say', ['-v', '?']);
    const voices: Voice[] = [];
    for (const line of r.out.split('\n')) {
      const m = /^(.+?)\s+([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
      if (m) voices.push({ id: m[1].trim(), name: m[1].trim(), lang: m[2].replace('-', '_') });
    }
    return voices;
  }
  if (process.platform === 'win32') {
    const r = await ps(`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Culture.Name }`);
    return r.out.split(/\r?\n/).filter((l) => l.includes('|')).map((l) => {
      const [name, lang] = l.trim().split('|');
      return { id: name, name: name.replace(/^Microsoft /, '').replace(/ Desktop$/, ''), lang: lang.replace('-', '_') };
    });
  }
  const r = await exec('espeak-ng', ['--voices']);
  return r.out.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 4).map((p) => ({ id: p[1], name: p[3], lang: p[1].replace('-', '_') }));
}

/** speaks `text` into a WAV file; rate 1 = normal speed */
export async function speak(text: string, voice: string, rate: number, outWav: string): Promise<void> {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'moa-tts-'));
  const txt = path.join(tmp, 'text.txt');
  await fsp.writeFile(txt, text, 'utf8');
  try {
    let r: { code: number; err: string };
    if (process.platform === 'darwin') {
      const args = ['-f', txt, '-o', outWav, '--file-format=WAVE', '--data-format=LEI16@24000', '-r', String(Math.round(185 * rate))];
      if (voice) args.unshift('-v', voice);
      r = await exec('say', args);
    } else if (process.platform === 'win32') {
      const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
      r = await ps(`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
${voice ? `$s.SelectVoice(${q(voice)})` : ''}
$s.Rate = ${Math.max(-10, Math.min(10, Math.round((rate - 1) * 8)))}
$s.SetOutputToWaveFile(${q(outWav)})
$s.Speak([IO.File]::ReadAllText(${q(txt)}, [Text.Encoding]::UTF8))
$s.Dispose()`);
    } else {
      r = await exec('espeak-ng', [...(voice ? ['-v', voice] : []), '-s', String(Math.round(160 * rate)), '-f', txt, '-w', outWav]);
    }
    if (r.code !== 0) throw new Error('목소리를 만들지 못했어요: ' + r.err.slice(-300));
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
