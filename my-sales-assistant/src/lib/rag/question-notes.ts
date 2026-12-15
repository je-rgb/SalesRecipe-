// 질문 유형별 답변 주의. 해당하는 질문에만 [답변 주의] 블록과 필요한 조항을 붙인다.

// 암의 범위·정의를 묻는 질문: 빠지는 암만 나열하고 기준 분류표를 빠뜨리는 일을 막는다
const ASKS_SCOPE = /암의?\s*(?:범위|정의)|어디까지(?:가|를)?\s*암|암으로\s*(?:인정|쳐)/;

// 가입 전에 이미 받은 암 진단을 숨긴 질문. 가입 뒤 진단이나 검진 소견은 걸리지 않는다
const DX = '(?:[가-힣]*암\\s*(?:진단|판정|확정|선고))';
const PRIOR_DX = new RegExp(`(?:(?:가입|계약|청약)\\s*(?:하기\\s*)?(?:전|이전)|예전|과거)(?:에|부터)?\\s*(?:이미\\s*)?${DX}`);
const HIDDEN = /숨기|숨긴|숨겼|말\s*안\s*하|말하지\s*않|알리지\s*않|안\s*알리|고지하지\s*않|고지\s*안/;
const FRAUD: Record<string, { fraud: string; voids: string[] }> = {
  P01: { fraud: 'P01-C018', voids: ['P01-C022', 'P01-C295'] },
  P02: { fraud: 'P02-C021', voids: ['P02-C055'] },
  P03: { fraud: 'P03-C017', voids: ['P03-C058'] },
};

// 소액암 특약만 해지할 수 있는지 묻는 질문(P01). 약관은 해지할 수 있다고 하고, 상품요약서는 의무부가특약으로 구분한다
const ONLY_RIDER = /소액암[^.?]{0,12}특약만\s*(?:따로\s*|먼저\s*)?(?:해지|해약|빼|뺄|없애|취소)/;
const RIDER_CANCEL = 'P01-C078';
const RIDER_TABLE = 'P01-C192';

const KCD_CODE = /[A-Z]\d{2}(?:\.\d)?/;

const isFraud = (q: string) => PRIOR_DX.test(q) && HIDDEN.test(q);
const isRiderOnly = (q: string, productId: string) => productId === 'P01' && ONLY_RIDER.test(q);

/** 답에 꼭 있어야 하는 조항(검색에 없으면 붙인다) */
export function noteClauseIds(question: string, productId: string): string[] {
  const ids: string[] = [];
  if (isFraud(question) && FRAUD[productId]) ids.push(FRAUD[productId].fraud);
  if (isRiderOnly(question, productId)) ids.push(RIDER_CANCEL, RIDER_TABLE);
  return ids;
}

export function buildQuestionNotes(question: string, productId: string, clauseIds: string[], hasClassBlock: boolean): string | null {
  const lines: string[] = [];
  if (ASKS_SCOPE.test(question)) {
    lines.push('- 암의 범위를 묻는 질문이다. info에 그 담보의 암이 어느 분류표에서 정한 질병인지(기준)를 먼저 쓰고, 이어서 빠지는 것을 모두 쓴다.');
  }
  const f = FRAUD[productId];
  if (f && isFraud(question)) {
    const voids = f.voids.filter((id) => clauseIds.includes(id));
    lines.push(`- 가입 전에 이미 받은 진단을 숨긴 경우다. 사기에 의한 계약 조항(${f.fraud})으로 답한다.`);
    if (voids.length) lines.push(`- ${voids.join(', ')}의 암 진단 무효는 계약일부터 암보장개시일 전일까지 진단확정된 경우를 정한 것이다. 가입 전에 받은 진단에 적용한다고 쓰지 않는다.`);
  }
  if (isRiderOnly(question, productId) && clauseIds.includes(RIDER_CANCEL) && clauseIds.includes(RIDER_TABLE)) {
    lines.push(
      `- ${RIDER_CANCEL}은 특약만 해지하는 규정이다. 계약자가 특약이 소멸하기 전에 언제든지 해지할 수 있다는 것이 결론이고, 해약환급금 지급과 보험증권 표기도 info에 쓴다.`,
      `- 상품요약서(${RIDER_TABLE})는 소액암진단특약을 의무부가특약으로 구분한다. conditions에 "소액암진단특약은 의무부가특약으로 구분되어 있으므로 특약만 해지하는 처리는 회사에 확인해야 합니다."를 쓴다. 이 확인 때문에 status를 partial이나 unverified로 바꾸지 않는다.`
    );
  }
  if (hasClassBlock && KCD_CODE.test(question)) {
    lines.push('- 질문에 질병 분류코드가 있다. info에 그 코드가 어느 분류표에 들어 있는지(또는 들어 있지 않은지)를 쓴다.');
  }
  return lines.length ? ['[답변 주의]', ...lines].join('\n') : null;
}
