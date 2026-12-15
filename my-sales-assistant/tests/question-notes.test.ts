import test from 'node:test';
import assert from 'node:assert/strict';
import clauses from '@/data/clauses.json';
import { buildQuestionNotes, noteClauseIds } from '@/lib/rag/question-notes';
import { issueClauses } from '@/lib/rag/issue-clauses';

const text = (id: string) => (clauses as { clauseId: string; text: string }[]).find((c) => c.clauseId === id)!.text.replace(/\s+/g, '');
const note = (q: string, p = 'P01', ids: string[] = [], cls = false) => buildQuestionNotes(q, p, ids, cls);

test('암의 범위를 물으면 기준 분류표를 함께 쓰게 함', () => {
  for (const q of ['주계약에서 말하는 암의 범위를 알려줘', '어디까지 암으로 인정해 주는지']) assert.match(note(q)!, /어느 분류표/);
  for (const q of ['갑상선암으로 진단받으면 암으로 보는지', '암 진단비가 얼마인지']) assert.equal(note(q), null);
});

test('가입 전 진단을 숨긴 질문만 사기 조항으로 안내', () => {
  const q = '가입 전에 암 진단받은 걸 숨기고 계약하면 어떻게 되는지';
  for (const [p, fraud, v] of [['P01', 'P01-C018', 'P01-C022'], ['P02', 'P02-C021', 'P02-C055'], ['P03', 'P03-C017', 'P03-C058']]) {
    assert.deepEqual(noteClauseIds(q, p), [fraud]);
    assert.ok(issueClauses(q, p, []).some((c) => c.clauseId === fraud));
    assert.ok(note(q, p, [v])!.includes(v));
    assert.match(text(fraud), /청약일이전에암/);
    assert.match(text(v), /계약일(?:\[부활\(효력회복\)일\])?(?:부터|로부터)/);
  }
  for (const n of ['가입 전 검진에서 결절 소견을 받고 알리지 않은 고객이 가입 후 갑상선암을 진단받으면', '암보장개시일 전에 암 진단을 받으면', '가입 후 암 진단을 숨기면']) {
    assert.deepEqual(noteClauseIds(n, 'P01'), []);
    assert.equal(note(n, 'P01', ['P01-C022']), null);
  }
});

test('소액암 특약만 해지하는 질문에 해지 조항과 의무부가 구분을 함께 붙임', () => {
  const q = '소액암 특약만 해지할 수 있는지';
  assert.deepEqual(noteClauseIds(q, 'P01'), ['P01-C078', 'P01-C192']);
  assert.match(note(q, 'P01', ['P01-C078', 'P01-C192'])!, /회사에 확인/);
  assert.equal(note(q, 'P02'), null);
  assert.equal(note('소액암 특약을 해지하고 해약환급금을 청구하면 며칠 안에 받는지'), null);
  assert.match(text('P01-C078'), /언제든지이특약을해지/);
});

test('분류코드가 있고 분류 판정이 있을 때만 분류표를 쓰게 함', () => {
  assert.match(note('제자리암(D06)이면 지급되는지', 'P02', [], true)!, /분류코드/);
  assert.equal(note('제자리암(D06)이면 지급되는지', 'P02', [], false), null);
});
