/**
 * 판단용 필드 (GL-1.2 2-3)
 * 출력 스키마 맨 앞에 target → checks → verdict를 두어 모델이 결론을 먼저 정한 뒤 info를 쓰게 한다.
 * 세 필드는 화면 응답(U6)에 넣지 않고 실행 기록(로그)에만 남긴다.
 */

export const VERDICTS = [
  '지급',
  '감액 지급',
  '지급 안 함',
  '무효·보험료 반환',
  '유지',
  '소멸',
  '조건에 따라 다름',
  '판단 질문 아님',
] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface Judgement {
  target: string | null;
  checks: { point: string; clauseId: string | null; rule: string; result: '예' | '아니오' | '조항에 없음' }[];
  verdict: Verdict;
}

const NEGATIVE = /않|없|무효|제외|안 됩|안 나|아닙/;
const NOT_PAID = /지급되지 않|지급하지 않|나오지 않|받을 수 없/;

/**
 * verdict와 info 첫 문장이 같은 방향인지 대조한다. 어긋나면 사유, 맞거나 대조할 것이 없으면 null.
 * 지금은 기록만 하고 상태는 바꾸지 않는다.
 */
export function checkConclusion(verdict: Verdict | undefined, info: string | null, status: string): string | null {
  if (!verdict || !info) return null;
  if (!['success', 'partial', 'unverified'].includes(status)) return null;
  const first = info.split(/(?<=[.다요])\s/)[0] ?? info;
  if ((verdict === '지급 안 함' || verdict === '무효·보험료 반환') && !NEGATIVE.test(first)) {
    return `verdict=${verdict}인데 info 첫 문장에 부정 표현이 없음`;
  }
  if ((verdict === '지급' || verdict === '감액 지급') && NOT_PAID.test(first)) {
    return `verdict=${verdict}인데 info 첫 문장이 미지급`;
  }
  return null;
}
