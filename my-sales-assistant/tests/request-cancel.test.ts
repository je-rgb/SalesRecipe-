// 중단·시간 제한·로그 규칙(외부 호출 없음). 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/answer/route';
import { restoreEmptyDirs } from '@/lib/rag/pg-client';
import { removedForLog, verifyQuotes } from '@/lib/rag/quote-verifier';

test('검색 중에 중단하면 임베딩을 끊고 답변 모델을 부르지 않음', async (t) => {
  process.env.GEMINI_API_KEY = 'test';
  const calls: string[] = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', (url: unknown, init?: RequestInit) => {
    calls.push(String(url));
    return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  });
  const user = new AbortController();
  const req = new NextRequest('http://localhost/api/answer', {
    method: 'POST',
    signal: user.signal,
    body: JSON.stringify({ consultProductId: 'P01', question: '암 보장은 언제부터 시작되나요?' }),
  });
  setTimeout(() => user.abort(), 50);
  const body = await (await POST(req)).json();
  assert.equal(body.meta.error.code, 'client_canceled');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /embed/i);
});

test('지운 인용문은 로그에 글자 수만 남김', () => {
  const quote = '원문에 없는 인용문 예시입니다';
  const { removed } = verifyQuotes([{ clauseId: 'P01-C001', quote }], 'success');
  assert.deepEqual(removedForLog(removed), [{ clauseId: 'P01-C001', why: 'not_in_text', quoteLength: quote.length }]);
});

test('검색 DB의 빠진 빈 폴더를 채우고, 아직 없는 DB는 건드리지 않음', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pglite-'));
  restoreEmptyDirs(dir);
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.writeFileSync(path.join(dir, 'PG_VERSION'), '18');
  restoreEmptyDirs(dir);
  assert.ok(fs.existsSync(path.join(dir, 'pg_wal', 'archive_status')));
  fs.rmSync(dir, { recursive: true });
});
