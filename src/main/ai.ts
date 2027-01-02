// The AI that reads the transcript for the automatic edit. The user picks which one: ChatGPT with their own plan
// (sign-in), Claude or Gemini with their own API key, or Ollama running on this computer. (Copy and paste into any
// chat works too and needs nothing from here.) Only text is sent, never video or sound, and only when asked.
import { shell } from 'electron';
import { askClaude, keyStatus } from './claude';
import { askChatgpt, chatgptModels, chatgptStatus } from './chatgpt';
import { readSecret, secretStatus, writeSecret } from './secrets';

const TEST = process.env.MOA_AI_TEST_BASE;
const GEMINI = (TEST ?? 'https://generativelanguage.googleapis.com') + '/v1beta';
const OLLAMA = TEST ?? 'http://127.0.0.1:11434';

export const aiStatus = () => ({ chatgpt: chatgptStatus(), claude: keyStatus(), gemini: secretStatus('gemini-key') });
export function aiSetGeminiKey(key: string | null) {
  writeSecret('gemini-key', key?.trim() || null);
  return secretStatus('gemini-key');
}

const PAGES: Record<string, string> = {
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/new',
  gemini: 'https://gemini.google.com/app',
  claudeKey: 'https://console.anthropic.com/settings/keys',
  geminiKey: 'https://aistudio.google.com/apikey',
  ollama: 'https://ollama.com/download',
  chatgptUsage: 'https://chatgpt.com/#settings/Usage',
};
export const aiOpen = (page: string) => { if (PAGES[page]) return shell.openExternal(PAGES[page]); };

async function ollamaModels() {
  const r = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (!r?.ok) throw new Error('noollama');
  const j = await r.json() as { models?: { name: string }[] };
  return (j.models ?? []).map((m) => ({ id: m.name, name: m.name }));
}

async function askOllama(prompt: string, model?: string) {
  const models = await ollamaModels();
  const use = models.find((m) => m.id === model) ?? models[0];
  if (!use) throw new Error('nomodel');
  // room for the whole transcript and the answer: Ollama's own default would quietly cut the text off
  const num_ctx = Math.min(131072, Math.max(8192, Math.ceil(prompt.length * 1.5) + 4096));
  const r = await fetch(OLLAMA + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: use.id, messages: [{ role: 'user', content: prompt }], stream: true, format: 'json', options: { num_ctx, temperature: 0 } }),
  });
  if (!r.ok || !r.body) throw new Error(`api:${r.status}`);
  let text = '', buf = '';
  const dec = new TextDecoder();
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop()!;
    for (const l of lines) if (l.trim()) text += (JSON.parse(l) as { message?: { content?: string } }).message?.content ?? '';
  }
  return text;
}

async function askGemini(prompt: string) {
  const key = readSecret('gemini-key');
  if (!key) throw new Error('nokey');
  const headers = { 'x-goog-api-key': key, 'content-type': 'application/json' };
  const fail = async (r: Response) => {
    const msg = ((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? '';
    return new Error(r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 || /API key/i.test(msg) ? 'auth' : r.status === 503 ? 'rate' : `api:${r.status} ${msg}`.slice(0, 200));
  };
  // Google renames its models every few months: take the newest plain "flash" ones this key can use
  const list = await fetch(GEMINI + '/models?pageSize=1000', { headers, signal: AbortSignal.timeout(30_000) });
  if (!list.ok) throw await fail(list);
  const names = ((await list.json()) as { models?: { name: string }[] }).models?.map((m) => m.name.replace('models/', '')) ?? [];
  const flash = names.map((n) => ({ n, v: /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(n)?.[1] })).filter((x) => x.v).sort((a, b) => +b.v! - +a.v!).slice(0, 3);
  let err = new Error('nomodel');
  for (let round = 0; round < 2; round++) {
    let wait = Infinity;
    for (const { n } of flash) {
      const r = await fetch(`${GEMINI}/models/${n}:generateContent`, {
        method: 'POST', headers, signal: AbortSignal.timeout(280_000),
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
      });
      if (r.ok) {
        const j = await r.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
        const c = j.candidates?.[0];
        const text = c?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
        if (!text) throw new Error('refusal');
        if (c?.finishReason === 'MAX_TOKENS') throw new Error('parse');
        return text;
      }
      const body = await r.clone().text().catch(() => '');
      err = await fail(r);
      // no free use, gone, or too busy just now: try the model before it
      if (r.status !== 429 && r.status !== 404 && r.status !== 503) throw err;
      const secs = /"retryDelay":\s*"([\d.]+)s"/.exec(body)?.[1];
      if (secs) wait = Math.min(wait, +secs);
    }
    // only so many questions a minute are free: a long video asks several in a row
    if (wait > 65) break;
    await new Promise((res) => setTimeout(res, (wait + 1) * 1000));
  }
  throw err;
}

const codeOf = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  return /fetch failed|ECONN|ENOTFOUND|aborted|timeout/i.test(m) && m !== 'timeout' ? 'network' : m.slice(0, 200);
};

export async function aiModels(provider: string): Promise<{ models?: { id: string; name: string }[]; error?: string }> {
  try {
    return { models: provider === 'chatgpt' ? await chatgptModels() : provider === 'ollama' ? await ollamaModels() : [] };
  } catch (e) {
    return { error: codeOf(e) };
  }
}

export async function aiAsk(provider: string, prompt: string, model?: string): Promise<{ text?: string; error?: string }> {
  try {
    if (provider === 'claude') return await askClaude(prompt);
    if (provider === 'chatgpt') return { text: await askChatgpt(prompt, model) };
    if (provider === 'gemini') return { text: await askGemini(prompt) };
    if (provider === 'ollama') return { text: await askOllama(prompt, model) };
    return { error: 'nokey' };
  } catch (e) {
    return { error: codeOf(e) };
  }
}
