// 후보 20 빠진 인용 채우기. 실행: node --import tsx --test tests/quote-supplement.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import clauses from '@/data/clauses.json';
import { buildDateFacts } from '@/lib/rag/date-calc';
import { splitSentences } from '@/lib/rag/prompt';
import { verifyQuotes } from '@/lib/rag/quote-verifier';
import { ageRuleQuote, classRuleQuote, longestShared, sharedSentenceQuotes } from '@/lib/rag/quote-supplement';

const index = (...ids: string[]) =>
  ids.flatMap((clauseId) => splitSentences((clauses as { clauseId: string; text: string }[]).find((c) => c.clauseId === clauseId)!.text).map((text) => ({ clauseId, text })))
    .map((s, i) => ({ ...s, id: i + 1 }));
const block = buildDateFacts('91년 7월 15일생이 2026년 12월 8일자로 계약하면 보험나이는?');
const AGE = ['P01-C024', 'P02-C028', 'P03-C023'];

test('세 상품 모두 계산 규칙 문장을 찾고 원문 대조를 통과', () => {
  for (const id of AGE) {
    const q = ageRuleQuote('보험나이는 35세입니다.', [], block, index(id));
    assert.equal(q?.clauseId, id);
    assert.equal(verifyQuotes([q!], 'success').evidence.length, 1);
  }
});
test('계산값과 다르거나, 규칙이 이미 있거나, 조항이 없으면 더하지 않음', () => {
  const s = index('P03-C023');
  assert.equal(ageRuleQuote('보험나이는 36세입니다.', [], block, s), null);
  assert.equal(ageRuleQuote('보험나이는 135세입니다.', [], block, s), null);
  assert.equal(ageRuleQuote('보험나이는 35세입니다.', [{ clauseId: 'P03-C023', quote: '6개월 미만 의 끝수는 버리고' }], block, s), null);
  assert.equal(ageRuleQuote('보험나이는 35세입니다.', [], block, index('P03-C025')), null);
  assert.equal(ageRuleQuote('보험나이는 35세입니다.', [], null, s), null);
});
const INFO = '보험나이는 계약일 현재 실제 만 나이를 기준으로 6개월 미만의 끝수는 버리고 6개월 이상의 끝수는 1년으로 계산합니다.';
test('답에 옮겨 쓴 문장만, 인용한 조항 안에서, 모델이 고른 것만 올림', () => {
  const s = index('P03-C023');
  const rule = s.find((x) => x.text.includes('끝수는 버리고'))!;
  const ev = [{ clauseId: 'P03-C023', quote: '해당 월의 마지막 날을 계약해당일로 합니다.' }];
  const all = s.map((x) => x.id);
  assert.deepEqual(sharedSentenceQuotes(INFO, ev, all, s), [{ clauseId: 'P03-C023', quote: rule.text.trim() }]);
  assert.deepEqual(sharedSentenceQuotes(INFO, ev, [], s), []);
  assert.deepEqual(sharedSentenceQuotes(INFO, [{ clauseId: 'P03-C025', quote: '갱신' }], all, s), []);
  assert.deepEqual(sharedSentenceQuotes(INFO, [{ clauseId: 'P03-C023', quote: rule.text }], all, s), []);
});
test('공통 구간은 공백을 빼고 셈', () => assert.equal(longestShared('가 나다라', '마가나 다'), '가나다'));
test('원문과 달라 지워질 인용은 없는 것으로 보고 채움', () => {
  const s = index('P03-C023');
  const right = ageRuleQuote('보험나이는 35세입니다.', [], block, s)!;
  const wrong = { ...right, quote: right.quote.replace('버리고', '올리고') };
  const kept = verifyQuotes([wrong], 'success').evidence;
  assert.equal(kept.length, 0);
  assert.deepEqual(ageRuleQuote('보험나이는 35세입니다.', kept, block, s), right);
});

test('유사암인지 묻는 질문: 답이 그렇다고 하면 정의 문장을 더하고 원문 대조를 통과', () => {
  const q = '갑상선암으로 진단받으면 이 상품에서 암으로 보는지 유사암으로 보는지';
  const info = '갑상선암은 이 상품에서 유사암으로 봅니다.';
  for (const id of ['P02-C004', 'P02-C052', 'P03-C064']) {
    const c = classRuleQuote(q, info, [{ clauseId: id, quote: '다른 문장' }], index(id));
    assert.equal(c?.clauseId, id);
    assert.equal(verifyQuotes([c!], 'success').evidence.length, 1);
  }
  // 이미 인용한 조항의 정의를 먼저 쓴다
  assert.equal(classRuleQuote(q, info, [{ clauseId: 'P02-C052', quote: '다른 문장' }], index('P02-C004', 'P02-C052'))?.clauseId, 'P02-C052');
});
test('유사암 정의가 이미 있거나, 분류를 묻지 않거나, 답에 없으면 더하지 않음', () => {
  const q = '갑상선암은 유사암인지', info = '갑상선암은 유사암입니다.';
  const s = index('P02-C052');
  const def = classRuleQuote(q, info, [{ clauseId: 'P02-C052', quote: '다른 문장' }], s)!;
  assert.equal(classRuleQuote(q, info, [def], s), null);
  assert.equal(classRuleQuote('갑상선암 진단비가 얼마인지', info, [{ clauseId: 'P02-C052', quote: 'x' }], s), null);
  assert.equal(classRuleQuote(q, '확인이 필요합니다.', [{ clauseId: 'P02-C052', quote: 'x' }], s), null);
  assert.equal(classRuleQuote('갑상선암 진단받으면 유사암진단비가 나오는지', info, [{ clauseId: 'P02-C052', quote: 'x' }], s), null);
  assert.equal(classRuleQuote(q, info, [], s), null);
  assert.equal(classRuleQuote('위암은 유사암인지', '위암은 유사암이 아닙니다.', [{ clauseId: 'P02-C052', quote: 'x' }], s), null);
});
