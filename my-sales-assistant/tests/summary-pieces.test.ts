// 실행: npx tsx --test tests/summary-pieces.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import clauses from '@/data/clauses.json';
import type { Clause } from '@/types/sales';
import { buildSummaryPieces, pickAuxClause, splitPieces } from '@/lib/rag/summary-pieces';

test('조각: 상품요약서만, 원문 낱말을 빠짐없이 담는다', () => {
  const all = clauses as Clause[];
  const pieces = buildSummaryPieces(all);
  const summary = all.filter((c) => c.doc === '상품요약서');
  assert.deepEqual([...new Set(pieces.map((p) => p.clauseId))], summary.map((c) => c.clauseId));
  for (const c of summary) {
    const joined = splitPieces(c.text).join(' ');
    for (const w of c.text.split(/\s+/)) assert.ok(joined.includes(w));
  }
});

test('고르기: 이미 검색된 조항은 건너뛰고, 5위보다 0.02 이상 가까울 때만', () => {
  const rows = [{ clause_id: 'A', distance: 0.30 }, { clause_id: 'B', distance: 0.33 }];
  assert.equal(pickAuxClause(rows, [], 0.35)?.clauseId, 'A');
  assert.equal(pickAuxClause(rows, ['A'], 0.36)?.clauseId, 'B');
  assert.equal(pickAuxClause(rows, ['A'], 0.34), null);
  assert.equal(pickAuxClause(rows, [], undefined), null);
  assert.equal(pickAuxClause([], [], 0.4), null);
});
