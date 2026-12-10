// Optional "Claude로 고르기" for shorts: the user's own Claude API key (kept encrypted on this computer with
// Electron safeStorage) is used to read the captions and pick the best parts + titles. Nothing is sent
// unless the user presses the button.
import Anthropic from '@anthropic-ai/sdk';
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const keyFile = () => path.join(app.getPath('userData'), 'claude-key.bin');

function readKey(): string | null {
  try {
    const b = fs.readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8');
  } catch {
    return null;
  }
}

export function keyStatus() {
  const k = readKey();
  return { hasKey: !!k, hint: k ? `…${k.slice(-4)}` : '' };
}

export function setKey(key: string | null) {
  if (!key) {
    fs.rmSync(keyFile(), { force: true });
    return keyStatus();
  }
  const k = key.trim();
  fs.writeFileSync(keyFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(k) : Buffer.from(k, 'utf8'), { mode: 0o600 });
  return keyStatus();
}

export interface ShortsAsk {
  name: string;
  captions: { s: number; e: number; text: string }[];
  min: number;
  max: number;
  count: number;
}
export interface ClaudePick { start: number; end: number; title: string; reason: string }

const SCHEMA = {
  type: 'object',
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'start time in seconds (a caption start)' },
          end: { type: 'number', description: 'end time in seconds (a caption end)' },
          title: { type: 'string', description: 'short Korean title for the short, max 28 characters' },
          reason: { type: 'string', description: 'one short Korean sentence: why this part works as a short' },
        },
        required: ['start', 'end', 'title', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['picks'],
  additionalProperties: false,
};

const SYSTEM = `You help a video creator cut YouTube Shorts / Reels out of a long talking video.
You get the video's captions with times. Pick the parts that would work best as stand-alone vertical shorts:
a clear hook in the first seconds, one complete idea, and an ending that lands (not cut mid-sentence).
Each part must start at a caption's start time and end at a caption's end time. Parts must not overlap.
Write each title in the same language as the captions, short and catchy, without emoji or hashtags.`;

export async function pickShorts(ask: ShortsAsk): Promise<{ picks?: ClaudePick[]; error?: string }> {
  const apiKey = readKey();
  if (!apiKey) return { error: 'nokey' };
  const client = new Anthropic({ apiKey, authToken: null, timeout: 180_000 });
  const lines = ask.captions.map((c) => `[${c.s.toFixed(1)}-${c.e.toFixed(1)}] ${c.text}`).join('\n');
  try {
    const res = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: `Video: "${ask.name}"\nPick up to ${ask.count} parts, each between ${ask.min} and ${ask.max} seconds long, best first.\n\nCaptions:\n${lines}`,
      }],
    });
    if (res.stop_reason === 'refusal') return { error: 'refusal' };
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const data = JSON.parse(text) as { picks: ClaudePick[] };
    return { picks: Array.isArray(data.picks) ? data.picks : [] };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: 'auth' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'rate' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'network' };
    if (e instanceof Anthropic.APIError) return { error: `api:${e.status ?? ''} ${e.message}`.slice(0, 200) };
    if (e instanceof SyntaxError) return { error: 'parse' };
    return { error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}
