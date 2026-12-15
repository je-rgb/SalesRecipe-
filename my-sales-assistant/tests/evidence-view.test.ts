import test from 'node:test';
import assert from 'node:assert/strict';
import { addMustCheck, groupEvidence, moreClauseIds } from '../src/lib/evidence-view';
import { markClauseText } from '@/lib/clause-marks';
import type { EvidenceItem } from '../src/types/sales';

const ev = (clauseId: string, quote: string): EvidenceItem => ({ clauseId, quote, productId: 'P01', doc: '보통약관', clauseNo: '제1조', title: '가', page: 1 });

test('같은 조항의 인용은 한 칸으로 묶고 인용문은 모두 남긴다', () => {
  const src = [ev('A', '하나'), ev('B', '둘'), ev('A', '셋'), ev('A', '하나')];
  const g = groupEvidence(src);
  assert.deepEqual(g.map((x) => [x.clauseId, x.quotes]), [['A', ['하나', '셋']], ['B', ['둘']]]);
  assert.equal(src[0].quotes, undefined); // 원래 응답은 바꾸지 않는다
});

test('더 보기에는 근거 칸에 없는 조항만 받은 순서대로 나온다', () => {
  assert.deepEqual(moreClauseIds(new Set(['C', 'A', 'B', 'D']), [{ clauseId: 'A' }], [{ clauseId: 'D' }]), ['C', 'B']);
  assert.deepEqual(moreClauseIds(['A', 'A'], [], []), ['A']);
  assert.deepEqual(moreClauseIds(['A'], [{ clauseId: 'A' }], []), []);
});

test('원문 창은 묶인 인용을 모두 노랗게 표시한다', () => {
  const { parts } = markClauseText('보험금은 지급합니다. 중간 문장입니다. 다만 예외가 있습니다.', ['보험금은 지급합니다.', '다만 예외가 있습니다.'], ['중간 문장입니다.']);
  assert.deepEqual(parts.filter((p) => p.kind === 2).map((p) => p.text), ['보험금은 지급합니다.', '다만 예외가 있습니다.']);
  assert.equal(parts.filter((p) => p.kind === 1).length, 1);
});

test('조건 문장은 칸이 없으면 만들고, 이미 보이는 인용이면 겹쳐 쓰지 않는다', () => {
  const m = { clauseId: 'B', doc: '보통약관', clauseNo: '제2조', title: '나', page: 2, sentence: '모두 동일한 경우에 적용됩니다.' };
  const added = addMustCheck(groupEvidence([ev('A', '하나')]), [m], 'P01', 52);
  assert.deepEqual(added.map((x) => [x.clauseId, x.mustCheck, x.relatedOnly]), [['A', undefined, undefined], ['B', m.sentence, true]]);
  assert.equal(addMustCheck(groupEvidence([ev('B', '모두 동일한  경우에 적용됩니다.')]), [m], 'P01', 52)[0].mustCheck, undefined);
  // 다른 문장을 인용했거나, 길어서 화면에서 잘리는 인용이면 조건 문장을 보여 준다
  assert.equal(addMustCheck(groupEvidence([ev('B', '다른 문장')]), [m], 'P01', 52)[0].mustCheck, m.sentence);
  assert.equal(addMustCheck(groupEvidence([ev('B', '가'.repeat(60) + m.sentence)]), [m], 'P01', 52)[0].mustCheck, m.sentence);
});
