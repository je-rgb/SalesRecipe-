import clausesData from '@/data/clauses.json';
import type { Clause, EvidenceItem } from '@/types/sales';

const clausesMap = new Map<string, Clause>();
for (const clause of clausesData as Clause[]) {
  clausesMap.set(clause.clauseId, clause);
}

export interface RawEvidenceInput {
  clauseId: string;
  quote: string;
}

export interface VerifyQuotesResult {
  evidence: EvidenceItem[];
  status: string;
  checkedCount: number;
  removedCount: number;
  /** 제거된 근거 중, 이번에 모델에 넘기지 않은 조항이라 빠진 수 */
  notPassedCount: number;
  unverifiedChanged: boolean;
  /** 지운 근거(원인 확인용. 응답에 넣지 않고, 로그에는 removedForLog로 인용문을 뺀다) */
  removed: { clauseId: string; quote: string; why: 'not_passed' | 'unknown_clause' | 'not_in_text' }[];
}

/** 로그용: 지운 근거에서 인용문은 빼고 조항 번호·이유·글자 수만 남긴다(약관 원문·답변은 로그에 쓰지 않음) */
export const removedForLog = (removed: VerifyQuotesResult['removed']) =>
  removed.map(({ clauseId, why, quote }) => ({ clauseId, why, quoteLength: quote.length }));

const GAP_MAX = 12;
const SEG_MIN = 8;
const GAPS_MAX = 2;
const PREFIX_MAX = 12;
const REST_MIN = 15;
// 잘라 낼 앞머리에 이런 말이 있으면 뜻이 달라질 수 있어 살리지 않는다
const PREFIX_NEGATIVE = /않|아니|없|못|제외|다만|단,/;
// 건너뛴 원문에 이런 말이 있으면 뜻이 바뀔 수 있어 통과시키지 않는다(부정·한정·숫자)
const MEANINGFUL_GAP = /않|아니|없|못|불|제외|미만|이상|이하|초과|이내|한하|한함|다만|단,|만원|%|[0-9]/;

/**
 * 공백을 뺀 인용이 원문에 (끼어든 짧은 글자를 건너뛰며) 순서대로 다 들어 있으면 원문의 해당 구간을 돌려준다.
 * 바로 들어 있으면 그 구간, 아니면 null.
 */
export function locateQuote(quote: string, text: string): string | null {
  const q = quote.replace(/\s+/g, '');
  if (!q) return null;
  const pos: number[] = [];
  let t = '';
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) { t += text[i]; pos.push(i); }
  const span = (a: number, b: number) => text.slice(pos[a], pos[b - 1] + 1);
  const exact = t.indexOf(q);
  if (exact >= 0) return span(exact, exact + q.length);
  // 시작점 후보마다 앞에서부터 가장 길게 맞추고, 짧은 끼어듦을 건너뛴다
  const firstSeg = q.slice(0, SEG_MIN);
  for (let start = t.indexOf(firstSeg); start >= 0; start = t.indexOf(firstSeg, start + 1)) {
    let qi = 0, ti = start, ok = true, gaps = 0;
    while (qi < q.length) {
      let k = 0;
      while (qi + k < q.length && ti + k < t.length && q[qi + k] === t[ti + k]) k++;
      if (qi + k === q.length) { qi += k; ti += k; break; }
      if (k < SEG_MIN && qi > 0) { ok = false; break; }
      qi += k; ti += k;
      // 다음 조각(SEG_MIN자, 인용이 그보다 짧게 남으면 남은 전부)을 GAP_MAX자 안에서 찾는다
      const need = q.slice(qi, qi + Math.min(SEG_MIN, q.length - qi));
      if (need.length < Math.min(SEG_MIN, 4)) { ok = false; break; }
      const at = t.indexOf(need, ti + 1);
      if (at < 0 || at - ti > GAP_MAX || ++gaps > GAPS_MAX || MEANINGFUL_GAP.test(t.slice(ti, at))) { ok = false; break; }
      ti = at;
    }
    if (ok && qi === q.length) return span(start, ti);
  }
  // 후보 24: 앞머리만 다른 인용(항 번호를 잘못 적음, 표 머리말을 붙임)은 원문과 똑같은 나머지를 쓴다
  for (let cut = 1; cut <= PREFIX_MAX && q.length - cut >= REST_MIN; cut++) {
    if (PREFIX_NEGATIVE.test(q.slice(0, cut))) break;
    const at = t.indexOf(q.slice(cut));
    if (at >= 0) return span(at, at + q.length - cut);
  }
  return null;
}

const CLAUSE_ID_PATTERN = /\bP\d{2}-C\d+\b/g;

/**
 * 모델에 넘긴 조항 목록: 검색된 조항 + 코드 블록(날짜·암 분류·보장개시 표)에 적힌 조항
 */
export function collectPassedClauseIds(
  retrievedClauseIds: string[],
  codeBlocks: (string | null | undefined)[]
): Set<string> {
  const ids = new Set(retrievedClauseIds);
  for (const block of codeBlocks) {
    if (!block) continue;
    for (const id of block.match(CLAUSE_ID_PATTERN) ?? []) ids.add(id);
  }
  return ids;
}

/**
 * 인용 확인 (B3-6):
 * - clauses.json의 원래 조항 text와 비교 (모든 공백/줄바꿈 제거 후 포함 여부 검사)
 * - 불일치 시 해당 근거 제외
 * - passedClauseIds를 주면, 그 목록(이번에 모델에 넘긴 조항)에 없는 clauseId는 제외
 *   → 다른 상품 조항이나 모델이 보지 않은 조항이 근거로 나가지 않는다
 * - 남은 근거가 0개면 status가 success/partial일 때 unverified로 변경
 * - clauseId, productId, doc, clauseNo, title, page, quote 7개 필드를 모두 채움
 */
export function verifyQuotes(
  initialEvidence: RawEvidenceInput[] | undefined | null,
  currentStatus: string,
  passedClauseIds?: ReadonlySet<string>
): VerifyQuotesResult {
  const list = initialEvidence ?? [];
  const checkedCount = list.length;
  const verifiedList: EvidenceItem[] = [];
  let notPassedCount = 0;
  const removed: VerifyQuotesResult['removed'] = [];

  for (const item of list) {
    if (!item || !item.clauseId || !item.quote) {
      continue;
    }

    if (passedClauseIds && !passedClauseIds.has(item.clauseId)) {
      notPassedCount += 1;
      removed.push({ clauseId: item.clauseId, quote: item.quote, why: 'not_passed' });
      continue;
    }

    const clause = clausesMap.get(item.clauseId);
    if (!clause) {
      removed.push({ clauseId: item.clauseId, quote: item.quote, why: 'unknown_clause' });
      continue;
    }

    const located = locateQuote(item.quote, clause.text || '');

    if (located) {
      verifiedList.push({
        clauseId: clause.clauseId,
        productId: clause.productId,
        doc: clause.doc,
        clauseNo: clause.clauseNo,
        title: clause.title,
        page: clause.page,
        quote: located,
      });
    } else {
      removed.push({ clauseId: item.clauseId, quote: item.quote, why: 'not_in_text' });
    }
  }

  const removedCount = checkedCount - verifiedList.length;
  let finalStatus = currentStatus;
  let unverifiedChanged = false;

  if (verifiedList.length === 0 && (currentStatus === 'success' || currentStatus === 'partial')) {
    finalStatus = 'unverified';
    unverifiedChanged = true;
  }

  return {
    evidence: verifiedList,
    status: finalStatus,
    checkedCount,
    removedCount,
    notPassedCount,
    unverifiedChanged,
    removed,
  };
}
