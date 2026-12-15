import { Output, generateText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogle } from '@ai-sdk/google';
import { z } from 'zod';
import { ACTIVE_SYSTEM_PROMPT } from './prompt';
import { VERDICTS, type Judgement } from './judgement';
import { callWithRetryOnTimeout, FIRST_ATTEMPT_TIMEOUT_MS, TOTAL_TIMEOUT_MS } from './llm-retry';
import { llmProvider, llmModelName, llmReasoningEffort, type ReasoningEffort } from './model-config';

const statusEnum = z.enum(['success', 'partial', 'need_info', 'no_data', 'unverified', 'out_of_scope']);
const scopeReasonEnum = z.enum(['other_product', 'recommendation', 'comparison', 'underwriting', 'non_insurance']);

/**
 * 모델 출력 형식 (GL-1.2 3장 '출력' + 2-3 판단용 필드)
 * 구조화 출력은 필드 순서대로 만들어지므로 판단용 필드(target → checks → verdict)를 맨 앞에 둔다.
 * appliedProduct와 근거의 조항 정보는 모델이 쓴 값을 쓰지 않고 코드가 다시 채운다(2-4).
 */
export const modelOutputSchema = z.object({
  target: z
    .string()
    .nullable()
    .describe('질문이 묻는 담보 이름([조항]에 적힌 이름 그대로). 하나로 정할 수 없거나 보험금 질문이 아니면 null'),
  checks: z
    .array(
      z.object({
        point: z.string().describe('결론을 내려면 확인해야 하는 점 하나'),
        clauseId: z.string().nullable().describe('그 점을 정한 조항 ID. 조항에 없으면 null'),
        rule: z.string().describe('그 조항의 해당 규정을 원문 표현으로 짧게. 조항에 없으면 "조항에 없음"'),
        result: z.enum(['예', '아니오', '조항에 없음']),
      })
    )
    .describe('최대 4개. 판단 순서대로. need_info·out_of_scope면 빈 배열 []'),
  verdict: z.enum(VERDICTS).describe('checks로 정한 결론. 지급 여부를 묻는 질문이 아니면 "판단 질문 아님"'),
  relatedSentenceIds: z
    .array(z.number().int())
    .describe('설계사가 함께 확인해야 하는 [조항] 문장의 S번호(숫자만). 관련 없는 문장은 넣지 않는다. need_info·out_of_scope·no_data면 []'),
  status: statusEnum,
  scopeReason: scopeReasonEnum.nullable(),
  appliedProduct: z.object({ id: z.string(), name: z.string(), baseDate: z.string() }).nullable(),
  info: z.string().nullable(),
  conditions: z.string(),
  evidence: z.array(z.object({ clauseId: z.string(), quote: z.string() })),
  unverified: z.string(),
});

export type RawModelOutput = z.infer<typeof modelOutputSchema>;

/** 화면 응답에 쓰는 칸. 빈 문자열은 null로 바꾼다(U6: 없으면 null). */
export interface ModelOutput {
  status: z.infer<typeof statusEnum>;
  scopeReason: z.infer<typeof scopeReasonEnum> | null;
  info: string | null;
  conditions: string | null;
  unverified: string | null;
  evidence: { clauseId: string; quote: string }[];
  relatedSentenceIds: number[];
}

export interface CallLlmResult {
  output: ModelOutput;
  judgement: Judgement;
  latencyMs: number;
  /** 모델 호출 횟수. 2면 첫 호출이 멈춰 다시 부른 것 */
  attempts: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  reasoningEffort: ReasoningEffort | null;
  sdkWarnings: string[];
  provider: string;
  model: string;
}

const emptyToNull = (v: string | null | undefined) => (v && v.trim() ? v : null);

export function splitModelOutput(raw: Omit<RawModelOutput, 'relatedSentenceIds'> & { relatedSentenceIds?: number[] }): { output: ModelOutput; judgement: Judgement } {
  const { target, checks, verdict, status, scopeReason, info, conditions, evidence, unverified } = raw;
  const relatedSentenceIds = (raw as { relatedSentenceIds?: number[] }).relatedSentenceIds ?? [];
  // R4: 모델이 quote에 [S번호] 표시를 옮겨 오면 지운다(원문 대조 전)
  const cleanEvidence = evidence.map((e) => ({ ...e, quote: e.quote.replace(/\[S\d+\]\s*/g, '') }));
  return {
    output: {
      status,
      scopeReason,
      info: emptyToNull(info),
      conditions: emptyToNull(conditions),
      unverified: emptyToNull(unverified),
      evidence: cleanEvidence,
      relatedSentenceIds,
    },
    judgement: { target, checks, verdict },
  };
}

export async function callLlm(userPrompt: string, totalMs = TOTAL_TIMEOUT_MS, outer?: AbortSignal): Promise<CallLlmResult> {
  const providerName = llmProvider();
  const modelName = llmModelName();
  // OpenAI 추론 단계: none일 때만 temperature 0을 보낸다(다른 단계는 temperature를 받지 않음)
  const reasoningEffort: ReasoningEffort | null = providerName === 'openai' ? llmReasoningEffort() : null;
  const sendTemperature = reasoningEffort === null || reasoningEffort === 'none';

  let model;
  if (providerName === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      const err = new Error('OPENAI_API_KEY environment variable is required');
      err.name = 'MissingApiKeyError';
      throw err;
    }
    const openai = createOpenAI({ apiKey });
    model = openai(modelName);
  } else if (providerName === 'google' || providerName === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      const err = new Error('GEMINI_API_KEY environment variable is required');
      err.name = 'MissingApiKeyError';
      throw err;
    }
    const google = createGoogle({ apiKey });
    model = google(modelName);
  } else {
    throw new Error(`Unsupported LLM_PROVIDER: ${providerName}`);
  }

  const startTime = Date.now();
  const { result, attempts } = await callWithRetryOnTimeout((abortSignal) => generateText({
    model,
    system: ACTIVE_SYSTEM_PROMPT,
    prompt: userPrompt,
    output: Output.object({
      schema: modelOutputSchema,
    }),
    ...(sendTemperature ? { temperature: 0 } : {}),
    // 추론을 켜면 SDK가 추론 요약(detailed)을 기본으로 요청하므로 끈다(화면에 쓰지 않고 시간만 늘어남)
    ...(reasoningEffort
      ? { providerOptions: { openai: { reasoningEffort, ...(reasoningEffort !== 'none' ? { reasoningSummary: null } : {}) } } }
      : {}),
    maxRetries: 0,
    abortSignal,
  }), FIRST_ATTEMPT_TIMEOUT_MS, totalMs, outer);

  const latencyMs = Date.now() - startTime;
  const usage = result.usage as {
    inputTokens?: number;
    outputTokens?: number;
    promptTokens?: number;
    completionTokens?: number;
    cachedInputTokens?: number;
    reasoningTokens?: number;
    inputTokenDetails?: { cacheReadTokens?: number };
    outputTokenDetails?: { reasoningTokens?: number };
  } | undefined;
  const inputTokens = usage?.inputTokens ?? usage?.promptTokens ?? 0;
  const outputTokens = usage?.outputTokens ?? usage?.completionTokens ?? 0;
  const cachedInputTokens = usage?.inputTokenDetails?.cacheReadTokens ?? usage?.cachedInputTokens ?? 0;
  const reasoningTokens = usage?.outputTokenDetails?.reasoningTokens ?? usage?.reasoningTokens ?? 0;
  // SDK가 지원하지 않는 설정을 빼면 경고를 남긴다(예: temperature). 기록용
  const sdkWarnings = (result.warnings ?? []).map((w) => JSON.stringify(w).slice(0, 200));
  const { output, judgement } = splitModelOutput(result.output);

  return {
    output,
    judgement,
    latencyMs,
    attempts,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningTokens,
    reasoningEffort,
    sdkWarnings,
    provider: providerName,
    model: modelName,
  };
}
