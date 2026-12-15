// 원문 표시 위치 계산. 화면 표시만 정하고 답변·인용은 바꾸지 않는다.
import { findQuoteRange } from '@/lib/quote-match';

/** 0 표시 없음, 1 함께 확인할 문장(파랑), 2 답변에 사용한 문장(노랑) */
export interface MarkPart { kind: 0 | 1 | 2; text: string }

// '(이하 ○○라 합니다) 이후에…'처럼 괄호 뒤로 문장이 이어지는 자리. 뒤에 새 항목이 시작하면 문장이 끝난 것으로 본다
const PAREN_BREAK = /니다\)\s+(?!\d{1,2}\.|[①-⑳[]|단,|보험금의 종류|지급 금액)/g;
const SENTENCE_START = /(?:다|요)\.\s+|[①-⑳]|니다\)\s+(?=\d{1,2}\.|\[|단,|보험금의 종류|지급 금액)/g;
// 항 번호나 이어 주는 말만 남으면 따로 표시할 내용이 없다
const NOTHING_LEFT = /^[^가-힣A-Za-z0-9]*(?:\d{1,2}[.)])?\s*(?:또한|그러나|다만|단|이 경우)?[^가-힣A-Za-z0-9]*$/;

/** 문장 중간에서 잘린 범위를 문장 전체로 넓힌다 */
function wholeSentence(text: string, start: number, end: number): [number, number] {
  const breaks = [...text.matchAll(PAREN_BREAK)].map((m) => m.index + m[0].length);
  const starts = [0, ...[...text.matchAll(SENTENCE_START)].map((m) => (/[①-⑳]/.test(m[0]) ? m.index : m.index + m[0].length)), text.length];
  let a = start, b = end;
  if (breaks.includes(start)) a = Math.max(...starts.filter((i) => i < start));
  if (breaks.some((i) => i >= end && !text.slice(end, i).trim())) b = Math.min(...starts.filter((i) => i > end));
  while (b > a && /\s/.test(text[b - 1])) b -= 1;
  return [a, b];
}

/**
 * 원문에 인용(노랑)과 함께 확인할 문장(파랑)을 표시한다. 이미 노란 부분은 파랑에서 빼고,
 * blueCount는 화면에 실제로 보이는 파란 곳의 수다. 위치를 못 찾은 문장은 missing으로 돌려준다.
 */
export function markClauseText(text: string, quote: string | string[], related: string[]) {
  const tags = new Uint8Array(text.length);
  const missing: string[] = [];
  for (const s of related) {
    const r = findQuoteRange(text, s);
    if (!r) { missing.push(s); continue; }
    tags.fill(1, ...wholeSentence(text, r.start, r.end));
  }
  for (const s of Array.isArray(quote) ? quote : [quote]) {
    const q = s ? findQuoteRange(text, s) : null;
    if (q) tags.fill(2, q.start, q.end);
  }
  const parts: MarkPart[] = [];
  for (let i = 0; i < text.length; ) {
    let j = i;
    while (j < text.length && tags[j] === tags[i]) j += 1;
    const t = text.slice(i, j);
    const kind = (tags[i] === 1 && NOTHING_LEFT.test(t) ? 0 : tags[i]) as MarkPart['kind'];
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += t;
    else parts.push({ kind, text: t });
    i = j;
  }
  return { parts, missing, blueCount: parts.filter((p) => p.kind === 1).length + missing.length };
}
