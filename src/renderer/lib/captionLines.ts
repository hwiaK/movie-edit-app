// Where a caption line ends: at places a reader would pause too (after a clause, a particle, a real pause in the
// voice), never in the middle of a phrase, and without a lonely word left over for the next line.

export interface Token { text: string; s: number; e: number; /** the AI said a line may end after this word */ brk?: boolean }
export interface Line { s: number; e: number; text: string }

const STOP = /[.?!…]["'”’)]?$/;
/** the end of a clause ("…하고", "…하면", "…합니다") */
const CLAUSE = /(고|면|서|데|지만|니까|며|려고|도록|거나|다가|라서|다|요|죠|까|네|자)$/;
const PARTICLE = /(이|가|을|를|에|로|와|과|랑|도|만|부터|까지|에게|한테|처럼|보다|마다)$/;
/** the end of a sentence, also when the recogniser wrote no full stop */
export const FINAL = /(니다|니까|세요|거든요|어요|아요|해요|예요|에요|네요|까요|시죠)$/;
/** belongs to the noun after it ("하는 것", "기타의 목") */
const LEANS = /(하는|되는|있는|없는|않는|싶은|같은|의|한|된|할|될|있을|번째)$/;
const LEAN_WORD = /^(그|이|저|한|두|세|네|첫|안|못|잘|더|가장|제일|아주|정말|너무|매우|약|총|각|매)$/;
/** can't begin a line: it finishes the word before it ("할 수 있어요", "눌러 주세요") */
const TAIL = /^((것|거|게|건|걸|수|때|줄|적|뿐|데|번째|번|개|초|분|점)(이|가|은|는|을|를|도|에|만|로|까지|부터|입니다|이에요|예요|에요|죠|다)?|겁니다|(있|없|않|싶|같)\p{L}*|주세요|주시\p{L}*|줍니다|보세요|봅시다|볼게요|보겠\p{L}*|보시\p{L}*|드리\p{L}*|드릴\p{L}*|합니다|해요|하겠\p{L}*|됩니다|돼요|위해서?|위한|대해서?|대한|통해서?|때문\p{L}*)$/u;
const bare = (t: string) => t.replace(/[^\p{L}\p{N}]+$/u, '');

/** how bad it is to end a line between two words: about 0 = natural, 1 or more = ugly */
export function breakCost(a: Token, b: Token, guided: boolean) {
  const t = bare(a.text), gap = b.s - a.e;
  let c: number;
  if (STOP.test(a.text)) c = -0.6;
  else if (!guided && FINAL.test(t)) c = -0.4;
  else if (guided) c = a.brk ? -0.1 : 1.2;
  else if (/[,;:]$/.test(a.text)) c = 0;
  else if (LEAN_WORD.test(t) || LEANS.test(t)) c = 1.1;
  else if (CLAUSE.test(t) && t.length > 1) c = 0.1;
  else if (/[은는]$/.test(t) && t.length > 1) c = 0.65; // "저는", but also "배우는 …"
  else if (PARTICLE.test(t) && t.length > 1) c = 0.4;
  else c = 0.9;
  if (!STOP.test(a.text) && TAIL.test(bare(b.text))) c += 0.9;
  return c - (gap >= 0.3 ? 0.4 : gap >= 0.15 ? 0.2 : 0);
}

/** words with times → caption lines of at most `max` letters */
export function captionLines(tokens: Token[], max: number): Line[] {
  const n = tokens.length, guided = tokens.some((t) => t.brk);
  if (!n) return [];
  // best[i]: the cheapest way to lay out the first i words
  const best = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let len = -1, held = 0;
    for (let i = j - 1; i >= 0; i--) {
      len += tokens[i].text.length + 1;
      if (len > max && i < j - 1) break;
      // words after a real pause would be on the screen before they are said
      if (i < j - 1) { const gap = tokens[i + 1].s - tokens[i].e; if (gap > 1) held += gap; }
      const empty = Math.max(0, max - len) / max;
      const cost = 0.3 + held + empty * empty * 0.8 + (n > 1 && len < 8 ? (8 - len) * 0.2 : 0) + (j < n ? breakCost(tokens[j - 1], tokens[j], guided) : 0);
      if (best[i] + cost < best[j]) { best[j] = best[i] + cost; from[j] = i; }
    }
  }
  const out: Line[] = [];
  for (let j = n; j > 0; j = from[j]) { const w = tokens.slice(from[j], j); out.unshift({ s: w[0].s, e: w[w.length - 1].e, text: w.map((x) => x.text).join(' ') }); }
  return out;
}

/** shares the time of a phrase among its words by their length, counting only the moments with sound (20 ms pieces) */
export function spreadWords(text: string, start: number, end: number, loud: (i: number) => boolean): Token[] {
  const words = text.trim().split(/\s+/).filter(Boolean), on: number[] = [];
  for (let i = Math.floor(start / 0.02); i < Math.ceil(end / 0.02); i++) if (loud(i)) on.push(i * 0.02);
  const total = words.reduce((s, w) => s + w.length, 0) || 1;
  const at = (f: number, last: boolean) => (on.length < 5 ? start + (end - start) * f : last ? on[Math.max(0, Math.ceil(f * on.length) - 1)] + 0.02 : on[Math.min(on.length - 1, Math.floor(f * on.length + 1e-6))]);
  let c = 0;
  return words.map((w) => { const s = at(c / total, false); c += w.length; return { text: w, s, e: Math.max(s, at(c / total, true)) }; });
}
