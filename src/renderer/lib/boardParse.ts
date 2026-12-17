import { BoardKind } from '../model/types';

// Turns text copied from anywhere (ChatGPT / Claude answers, Excel, Google Sheets, Numbers, notes)
// into the rows of an info board: markdown tables, tab-separated cells, comma-separated cells,
// bullet or numbered lists, "a → b → c" steps and "label: number" lists.

export interface ParsedBoard { kind: BoardKind; title: string; rows: string[][] }

/** removes markdown marks: **bold**, __bold__, `code`, [link](url), # headings */
export function cleanMd(s: string) {
  return s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/^#+\s*/, '')
    .trim();
}

const BULLET = /^\s*(?:[-*+•·▪▫◦●○■□✓✔☑➤▶►→]|\d{1,2}[.)]|[①-⑳]|\(\d{1,2}\)|[가-하][.)])\s+/;
const NUMBERED = /^\s*(?:\d{1,2}[.)]|[①-⑳]|\(\d{1,2}\))\s+/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
/** "label: 30%", "label - 1,200원", "label 45" */
const LABEL_NUM = /^(.+?)\s*(?:[:：=]|\s-\s|\s)\s*(-?[\d,]+(?:\.\d+)?\s*(?:%|퍼센트|원|만원|억|개|명|건|회|시간|분|초|kg|g|km|m|점|배|위)?)\s*$/;

function splitPipes(line: string) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => cleanMd(c));
}

function splitCsv(line: string) {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function isTitleLine(line: string) {
  const t = line.trim();
  if (/^#{1,6}\s/.test(t)) return true;
  if (/^(\*\*|__).+\1:?$/.test(t)) return true;
  if (BULLET.test(t) || t.includes('|') || t.includes('\t')) return false;
  return t.length <= 40 && /[:：]$/.test(t);
}

export function parseBoardText(text: string): ParsedBoard | null {
  const all = text.replace(/\r\n?/g, '\n').split('\n');
  let lines = all.map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim().length);
  if (!lines.length) return null;

  // title: a heading / bold line / "something:" at the top
  let title = '';
  while (lines.length > 1 && isTitleLine(lines[0])) {
    const t = cleanMd(lines[0]).replace(/[:：]$/, '').trim();
    if (!title) title = t;
    lines = lines.slice(1);
  }

  // markdown table
  const pipeLines = lines.filter((l) => l.trim().startsWith('|') || (l.split('|').length >= 3 && !BULLET.test(l)));
  if (pipeLines.length >= 2) {
    const start = lines.indexOf(pipeLines[0]);
    // a heading right before the table becomes the title when there is none yet
    if (!title && start > 0) title = cleanMd(lines[start - 1]).replace(/[:：]$/, '');
    const block: string[] = [];
    for (let i = start; i < lines.length; i++) {
      const l = lines[i];
      if (!(l.includes('|'))) break;
      if (TABLE_SEP.test(l)) continue;
      block.push(l);
    }
    const rows = block.map(splitPipes);
    const cols = Math.max(...rows.map((r) => r.length));
    return { kind: 'table', title, rows: rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? '')) };
  }

  // cells copied from a spreadsheet (tab-separated)
  const tabLines = lines.filter((l) => l.includes('\t'));
  if (tabLines.length >= 2 && tabLines.length >= lines.length - 1) {
    if (!title && !lines[0].includes('\t')) title = cleanMd(lines[0]);
    const rows = tabLines.map((l) => l.split('\t').map((c) => cleanMd(c)));
    const cols = Math.max(...rows.map((r) => r.length));
    return { kind: 'table', title, rows: rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? '')) };
  }

  // comma-separated values: every line has the same number of short cells
  if (lines.length >= 2 && !lines.some((l) => BULLET.test(l))) {
    const rows = lines.map(splitCsv);
    const n = rows[0].length;
    if (n >= 2 && rows.every((r) => r.length === n && r.every((c) => c.length <= 30))) {
      return { kind: 'table', title, rows: rows.map((r) => r.map(cleanMd)) };
    }
  }

  // one line of steps: "기획 → 촬영 → 편집 → 업로드"
  if (lines.length === 1 || (lines.length <= 2 && /→|->|⇒|>/.test(lines[lines.length - 1]))) {
    const parts = lines[lines.length - 1].split(/\s*(?:→|->|⇒|>)\s*/).map(cleanMd).filter(Boolean);
    if (parts.length >= 2) {
      if (!title && lines.length === 2) title = cleanMd(lines[0]);
      return { kind: 'steps', title, rows: parts.map((p) => [p]) };
    }
  }

  // list items (indented lines join the item above them)
  const items: { text: string; numbered: boolean }[] = [];
  for (const l of lines) {
    const indented = /^\s{2,}|^\t/.test(l);
    const body = cleanMd(l.replace(BULLET, ''));
    if (indented && items.length) items[items.length - 1].text += '\n· ' + body;
    else items.push({ text: body, numbered: NUMBERED.test(l) });
  }
  // a lone first line before a list is its title
  if (!title && items.length >= 3 && !BULLET.test(lines[0]) && lines.slice(1).every((l) => BULLET.test(l) || /^\s{2,}|^\t/.test(l))) {
    title = items.shift()!.text.replace(/[:：]$/, '');
  }

  // "label: number" on every line: a bar chart
  const nums = items.map((it) => it.text.match(LABEL_NUM));
  if (items.length >= 2 && nums.every((m) => m && /\d/.test(m[2]) && m[1].trim().length > 0 && m[1].trim().length <= 24)) {
    return { kind: 'bars', title, rows: nums.map((m) => [m![1].trim().replace(/[:：\-]$/, '').trim(), m![2].replace(/\s+/g, '')]) };
  }

  const steps = items.length >= 2 && items.every((it) => /^(?:\d+\s*단계|step\s*\d+)/i.test(it.text));
  return {
    kind: steps ? 'steps' : 'list',
    title,
    rows: items.map((it) => [steps ? it.text.replace(/^(?:\d+\s*단계|step\s*\d+)\s*[:：.)\-]?\s*/i, '') : it.text]),
  };
}
