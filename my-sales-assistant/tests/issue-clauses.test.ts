// 쟁점 조항 붙이기 시험. 실행: npx tsx --test tests/issue-clauses.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getClauseById } from '@/lib/db';
import { findQuoteRange } from '@/lib/quote-match';
import { COMPANIONS, companionClauses, companionsToShow, findIssues, issueClauses } from '@/lib/rag/issue-clauses';

test('계약 전 알릴 의무 위반', () => {
  assert.deepEqual(findIssues('가입 전 검진에서 결절 소견을 받고 알리지 않은 고객이 암 진단을 받으면'), ['disclosure']);
  assert.deepEqual(findIssues('청약할 때 병력을 숨겼으면 어떻게 되나요?'), ['disclosure']);
  assert.deepEqual(findIssues('계약 전 알릴 의무가 뭐예요?'), ['disclosure']);
  // 주소 변경을 알리지 않는 이야기는 아님
  assert.deepEqual(findIssues('주소가 바뀌었는데 회사에 알리지 않으면 통지는 어떻게 되나요?'), []);
});

test('부활', () => {
  assert.deepEqual(findIssues('연체로 해지된 계약을 부활하면 보장은 언제부터?'), ['revival']);
  const ids = issueClauses('부활하면 암 보장은 언제부터?', 'P01', ['P01-C030']).map((c) => c.clauseId);
  assert.deepEqual(ids, ['P01-C026']);
});

test('쟁점이 없으면 붙이지 않음', () => {
  assert.equal(issueClauses('유사암진단비는 얼마예요?', 'P03', []).length, 0);
});

test('쟁점 표현을 바꿔도 잡음 (후보 9c)', () => {
  assert.deepEqual(findIssues('혈압약 먹던 걸 청약서에 체크 안 했대요. 가입 후 암이면 받아요?'), ['disclosure']);
  assert.deepEqual(findIssues('예전에 암 진단받은 걸 말 안 하고 계약했어요'), ['disclosure']);
  assert.deepEqual(findIssues('청약할 때 알려야 하는 중요한 사항이 뭐예요?'), ['disclosure']);
  assert.deepEqual(findIssues('보험료가 밀려서 해지된 계약을 다시 살리면 보장은 언제부터?'), ['revival']);
  assert.deepEqual(findIssues('실효된 계약은 언제까지 되살릴 수 있어요?'), ['revival']);
  // 걸리면 안 되는 것
  assert.deepEqual(findIssues('주소가 바뀌면 회사에 알려야 하나요?'), []);
  assert.deepEqual(findIssues('진단비 받으면 보장이 다시 살아나요?'), []);
  assert.deepEqual(findIssues('특약 가입금액을 체크해 주세요'), []);
});

test('정의 조항 (후보 23)', () => {
  const ids = (q: string, p: string) => issueClauses(q, p, []).map((c) => c.clauseId);
  assert.ok(ids("계약 전에 알려야 하는 사항 중에 '중요한 사항'이 어떤 걸 말하는 거예요?", 'P03').includes('P03-C002'));
  assert.deepEqual(ids('보험수익자가 무슨 뜻이에요?', 'P01'), ['P01-C002']);
  assert.deepEqual(ids('평균공시이율이란?', 'P02'), ['P02-C002']);
  // 뜻을 묻지 않거나, 그 상품 정의 조항에 없는 말이면 붙이지 않음
  assert.deepEqual(ids('계약자가 바뀌면 보험료는 어떻게 되나요?', 'P01'), []);
  assert.deepEqual(ids('해약환급금은 언제 받아요?', 'P01'), []);
  assert.deepEqual(issueClauses('보험수익자가 무슨 뜻이에요?', 'P01', ['P01-C002']), []);
});

test('짝 조항: 조건이 적힌 조항을 함께 넘김', () => {
  // 1순위로 검색되면 말투와 관계없이 붙임
  assert.deepEqual(companionClauses('급전이 필요한데 이 보험으로 해결돼요?', ['P03-C038', 'P03-C031']), ['P03-C037']);
  assert.deepEqual(companionClauses('지정해 둔 가족이 대신 진단비를 청구하고 받을 수 있는지', ['P03-C045']), ['P03-C041']);
  // 1순위가 아니어도 질문이 그 주제면 붙임
  assert.deepEqual(companionClauses('보험계약대출 받을 수 있어요?', ['P01-C029', 'P01-C036']), ['P01-C035']);
  assert.deepEqual(companionClauses('약관으로 돈 빌릴 수 있나요?', ['P02-C033', 'P02-C040']), ['P02-C039']);
  assert.deepEqual(companionClauses('아내가 대신 보험금을 청구해도 되나요?', ['P03-C011', 'P03-C044']), ['P03-C041']);
  // 곁다리로 검색된 질문에는 붙이지 않음
  assert.deepEqual(companionClauses('계약 중 보험가입금액을 줄이면 어떻게 되나요?', ['P01-C021', 'P01-C035', 'P01-C036']), []);
  assert.deepEqual(companionClauses('보험사 고객센터 몇 번이에요?', ['P03-C010', 'P03-C044']), []);
  assert.deepEqual(companionClauses('대출 받을 수 있어요?', ['P03-C001']), []);
});

test('짝 조항은 이미 검색됐으면 다시 넣지 않고, 없으면 뒤에 붙음', () => {
  const ids = (r: string[]) => issueClauses('이 보험을 담보로 돈을 빌릴 수 있는지', 'P03', r).map((c) => c.clauseId);
  assert.deepEqual(ids(['P03-C038']), ['P03-C037']);
  assert.deepEqual(ids(['P03-C038', 'P03-C037']), []);
});

test('짝 조항의 조건 문장은 등록된 약관에 글자 그대로 있음', () => {
  for (const c of COMPANIONS) {
    const clause = getClauseById(c.add);
    assert.ok(clause && findQuoteRange(clause.text, c.sentence), c.add);
    for (const id of c.from) assert.ok(getClauseById(id), id);
  }
});

test('앞 조항이 화면 근거에 나올 때만 조건 문장을 보여 줌', () => {
  const q = '이 보험을 담보로 돈을 빌릴 수 있는지', passed = ['P03-C038', 'P03-C037'];
  assert.deepEqual(companionsToShow(q, passed, ['P03-C038']).map((c) => c.clauseId), ['P03-C037']);
  assert.deepEqual(companionsToShow(q, passed, []), []);
  assert.deepEqual(companionsToShow('계약 중 보험가입금액을 줄이면?', ['P03-C021', 'P03-C038', 'P03-C037'], ['P03-C038']), []);
});
