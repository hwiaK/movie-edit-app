// "Sign in with ChatGPT": the user signs in on OpenAI's own page in their browser and allows this app to use their
// ChatGPT plan. OpenAI offers this to open-source apps that run on the user's computer (preview):
// https://developers.openai.com/siwc/token-sharing-open-source
// The app never sees the password. The tokens stay encrypted on this computer.
import { shell } from 'electron';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readSecret, writeSecret } from './secrets';

// tests only: a fake server stands in for OpenAI, and the sign-in page is "opened" by fetching it
const TEST = process.env.MOA_AI_TEST_BASE;
const AUTH = TEST ?? 'https://auth.openai.com';
const API = (TEST ?? 'https://api.openai.com') + '/v1';
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const APP_NAME = 'Movie Edit App';

interface Account {
  /** this computer, for OpenAI: a random id, kept across sign-ins */
  host: string;
  /** given to this app by OpenAI at the first sign-in, kept across sign-ins */
  clientId?: string;
  sub?: string;
  email?: string;
  idToken?: string;
  access?: string;
  refresh?: string;
  expires?: number;
  scopes?: string[];
}

function load(): Account {
  try {
    const a = JSON.parse(readSecret('chatgpt') ?? '') as Account;
    if (a.host) return a;
  } catch { /* first time */ }
  return { host: 'urn:uuid:' + crypto.randomUUID() };
}
const save = (a: Account) => writeSecret('chatgpt', JSON.stringify(a));

export function chatgptStatus() {
  const a = load();
  return { on: !!a.refresh, email: a.email ?? '', plan: !!a.scopes?.includes(PLAN_SCOPE) };
}

const b64 = (b: Buffer) => b.toString('base64url');
const form = (o: Record<string, string>) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(o).toString(),
  signal: AbortSignal.timeout(30_000),
});
class AiError extends Error {}

interface Tokens { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string }
async function tokenRequest(o: Record<string, string>): Promise<Tokens> {
  const r = await fetch(AUTH + '/api/accounts/oauth/token', form({ ...o, resource: RESOURCE }));
  const j = await r.json().catch(() => ({})) as Tokens & { error?: string | { code?: string } };
  if (!r.ok || !j.access_token) {
    const code = typeof j.error === 'string' ? j.error : j.error?.code;
    throw new AiError(code || `http${r.status}`);
  }
  return j;
}

async function discovery(): Promise<{ jwks_uri: string; revocation_endpoint?: string }> {
  const r = await fetch(AUTH + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new AiError('network');
  return r.json() as Promise<{ jwks_uri: string; revocation_endpoint?: string }>;
}

/** checks that the ID token was really made by OpenAI, for this app and this sign-in */
async function verifyIdToken(token: string, clientId: string, nonce: string): Promise<{ sub: string; email?: string }> {
  const [h, p, s] = token.split('.');
  const head = JSON.parse(Buffer.from(h, 'base64url').toString()) as { alg: string; kid?: string };
  const body = JSON.parse(Buffer.from(p, 'base64url').toString()) as { iss: string; aud: string | string[]; exp: number; nonce?: string; sub: string; email?: string };
  const { jwks_uri } = await discovery();
  const { keys } = await (await fetch(jwks_uri, { signal: AbortSignal.timeout(15_000) })).json() as { keys: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk || !['RS256', 'ES256'].includes(head.alg)) throw new AiError('verify');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const good = crypto.verify('sha256', Buffer.from(`${h}.${p}`), head.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(s, 'base64url'));
  const aud = Array.isArray(body.aud) ? body.aud : [body.aud];
  if (!good || body.iss !== 'https://auth.openai.com' || !aud.includes(clientId) || body.exp * 1000 < Date.now() - 60_000 || body.nonce !== nonce || !body.sub) throw new AiError('verify');
  return body;
}

const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title>
<body style="font-family:system-ui,sans-serif;background:#121118;color:#ecebf3;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h2>${title}</h2><p>${text}</p></div>`;

let stop: ((code: string) => void) | null = null;
export function cancelSignIn() { stop?.('cancelled'); }

/** opens OpenAI's sign-in page in the browser and waits for the answer (5 minutes at most) */
export async function signIn(): Promise<{ ok?: boolean; error?: string }> {
  cancelSignIn();
  const acc = load();
  save(acc);
  const state = b64(crypto.randomBytes(24)), nonce = b64(crypto.randomBytes(24)), verifier = b64(crypto.randomBytes(48));
  const server = http.createServer();
  try {
    await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth/callback`;
    const answer = new Promise<URLSearchParams>((ok, no) => {
      const timer = setTimeout(() => no(new AiError('timeout')), 5 * 60_000);
      stop = (code) => no(new AiError(code));
      server.on('request', (req, res) => {
        const u = new URL(req.url ?? '/', redirect);
        // anything that doesn't carry this sign-in's own secret state is not the answer
        if (u.pathname !== '/auth/callback' || u.searchParams.get('state') !== state) { res.writeHead(404).end(); return; }
        const denied = u.searchParams.has('error');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
        res.end(denied ? page('연결하지 않았어요', '이 창을 닫고 앱으로 돌아가세요.') : page('ChatGPT에서 확인했어요', '이 창을 닫고 앱으로 돌아가면 이어져요.'));
        clearTimeout(timer);
        ok(u.searchParams);
      });
    });
    answer.catch(() => {}); // cancelled before anyone waits for it
    const q = new URLSearchParams({
      client_id: acc.clientId ?? 'dynamic_agent_client',
      ...(acc.clientId ? {} : { agent_name_hint: APP_NAME }),
      ext_agent_host_id: acc.host,
      ...(acc.idToken ? { id_token_hint: acc.idToken } : {}),
      ...(acc.email ? { login_hint: acc.email } : {}),
      response_type: 'code', redirect_uri: redirect, scope: SCOPE, resource: RESOURCE, state, nonce,
      code_challenge_method: 'S256', code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()),
    });
    const url = `${AUTH}/api/accounts/authorize?${q}`;
    if (TEST) fetch(url).catch(() => {});
    else await shell.openExternal(url);
    const a = await answer;
    if (a.has('error')) return { error: a.get('error') === 'access_denied' ? 'denied' : a.get('error')! };
    const code = a.get('code'), given = a.get('client_id');
    const clientId = given ?? acc.clientId;
    if (!code || !clientId || (acc.clientId && given && given !== acc.clientId)) return { error: 'verify' };
    const t = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect });
    if (!t.id_token) return { error: 'verify' };
    const who = await verifyIdToken(t.id_token, clientId, nonce);
    if (acc.clientId && acc.sub && acc.sub !== who.sub) {
      // another ChatGPT account: an app id belongs to one account, so the next try registers afresh
      save({ host: acc.host });
      return { error: 'other' };
    }
    store({ ...acc, clientId, sub: who.sub, email: who.email, idToken: t.id_token }, t);
    return chatgptStatus().plan ? { ok: true } : { error: 'noplan' };
  } catch (e) {
    return { error: e instanceof AiError ? e.message : 'network' };
  } finally {
    stop = null;
    server.close();
  }
}

function store(a: Account, t: Tokens): Account {
  const next = {
    ...a, access: t.access_token, refresh: t.refresh_token ?? a.refresh, expires: Date.now() + (t.expires_in ?? 3600) * 1000,
    scopes: t.scope ? t.scope.split(' ') : a.scopes ?? [],
  };
  save(next);
  return next;
}

/** signs out here and at OpenAI. The computer's id and the app's id stay, for signing in again */
export async function signOut(): Promise<{ revoked: boolean }> {
  const a = load();
  let revoked = false;
  if (a.refresh && a.clientId) {
    try {
      const { revocation_endpoint } = await discovery();
      if (revocation_endpoint) revoked = (await fetch(revocation_endpoint, form({ token: a.refresh, token_type_hint: 'refresh_token', client_id: a.clientId }))).ok;
    } catch { /* told to the user */ }
  }
  save({ host: a.host, clientId: a.clientId, sub: a.sub });
  return { revoked };
}

const DEAD = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];
let refreshing: Promise<string> | null = null;
/** a token that is good for at least five more minutes (a refresh token works once, so only one refresh at a time) */
async function accessToken(): Promise<string> {
  const a = load();
  if (!a.refresh || !a.clientId) throw new AiError('nokey');
  if (!a.scopes?.includes(PLAN_SCOPE)) throw new AiError('noplan');
  if (a.access && (a.expires ?? 0) > Date.now() + 5 * 60_000) return a.access;
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', client_id: a.clientId, refresh_token: a.refresh })
    .then((t) => store(a, t).access!)
    .catch((e) => {
      if (e instanceof AiError && DEAD.includes(e.message)) { save({ ...a, access: undefined, refresh: undefined }); throw new AiError('auth'); }
      throw e;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

function errorOf(status: number, code?: string) {
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) return 'limit';
  if (code === 'subscription_sharing_user_not_eligible') return 'noplan';
  if (status === 401) return 'auth';
  if (status === 503 || code === 'subscription_sharing_usage_unavailable' || code === 'subscription_sharing_user_unavailable') return 'rate';
  return `api:${status} ${code ?? ''}`.trim();
}
async function failure(r: Response) {
  const j = await r.json().catch(() => null) as { error?: { code?: string }; detail?: string } | null;
  return new AiError(errorOf(r.status, j?.error?.code ?? j?.detail?.slice(0, 120)));
}

export async function chatgptModels(): Promise<{ id: string; name: string }[]> {
  const r = await fetch(API + '/models', { headers: { authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw await failure(r);
  const j = await r.json() as { models?: { slug: string; display_name?: string; visibility?: string }[] };
  return (j.models ?? []).filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, name: m.display_name ?? m.slug }));
}

export async function askChatgpt(prompt: string, model?: string): Promise<string> {
  const models = await chatgptModels();
  const use = models.find((m) => m.id === model) ?? models[0];
  if (!use) throw new AiError('noplan');
  const r = await fetch(API + '/responses', {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: use.id, input: [{ role: 'user', content: prompt }], store: false, stream: true }),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!r.ok || !r.body) throw await failure(r);
  let text = '', done = false, buf = '';
  const dec = new TextDecoder();
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
      const ev = JSON.parse(line.slice(5)) as { type: string; delta?: string; code?: string; response?: { error?: { code?: string } } };
      if (ev.type === 'response.output_text.delta') text += ev.delta ?? '';
      else if (ev.type === 'response.completed') done = true;
      else if (ev.type === 'response.failed' || ev.type === 'error') throw new AiError(errorOf(200, ev.response?.error?.code ?? ev.code));
      else if (ev.type === 'response.incomplete') throw new AiError('parse');
    }
  }
  // only a finished answer counts
  if (!done) throw new AiError('network');
  return text;
}
