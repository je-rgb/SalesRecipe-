// 담보별 보장개시·감액 표 시험. 실행: npx tsx --test tests/coverage-terms.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import clausesData from '@/data/clauses.json';
import type { Clause } from '@/types/sales';
import { COVERAGE_TERMS, buildCoverageTerms } from '@/lib/rag/coverage-terms';
import { verifyQuotes } from '@/lib/rag/quote-verifier';

const clauses = new Map((clausesData as Clause[]).map((c) => [c.clauseId, c]));
const squash = (s: string) => s.replace(/\s+/g, '');

test('표의 원문은 모두 그 조항에 그대로 있고, 인용 확인을 통과한다', () => {
  for (const [pid, rows] of Object.entries(COVERAGE_TERMS)) {
    for (const r of rows) {
      const c = clauses.get(r.clauseId);
      assert.ok(c, r.clauseId);
      assert.equal(c!.productId, pid, r.clauseId);
      assert.ok(squash(c!.text).includes(squash(r.quote)), `${r.clauseId} 원문 불일치`);
    }
    const v = verifyQuotes(rows.map((r) => ({ clauseId: r.clauseId, quote: r.quote })), 'success');
    assert.equal(v.removedCount, 0);
  }
});

test('상품마다 감액 여부가 다르다', () => {
  const reduction = (pid: string) => COVERAGE_TERMS[pid].filter((r) => r.kind === '감액').map((r) => r.summary);
  assert.ok(reduction('P01').every((s) => /50%/.test(s)));
  assert.ok(reduction('P02').some((s) => /감액 문구가 없음/.test(s)) && reduction('P02').some((s) => /50%/.test(s)));
  assert.ok(reduction('P03').every((s) => /감액 없음/.test(s)));
});

test('붙이는 질문', () => {
  assert.match(buildCoverageTerms('1년 안에 진단받으면 반만 나와요?', 'P03') ?? '', /^\[담보별 보장개시·감액 표\]/);
  assert.ok(buildCoverageTerms('폐암 진단받으면요?', 'P02'));
  assert.ok(buildCoverageTerms('언제 청구해요?', 'P01', true));
  assert.equal(buildCoverageTerms('보험금 청구 서류는 뭐예요?', 'P01'), null);
  assert.equal(buildCoverageTerms('1년 미만이면요?', 'P09'), null);
});
