// GL-1.2 2-1 규칙 0(상품 범위) 시험. 실행: npx tsx --test tests/product-scope.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProductScope, resolveTargetProduct } from '@/lib/rag/target-resolver';

const scope = (q: string, consult = 'P01', last: string | null = null) =>
  checkProductScope(q, consult, last)?.scopeReason ?? null;

test('대상 상품은 늘 상담 상품', () => {
  assert.equal(resolveTargetProduct('P02').product?.id, 'P02');
  assert.equal(resolveTargetProduct('P99').status, 'not_found');
});

test('등록 상품 이름', () => {
  assert.equal(scope('교보 암보험이랑 현대해상 암보험 중에 뭐가 나아요?'), 'comparison');
  assert.equal(scope('KB 암보험과 비교하면 진단비가 어떻게 달라요?'), 'comparison');
  assert.equal(scope('KB 암보험은 유사암 진단비가 얼마예요?'), 'other_product');
  // 상담 상품 이름은 걸리지 않음
  assert.equal(scope('교보통합암 주계약 보장개시일이 언제예요?'), null);
});

test('이름 없이 다른 상품을 가리킴', () => {
  assert.equal(scope('다른 회사 암보험은 갑상선암도 일반암으로 주나요?'), 'other_product');
  assert.equal(scope('타사 상품은 1년 미만 감액이 없던데요?'), 'other_product');
  assert.equal(scope('다른 보험에서 진단비를 받았어도 여기서 또 받나요?'), 'other_product');
  // 같은 상품 안의 이야기는 걸리지 않음
  assert.equal(scope('다른 특약에서 진단비를 받았으면 주계약도 받나요?'), null);
  assert.equal(scope('다른 보험금 청구 서류도 같은가요?'), null);
});

test('상품을 가리키는 말 + 직전 상품', () => {
  assert.equal(scope('그 상품은 재진단암도 보장해요?', 'P01', 'P02'), 'other_product');
  assert.equal(scope('그 상품은 재진단암도 보장해요?', 'P01', 'P01'), null);
  assert.equal(scope('그 상품은 재진단암도 보장해요?', 'P01', null), null);
  // 상품을 가리키는 말이 없으면 직전 상품이 달라도 상담 상품으로 답함
  assert.equal(scope('재진단암은 몇 번까지 나와요?', 'P01', 'P02'), null);
  // "그 보험금"은 상품 지시어가 아님
  assert.equal(scope('그 보험금은 언제 나와요?', 'P01', 'P02'), null);
});

test('다른 회사에게 정보를 주거나 알리는 이야기는 이 상품 약관 내용', () => {
  assert.equal(scope('회사가 계약자의 개인정보를 다른 보험회사나 보험관련단체에 제공할 수 있는 조건'), null);
  assert.equal(scope('다른 보험사에 가입한 내역도 알려야 하나요?'), null);
  // 다른 회사 상품 자체를 물으면 그대로 범위 밖
  assert.equal(scope('다른 회사 암보험 정보 알려줘'), 'other_product');
  assert.equal(scope('다른 보험회사 상품은 감액이 없나요?'), 'other_product');
});

test('다른 회사에 정보 제공: 표현을 바꿔도 범위 안 (후보 9a)', () => {
  assert.equal(scope('고객 개인정보를 타 보험사나 보험 관련 단체랑 공유해도 되나요?'), null);
  assert.equal(scope('제 병력 정보를 다른 보험사에 넘겨도 돼요?'), null);
  assert.equal(scope('회사가 진료 기록을 타사에 보내도 되나요?'), null);
  // 다른 회사 상품 이야기는 그대로 범위 밖
  assert.equal(scope('다른 회사에서 주는 진단비랑 비교하면 어때요?'), 'other_product');
  assert.equal(scope('타사 상품이랑 비교하면 뭐가 나아요?'), 'other_product');
  assert.equal(scope('다른 보험사에서 받은 진단금도 여기서 또 받아요?'), 'other_product');
});

test('다른 회사 상품을 묻는 말은 예외로 빠지지 않음 (후보 10)', () => {
  assert.equal(scope('타사랑 비교해서 알려줘'), 'other_product');
  assert.equal(scope('다른 회사 상품과 보장 차이 알려줘'), 'other_product');
  assert.equal(scope('타사 암보험에 대해 알려줘'), 'other_product');
  assert.equal(scope('다른 회사 상품에 비해 보장이 어때요? 알려 주세요'), 'other_product');
  // 정보를 주는 이야기는 그대로 범위 안
  assert.equal(scope('고객 개인정보를 타 보험사나 보험 관련 단체랑 공유해도 되나요?'), null);
  assert.equal(scope('다른 보험사에 가입한 내역도 알려야 하나요?'), null);
});

test('개인정보를 넘기는 조건은 조사가 없어도 약관 질문 (후보 23)', () => {
  assert.equal(scope('보험사가 고객 개인정보를 다른 보험사나 보험 관련 협회 같은 데 넘기려면 어떤 조건이어야 해요?', 'P03'), null);
  assert.equal(scope('건강 정보를 다른 회사 같은 곳으로 보내도 되나요?'), null);
  assert.equal(scope('다른 보험사 상품의 개인정보 제공 조건은 어때요?'), 'other_product');
  assert.equal(scope('다른 보험사는 보험금을 언제 보내 주나요?'), 'other_product');
});
