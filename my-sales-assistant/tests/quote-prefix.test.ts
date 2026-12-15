// 후보 24 앞머리만 다른 인용, 섞인 표 구분. 실행: npx tsx --test tests/quote-prefix.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import clauses from '@/data/clauses.json';
import { verifyQuotes } from '@/lib/rag/quote-verifier';
import { buildTableNotes, buildWordingNotes, TABLE_NOTES, WORDING_NOTES } from '@/lib/rag/table-notes';

const one = (clauseId: string, quote: string) => verifyQuotes([{ clauseId, quote }], 'success').evidence[0]?.quote ?? null;
test('항 번호나 표 머리말만 다르면 원문과 같은 부분을 씀', () => {
  assert.equal(one('P01-C192', '선택특약 + 무배당 통합암(전이포함)진단특약(혈액암)')?.replace(/^\+\s*/, ''), '무배당 통합암(전이포함)진단특약(혈액암)');
  assert.match(one('P03-C023', '③ 제1항의 보험나이는 계약일 현재 피보험자의 실제 만 나이를 기준으로 6개월 미만의 끝수는 버리고')!, /^제1항의 보험나이는/);
});
test('지어낸 문장, 짧은 나머지, 부정이 든 앞머리는 살리지 않음', () => {
  assert.equal(one('P01-C192', '무배당 통합암진단특약(혈액암)은 1천만원을 지급합니다'), null);
  assert.equal(one('P03-C023', '고객 나이 실제 만 나이'), null);
  assert.equal(one('P03-C023', '적용하지 않는 보험나이는 계약일 현재 피보험자의 실제 만 나이를 기준으로'), null);
});
test('표 구분은 그 조항이 넘어갈 때만, 특약 이름은 원문에 있는 것', () => {
  assert.equal(buildTableNotes(['P01-C001']), null);
  assert.match(buildTableNotes(['P01-C192'])!, /선택특약/);
  const t = (clauses as { clauseId: string; text: string }[]).find((c) => c.clauseId === 'P01-C192')!.text.replace(/\s+/g, '');
  for (const n of ['무배당소액암진단특약(갱신형)Ⅳ2형', '무배당소액암진단특약Ⅲ', 'New무배당암진단특약(갱신형)Ⅱ'])
    assert.ok(t.includes(n) && TABLE_NOTES['P01-C192'].replace(/\s+/g, '').includes(n), n);
});
test('문구 주의는 주소변경 통지 조항에만, 원문과 같은 말로', () => {
  assert.equal(buildWordingNotes(['P01-C001']), null);
  for (const id of Object.keys(WORDING_NOTES)) {
    const t = (clauses as { clauseId: string; text: string }[]).find((c) => c.clauseId === id)!.text.replace(/\s+/g, '');
    assert.ok(t.includes('계약자또는보험수익자가회사에알린최종의주소또는연락처'), id);
    assert.match(buildWordingNotes([id])!, /회사에 알린 최종의 주소/);
  }
});
