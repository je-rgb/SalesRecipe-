// 후보 16 없음 단정 검사. 실행: node --import tsx --test tests/absence-guard.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAbsenceClaim } from '@/lib/rag/absence-guard';

test('특약 존재를 부정하면 걸림', () => {
  assert.equal(isAbsenceClaim('success', '혈액암만 따로 진단비를 지급하는 특약은 확인되지 않습니다. 확인된 특약은'), true);
  assert.equal(isAbsenceClaim('partial', '그런 보장은 없습니다.'), true);
  assert.equal(isAbsenceClaim('success', '이 상품에는 간병 담보가 없어요.'), true);
});

test('조항에 근거한 부정 결론은 통과', () => {
  assert.equal(isAbsenceClaim('success', '갑상선 수질암은 소액암진단특약의 특정갑상선암에 해당하지 않아 특정갑상선암 진단보험금 지급 대상이 아닙니다.'), false);
  assert.equal(isAbsenceClaim('success', '소액암 특약의 피보험자는 주계약의 피보험자로 정하므로, 주계약 피보험자와 다른 사람으로 정할 수 없습니다.'), false);
  assert.equal(isAbsenceClaim('success', '보장개시일부터 2년 이상 지났다면 회사는 계약을 해지하거나 보장을 제한할 수 없습니다.'), false);
  assert.equal(isAbsenceClaim('success', '지병이 악화된 경우는 재해분류에서 제외되어 보험금을 지급하지 않습니다.'), false);
  assert.equal(isAbsenceClaim('success', '침범 깊이가 적혀 있지 않다면 판단할 수 없습니다.'), false);
});

test('예외 상태는 건드리지 않음', () => {
  assert.equal(isAbsenceClaim('no_data', '특약은 확인되지 않습니다.'), false);
  assert.equal(isAbsenceClaim('need_info', '어느 보장인지 알려 주세요.'), false);
});
