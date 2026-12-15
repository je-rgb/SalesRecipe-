// 후보 19 시간 초과 재호출. 실행: node --import tsx --test tests/llm-retry.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callWithRetryOnTimeout } from '@/lib/rag/llm-retry';

const hang = (signal: AbortSignal) =>
  new Promise<string>((_, rej) => signal.addEventListener('abort', () => rej(signal.reason)));

test('제때 오면 한 번만 부름', async () => {
  let n = 0;
  assert.deepEqual(await callWithRetryOnTimeout(async () => { n++; return 'ok'; }, 30, 90), { result: 'ok', attempts: 1 });
  assert.equal(n, 1);
});
test('첫 호출이 멈추면 끊고 한 번 더 부름', async () => {
  let n = 0;
  assert.deepEqual(await callWithRetryOnTimeout((s) => (++n === 1 ? hang(s) : Promise.resolve('ok')), 30, 90), { result: 'ok', attempts: 2 });
});
test('두 번 다 멈추면 전체 한도에서 AbortError', async () => {
  let n = 0;
  const t = Date.now();
  await assert.rejects(callWithRetryOnTimeout((s) => { n++; return hang(s); }, 30, 90), { name: 'AbortError' });
  assert.equal(n, 2);
  assert.ok(Date.now() - t < 400);
});
test('시간 초과가 아닌 오류는 다시 부르지 않음', async () => {
  let n = 0;
  await assert.rejects(callWithRetryOnTimeout(async () => { n++; throw new Error('401'); }, 30, 90), /401/);
  assert.equal(n, 1);
});
test('사용자가 중단하면 바로 끊고 다시 부르지 않음', async () => {
  let n = 0;
  const user = new AbortController();
  setTimeout(() => user.abort(), 10);
  await assert.rejects(callWithRetryOnTimeout((s) => { n++; return hang(s); }, 500, 900, user.signal));
  assert.equal(n, 1);
  await assert.rejects(callWithRetryOnTimeout(async () => { n++; return 'ok'; }, 500, 900, user.signal));
  assert.equal(n, 1);
});
