import { BoardData, BoardKind } from '../model/types';
import { defaultText } from '../model/defaults';

/** starter content for each kind of info board */
const SAMPLES: Record<BoardKind, { title: string; rows: string[][] }> = {
  table: { title: '한눈에 비교', rows: [['항목', 'A', 'B'], ['가격', '29,000원', '35,000원'], ['무게', '1.2kg', '0.9kg'], ['배터리', '10시간', '14시간']] },
  list: { title: '오늘의 핵심 3가지', rows: [['첫 번째 요점을 적어 주세요'], ['두 번째 요점'], ['세 번째 요점']] },
  steps: { title: '이렇게 해요', rows: [['준비하기'], ['만들기'], ['확인하기'], ['완성']] },
  bars: { title: '월별 조회수', rows: [['1월', '120'], ['2월', '180'], ['3월', '260'], ['4월', '310']] },
  pie: { title: '하루 시간 사용', rows: [['촬영', '40'], ['편집', '35'], ['업로드', '10'], ['기타', '15']] },
};

export function defaultBoard(kind: BoardKind, over: Partial<BoardData> = {}): BoardData {
  const s = SAMPLES[kind];
  return {
    kind,
    title: s.title,
    rows: structuredClone(s.rows),
    theme: 'light',
    accent: '#3D7BF7',
    font: defaultText().font,
    size: 44,
    reveal: true,
    step: 0.5,
    ...over,
  };
}

const twoCol = (k: BoardKind) => k === 'bars' || k === 'pie';
const oneCol = (k: BoardKind) => k === 'list' || k === 'steps';

/** keeps the content when the board changes kind (a table's header row is dropped / added as needed) */
export function convertRows(from: BoardKind, to: BoardKind, rows: string[][]): string[][] {
  if (from === to) return rows;
  if (from === 'table') {
    const body = rows.slice(1);
    if (oneCol(to)) return body.map((r) => [r.filter((c) => c.trim()).join(' · ')]);
    return body.map((r) => [r[0] ?? '', r[1] ?? '']);
  }
  if (to === 'table') return twoCol(from) ? [['항목', '값'], ...rows.map((r) => [r[0] ?? '', r[1] ?? ''])] : [['내용'], ...rows.map((r) => [r[0] ?? ''])];
  if (oneCol(to)) return rows.map((r) => [twoCol(from) && r[1] ? `${r[0]} ${r[1]}` : r[0] ?? '']);
  // to a chart: try to find "label number" in each line
  return rows.map((r) => {
    if (r.length >= 2) return [r[0], r[1]];
    const m = (r[0] ?? '').match(/^(.*?)[\s:：]*(-?[\d,.]+\s*%?)\s*$/);
    return m ? [m[1].trim(), m[2]] : [r[0] ?? '', '0'];
  });
}

/** a short request the user can copy and give to an AI chat, so its answer pastes straight in */
export const AI_PROMPT_TIP = '아래 내용을 영상에 넣을 표로 정리해 줘. 마크다운 표 하나로만 답해 줘.\n\n(정리할 내용)';
