import clausesData from '@/data/clauses.json';
import type { Clause } from '@/types/sales';

/**
 * 상태 사전 판정 (GL-1.2 2-1 규칙 1·2)
 * 모델을 부르기 전에 코드가 no_data·need_info를 정한다. 해당하면 검색·모델 호출 없이 바로 응답한다.
 * 규칙 0(상품 범위)은 target-resolver.ts의 checkProductScope()가 먼저 본다.
 * 넣는 위치: route.ts에서 가입 심사 판정·상품 범위 판정 다음, 검색 전.
 */

export type StatusPrecheck =
  | { status: 'no_data'; rule: 'not_in_documents'; topic: string; info: string }
  | { status: 'need_info'; rule: 'coverage_deixis'; info: string };

// 규칙 1. 등록 자료(약관·상품요약서)에 없는 종류의 정보 → no_data
// 등록 자료에 보험료표·해약환급금표를 넣게 되면 그 주제는 목록에서 뺀다.
export const NO_DATA_TOPICS: { topic: string; re: RegExp }[] = [
  { topic: '판매 순위', re: /판매\s*(?:순위|랭킹|실적)|많이\s*팔/ },
  { topic: '가입자 수·가입자 통계', re: /가입자\s*(?:수|평균|연령|나이|비율|통계)|몇\s*명이\s*가입/ },
  { topic: '판매 수수료', re: /수수료|시책|모집\s*수당/ },
  // "얼마 내요·내야"(보험료를 낸다)만 잡고 "얼마 내에·내외"(기간·대략)는 잡지 않는다
  { topic: '보험료 금액', re: /보험료\s*(?:는|은|가|이)?\s*(?:얼마|몇\s*만|금액)|얼마\s*(?:내(?![에외로])|납입)/ },
  {
    topic: '해약환급금 금액',
    re: /(?:해약|해지)\s*환급금\s*(?:은|는|이|가)?\s*(?:얼마|몇|금액)|환급률\s*(?:은|는|이|가)?\s*(?:얼마|몇)/,
  },
];

export function noDataTopic(question: string): string | null {
  return NO_DATA_TOPICS.find((t) => t.re.test(question))?.topic ?? null;
}

// 규칙 2. 담보를 가리키는 말만 있음 → need_info
// 요청에는 직전 질문의 상품(lastProductId)만 들어오고 앞 대화 내용은 들어오지 않으므로 어느 담보인지 정할 수 없다.
// "그 날", "그 다음" 같은 약관 표현은 잡지 않도록 뒤에 오는 말을 한정한다.
// "아까·방금"은 "아까 말한"처럼 앞 대화를 가리킬 때만 잡는다("방금 진단받았는데"는 지시어가 아님).
const COVERAGE_DEIXIS = [
  /(?:^|\s)그\s*(?:진단비|진단금|보험금|특약|담보|보장|병|암|금액|조건|것|거)/,
  /(?:^|\s)그거|(?:^|\s)그것/,
  /(?:아까|방금|앞에서|위에서)\s*(?:말한|말씀하신|말씀드린|물어본|얘기한|이야기한)|말씀하신|(?:^|\s)말한\s*(?:거|것|특약|담보)/,
];
// 같은 질문 안에서 지시어 앞에 가리킬 말(담보 이름, 병명·암 이름)이 이미 있으면 지시어로 보지 않는다.
const ANTECEDENT = /진단비|진단금|진단보험금|보험금|특약|보장|주계약|담보|암|종양|질환/;

export function hasCoverageDeixis(question: string): boolean {
  return COVERAGE_DEIXIS.some((re) => {
    const m = re.exec(question);
    return !!m && !ANTECEDENT.test(question.slice(0, m.index));
  });
}

// 되묻기 후보: 상담 상품의 주계약·특약 이름(보통약관 일반 조항, 상품요약서, 별표는 뺀다)
const NOT_COVERAGE = /^(?:보통약관|상품요약서|약관 별표|제\d+절)/;
export function coverageNames(productId: string): string[] {
  const names: string[] = [];
  for (const c of clausesData as Clause[]) {
    if (c.productId !== productId || !c.section || NOT_COVERAGE.test(c.section)) continue;
    const name = c.section.replace(/^\d+(?:-\d+)?\.?\s*/, '');
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

export function precheckStatus(question: string, productId: string): StatusPrecheck | null {
  const topic = noDataTopic(question);
  if (topic) {
    return {
      status: 'no_data',
      rule: 'not_in_documents',
      topic,
      info: `이 상품의 등록 자료(약관·상품요약서)에서 ${topic}에 관한 내용을 찾지 못했습니다.`,
    };
  }
  if (hasCoverageDeixis(question)) {
    const cands = coverageNames(productId).slice(0, 3);
    const list = cands.length ? ` 예: ${cands.join(', ')}` : '';
    return {
      status: 'need_info',
      rule: 'coverage_deixis',
      info: `질문이 가리키는 담보를 정할 수 없습니다. 담보 이름을 넣어 다시 물어봐 주세요.${list}`,
    };
  }
  return null;
}
