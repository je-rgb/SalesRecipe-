import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getClauseById } from '@/lib/db';
import { markClauseText } from '@/lib/clause-marks';
import { clauseTextFor, splitSentences } from '@/lib/rag/prompt';
import chunks from '@/data/chunks.json';

const clauseTexts = () =>
  (chunks as { chunkId: string; clauseId: string; text: string }[]).map((c) => [c.clauseId, clauseTextFor(c)] as const);

const blue = (id: string, quotes: string[], related: string[]) => {
  const r = markClauseText(getClauseById(id)!.text, quotes, related);
  assert.equal(r.parts.map((p) => p.text).join(''), getClauseById(id)!.text); // 원문은 그대로
  return { n: r.blueCount, text: r.parts.filter((p) => p.kind === 1).map((p) => p.text) };
};
const sents = (id: string) => splitSentences(getClauseById(id)!.text).map((s) => s.trim());

test('인용과 같은 문장은 파란 곳으로 세지 않고, 항 번호만 파랗게 남기지 않음', () => {
  const s = sents('P01-C036');
  const quotes = [s[0].replace(/^①\s*/, ''), s[1]];
  assert.deepEqual(blue('P01-C036', quotes, [s[0], s[1]]), { n: 0, text: [] });
});

test('한 문장만 인용했으면 나머지 문장만 파란 곳 1개', () => {
  const s = sents('P03-C045');
  const r = blue('P03-C045', [s[0].replace(/^①\s*/, '')], [s[0], s[1]]);
  assert.equal(r.n, 1);
  assert.match(r.text[0], /^다만, 2인.*수령할 수 있습니다\.$/);
});

test('괄호 뒤에서 잘린 문장은 문장 처음부터 표시', () => {
  const s = sents('P03-C055');
  const i = s.findIndex((x) => x.startsWith('이후에'));
  const r = blue('P03-C055', [], [s[i]]);
  assert.equal(r.n, 1);
  assert.match(r.text[0], /^① 회사는 피보험자가.*지급합니다\.$/);
  assert.deepEqual(blue('P03-C055', [], [s[i - 1]]), r); // 앞쪽 반만 골라도 같다
});

test('위치를 못 찾은 문장도 함께 센다', () => {
  assert.equal(blue('P03-C041', [], ['약관에 없는 문장입니다.']).n, 1);
});

test('모델에 번호를 붙여 넘기는 문장은 모두 원문 패널에서 위치를 찾을 수 있음', () => {
  for (const [id, text] of clauseTexts()) {
    const r = markClauseText(getClauseById(id)!.text, [], splitSentences(text));
    assert.deepEqual(r.missing, [], id);
  }
});
