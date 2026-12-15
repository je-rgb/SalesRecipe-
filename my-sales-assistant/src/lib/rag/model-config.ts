/**
 * 답변 모델 설정 (2026-12-08 백엔드 결정: gpt-4.1-mini 지원 종료(2027-01-14)에 따라 gpt-6-luna로 교체)
 * 값은 요청마다 환경 변수를 읽고, 없으면 아래 기본값을 쓴다.
 * - LLM_PROVIDER: openai(기본) | google
 * - LLM_MODEL: 기본 gpt-6-luna
 * - LLM_REASONING_EFFORT: 추론 단계. 기본 low(2026-12-13 none에서 변경: 답을 보류하거나 되물어야 하는 질문을 더 잘 가림)
 *   none일 때만 temperature 0을 보낸다. 다른 단계에서는 OpenAI가 temperature를 받지 않는다.
 */

export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
export const DEFAULT_GOOGLE_MODEL = 'gemini-3.5-flash';

export const REASONING_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = 'low';

export function llmProvider(): string {
  return (process.env.LLM_PROVIDER || 'openai').toLowerCase();
}

export function llmModelName(): string {
  return process.env.LLM_MODEL || (llmProvider() === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_GOOGLE_MODEL);
}

export function llmReasoningEffort(): ReasoningEffort {
  const v = (process.env.LLM_REASONING_EFFORT || '').toLowerCase();
  return (REASONING_EFFORTS as readonly string[]).includes(v) ? (v as ReasoningEffort) : DEFAULT_REASONING_EFFORT;
}
