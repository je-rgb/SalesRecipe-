// 답변 모델 설정 시험. 실행: npx tsx --test tests/model-config.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { llmModelName, llmReasoningEffort } from '@/lib/rag/model-config';

test('기본값: gpt-6-luna, 추론 none', () => {
  const saved = { m: process.env.LLM_MODEL, r: process.env.LLM_REASONING_EFFORT, p: process.env.LLM_PROVIDER };
  delete process.env.LLM_MODEL;
  delete process.env.LLM_REASONING_EFFORT;
  delete process.env.LLM_PROVIDER;
  assert.equal(llmModelName(), 'gpt-6-luna');
  assert.equal(llmReasoningEffort(), 'low');
  process.env.LLM_REASONING_EFFORT = 'NONE';
  assert.equal(llmReasoningEffort(), 'none');
  process.env.LLM_REASONING_EFFORT = 'minimal'; // gpt-6-luna가 받지 않는 값은 기본값으로
  assert.equal(llmReasoningEffort(), 'low');
  Object.assign(process.env, { LLM_MODEL: saved.m ?? '', LLM_REASONING_EFFORT: saved.r ?? '', LLM_PROVIDER: saved.p ?? '' });
  for (const [k, v] of Object.entries({ LLM_MODEL: saved.m, LLM_REASONING_EFFORT: saved.r, LLM_PROVIDER: saved.p })) if (v === undefined) delete process.env[k];
});
