import { llmModelName, llmProvider } from './model-config';

export type LogStage =
  | 'system'
  | 'target_resolution'
  | 'precheck'
  | 'embedding'
  | 'retrieval'
  | 'llm'
  | 'quote_check'
  | 'response';

export interface LogRecordInput {
  time?: string;
  requestId: string;
  event: string;
  stage?: LogStage;
  provider?: string;
  model?: string;
  latencyMs?: number;
  ok?: boolean;
  [key: string]: unknown;
}

/**
 * B8 규칙에 따라 단일행 JSON으로 콘솔에 로그 출력
 * 모든 줄에 time, requestId, event, stage, provider, model, latencyMs, ok가 포함됨
 * 질문 문장, 답변 내용, 조항 원문, API 키는 절대 남기지 않음
 */
export function logEvent(record: LogRecordInput): void {
  const provider =
    record.provider || process.env.LLM_PROVIDER || 'openai';
  const model = record.model || llmModelName();

  const safeRecord: Record<string, unknown> = {
    ...record,
    time: record.time || new Date().toISOString(),
    stage: record.stage || 'system',
    provider,
    model,
    latencyMs: record.latencyMs ?? 0,
    ok: record.ok ?? true,
  };

  // 민감 데이터 필터링 (B8 보안 안전망)
  delete safeRecord['question'];
  delete safeRecord['answer'];
  delete safeRecord['text'];
  delete safeRecord['quote'];
  delete safeRecord['apiKey'];
  delete safeRecord['key'];

  console.log(JSON.stringify(safeRecord));
}

let serverStartedLogged = false;

export function logServerStartedOnce(config?: {
  port?: number | string;
}): void {
  if (serverStartedLogged) return;
  serverStartedLogged = true;

  const provider = llmProvider();
  const model = llmModelName();

  logEvent({
    time: new Date().toISOString(),
    requestId: 'init',
    event: 'server_started',
    stage: 'system',
    provider,
    model,
    latencyMs: 0,
    ok: true,
    embeddingModel: 'gemini-embedding-2',
    port: config?.port || process.env.PORT || 3000,
    apiKeyStatus: {
      openai: process.env.OPENAI_API_KEY ? 'set' : 'missing',
      gemini: process.env.GEMINI_API_KEY ? 'set' : 'missing',
    },
  });
}
