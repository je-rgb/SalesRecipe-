// 후보 22 위험한 답 재검사. 실행: npx tsx --test tests/answer-guard.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findConflict, guardAnswer } from '@/lib/rag/answer-guard';
import { buildDateFacts } from '@/lib/rag/date-calc';
import type { CallLlmResult, ModelOutput } from '@/lib/rag/llm';

const Q = '2026년 12월 10일에 계약하면 암 보장은 언제부터고 50% 깎이는 기간은 언제까지예요?';
const out = (info: string, conditions: string | null = null, status = 'success') =>
  ({ status, info, conditions, unverified: null, scopeReason: null, evidence: [], relatedSentenceIds: [] }) as ModelOutput;
const code = (info: string, pid: string, q = '감액이 있나요?', cond: string | null = null) => findConflict(out(info, cond), q, pid)?.code ?? null;

test('감액을 부정하는 답을 잡음', () => {
  assert.equal(code('암진단Ⅱ(소액암)에는 90일 면책기간이 있지만, 최초계약일부터 1년 미만 50% 감액은 확인되지 않습니다.', 'P02'), 'reduction_denied');
  assert.equal(code('암진단Ⅱ(소액암)의 90일 면책과 1년 미만 감액 여부는 등록된 조항만으로 확인되지 않습니다.', 'P02'), 'reduction_denied');
  assert.equal(code('유사암진단Ⅱ에는 감액 기간이 없습니다.', 'P02'), 'reduction_denied');
  assert.equal(code('주계약 암진단보험금은 감액 없이 지급됩니다.', 'P01'), 'reduction_denied');
});
test('맞는 답은 잡지 않음', () => {
  assert.equal(code('최초계약일부터 2년이 지났으므로 소액암진단보험금의 1년 미만 감액은 없습니다.', 'P01'), null);
  assert.equal(code('소액암진단특약의 갱신계약에는 감액이 없습니다.', 'P01'), null);
  assert.equal(code('감액 시 해약환급금이 없거나 최초 가입할 때 안내한 금액보다 감소할 수 있습니다.', 'P01'), null);
  assert.equal(code('D44는 경계성종양에 해당하며 유사암진단비(감액없음)의 보장 대상입니다.', 'P03'), null);
  assert.equal(code('암진단Ⅱ(일반암)에는 1년 미만 감액이 없습니다.', 'P02'), null);
});
test('보장개시일 전부터 감액 지급한다는 답을 잡음', () => {
  assert.equal(code('암 보장은 2027-03-10부터 시작합니다. 2026-12-10부터 2027-12-09까지는 50%를 지급합니다.', 'P01', Q), 'paid_before_start');
  assert.equal(code('암 보장은 2027-03-10부터 시작합니다.', 'P01', Q, '2026년 12월 10일부터 2027년 12월 9일까지는 50% 감액 지급됩니다.'), 'paid_before_start');
  assert.equal(code('2027-03-10부터 2027-12-09까지 진단확정되면 50% 감액 지급됩니다.', 'P01', Q), null);
  assert.equal(code('유사암은 2026-12-10부터 2027-12-09까지 50%를 지급합니다.', 'P02', Q), null);
  assert.equal(code('계약일부터 1년 미만이면 50% 감액 지급합니다.', 'P01', Q), null);
});
test('날짜 계산표에 감액 지급 기간이 들어감', () => {
  assert.match(buildDateFacts(Q)!, /감액 지급 기간: 2027-03-10부터 2027-12-09까지/);
});

const res = (o: ModelOutput) => ({ output: o, judgement: { target: null, checks: [], verdict: '지급' }, latencyMs: 10, attempts: 1, inputTokens: 5, cachedInputTokens: 0, outputTokens: 2, reasoningTokens: 0, reasoningEffort: 'none', sdkWarnings: [], provider: 'openai', model: 'm' }) as CallLlmResult;
const bad = out('암진단Ⅱ(소액암)의 50% 감액은 확인되지 않습니다.');
const good = out('암진단Ⅱ(소액암)은 1년 미만이면 50% 감액 지급합니다.');
const ctx = { question: '소액암 감액 있나요?', productId: 'P02', userPrompt: 'P', remainingMs: 20000 };

test('맞는 답이면 다시 묻지 않음', async () => {
  const g = await guardAnswer(res(good), ctx, async () => assert.fail('부르면 안 됨'));
  assert.equal(g.action, 'none');
});
test('어긋나면 한 번 다시 묻고 바른 답을 씀, 사용량은 더함', async () => {
  let prompt = '';
  const g = await guardAnswer(res(bad), ctx, async (p) => { prompt = p; return res(good); });
  assert.equal(g.action, 'reasked');
  assert.equal(g.result.output.info, good.info);
  assert.equal(g.result.inputTokens, 10);
  assert.equal(g.result.attempts, 2);
  assert.match(prompt, /\[다시 확인\]/);
});
test('또 어긋나거나, 실패하거나, 시간이 없으면 단정하지 않음', async () => {
  let n = 0;
  for (const [c, ask] of [
    [ctx, async () => { n++; return res(bad); }],
    [ctx, async () => { n++; throw new Error('x'); }],
    [ctx, async () => { n++; return res(out('', null, 'no_data')); }],
    [{ ...ctx, remainingMs: 1000 }, async () => { n++; return res(good); }],
  ] as const) {
    const g = await guardAnswer(res(bad), c, ask);
    assert.equal(g.action, 'held');
    assert.equal(g.result.output.status, 'unverified');
    assert.ok(!/확인되지 않습니다/.test(g.result.output.info!));
    assert.equal(findConflict(g.result.output, c.question, 'P02'), null);
  }
  assert.equal(n, 3);
});

test('통지 주소를 알린 쪽이 뒤집힌 답을 잡음 (후보 25)', () => {
  for (const s of [
    '회사가 마지막으로 알린 주소 또는 연락처로 보낸 통지는 도달한 것으로 봅니다.',
    '회사가 최종으로 알린 주소 또는 연락처로 등기우편으로 알린 사항은 도달한 것으로 봅니다.',
    '회사가 계약자 또는 보험수익자에게 알린 최종 주소 또는 연락처로 통지해야 합니다.',
  ]) for (const p of ['P01', 'P02', 'P03']) assert.equal(code(s, p), 'address_reversed');
  for (const s of [
    '계약자 또는 보험수익자가 회사에 알린 최종의 주소 또는 연락처로 회사가 알린 사항은 도달한 것으로 봅니다.',
    '회사에 마지막으로 알린 주소로 보낸 통지는 도달한 것으로 봅니다.',
    '주소가 바뀌면 지체없이 회사에 알려야 합니다.',
    '회사가 알고 있는 최종 주소로 통지합니다.',
  ]) assert.equal(code(s, 'P03'), null);
});
test('두 번 다 뒤집히면 바른 주체로 안내', async () => {
  const rev = out('회사가 마지막으로 알린 주소로 통지합니다.');
  const g = await guardAnswer(res(rev), { ...ctx, productId: 'P03' }, async () => res(rev));
  assert.equal(g.action, 'held');
  assert.equal(findConflict(g.result.output, ctx.question, 'P03'), null);
});
