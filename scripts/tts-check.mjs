// Checks the computer voices on this OS: lists them and speaks one short line (run with --experimental-strip-types).
import { listVoices, speak } from '../src/main/tts.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const gh = !!process.env.GITHUB_ACTIONS;
const say = (kind, msg) => console.log(gh ? `::${kind}::${msg}` : `[${kind}] ${msg}`);
const voices = await listVoices();
say(voices.length ? 'notice' : 'error', `${process.platform}: ${voices.length} voices, Korean: ${voices.filter((v) => v.lang.startsWith('ko')).map((v) => v.name).join(', ') || 'none'}; first: ${voices.slice(0, 5).map((v) => v.name + '/' + v.lang).join(', ')}`);
const out = path.join(os.tmpdir(), 'tts-check.wav');
const v = voices.find((x) => x.lang.startsWith('en')) ?? voices[0];
await speak("Hello, it's a test. 안녕하세요.", v?.id ?? '', 1.2, out);
const size = fs.existsSync(out) ? fs.statSync(out).size : 0;
say(size > 10000 ? 'notice' : 'error', `${process.platform}: spoke with ${v?.name}: ${size} bytes`);
