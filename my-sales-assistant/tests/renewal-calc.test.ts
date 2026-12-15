// 실행: npx tsx --test tests/renewal-calc.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDateFacts } from '@/lib/rag/date-calc';
import { buildRenewalFacts, parseRenewal } from '@/lib/rag/renewal-calc';

test('약관 예시: 26세·20년만기·100세 → 46·66·86세, 마지막 14년', () => {
  const p = parseRenewal('26세가 20년만기로 100세까지 갱신하면')!;
  assert.deepEqual(p.renewalAges, [46, 66, 86]);
  assert.equal(p.lastTerm, 14);
});

test('남은 기간이 딱 맞으면 갱신종료나이에는 갱신하지 않는다', () => {
  const p = parseRenewal('40살에 20년 만기로 들어 100세까지 갱신')!;
  assert.deepEqual(p.renewalAges, [60, 80]);
  assert.equal(p.lastTerm, 20);
  assert.match(buildRenewalFacts('40살에 20년 만기로 들어 100세까지 갱신')!, /20년과 같다/);
});

test('값이 모자라거나 갱신 질문이 아니면 계산하지 않는다', () => {
  assert.equal(parseRenewal('30세에 20년 만기로 들면 언제 갱신되는지'), null);
  assert.equal(parseRenewal('30세에 20년 납입 100세 만기로 가입하면'), null);
  assert.equal(parseRenewal('31세, 35세가 각각 20년 만기로 100세까지 갱신하면'), null);
});

test("'20년 만기'를 '20년 만에'로 읽지 않는다", () => {
  assert.equal(buildDateFacts('3종을 31세에 20년 만기로 들면'), null);
  assert.equal(buildDateFacts('90일 만기 상품'), null);
  assert.match(buildDateFacts('가입 2년 만에 진단받으면')!, /1년이 지났는가: 예/);
  assert.match(buildDateFacts('가입하고 60일 만에 진단받으면')!, /1년 미만인가: 예/);
});
