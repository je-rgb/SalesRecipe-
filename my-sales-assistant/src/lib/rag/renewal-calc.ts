// 갱신 나이 계산(후보 18)
// 갱신형 질문에 가입 나이·보험기간(연만기)·갱신종료나이가 모두 있을 때만 코드로 계산해 프롬프트에 넣는다.
// 계산 방식은 P03 제25조 예시와 같다: 26세·20년만기·100세까지 → 46·66·86세에 갱신, 86세에는 남은 14년.

export interface RenewalPlan {
  startAge: number;
  term: number;
  endAge: number;
  renewalAges: number[];
  lastTerm: number;
}

export function parseRenewal(question: string): RenewalPlan | null {
  if (!/갱신/.test(question)) return null;
  const term = question.match(/(\d{1,2})\s*년\s*(?:만기|단위|주기|마다|씩|갱신)/);
  const ages = [...question.matchAll(/(\d{1,3})\s*(?:세|살)/g)].map((m) => +m[1]);
  // 나이가 정확히 두 개(가입 나이, 갱신종료나이)일 때만 계산한다
  const uniq = [...new Set(ages)].sort((a, b) => a - b);
  if (!term || uniq.length !== 2) return null;
  const [startAge, endAge] = uniq;
  const n = +term[1];
  if (n < 1 || endAge < 60 || endAge > 120 || startAge + n >= endAge) return null;
  const renewalAges: number[] = [];
  for (let a = startAge + n; a < endAge; a += n) renewalAges.push(a);
  return { startAge, term: n, endAge, renewalAges, lastTerm: endAge - renewalAges[renewalAges.length - 1] };
}

export function buildRenewalFacts(question: string): string | null {
  const p = parseRenewal(question);
  if (!p) return null;
  const last = p.renewalAges[p.renewalAges.length - 1];
  return [
    '[갱신 나이 계산 결과] 아래 값은 코드가 계산했다. 갱신 나이와 남은 기간은 직접 계산하지 말고 이 값을 그대로 쓴다. 자동갱신이 되는 종류인지, 남은 기간을 어떻게 처리하는지는 근거 조항의 문구로 답한다.',
    `- 전제: ${p.startAge}세 최초 가입, 보험기간 ${p.term}년, 갱신종료나이 ${p.endAge}세`,
    `- 갱신 시점의 나이: ${p.renewalAges.map((a) => `${a}세`).join(', ')} (${p.startAge}세는 최초 가입이며 갱신이 아니다)`,
    `- 마지막 갱신(${last}세) 때 갱신종료나이까지 남은 기간: ${p.lastTerm}년 (${p.lastTerm < p.term ? `갱신 전 보험기간 ${p.term}년보다 짧다` : `갱신 전 보험기간 ${p.term}년과 같다`})`,
  ].join('\n');
}
