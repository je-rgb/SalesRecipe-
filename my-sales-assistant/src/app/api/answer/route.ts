import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import type { AnswerResponse, ScopeReason } from '@/types/sales';
import { logServerStartedOnce, logEvent } from '@/lib/rag/logger';
import { checkAndIncrementRateLimit, DAILY_REQUEST_LIMIT } from '@/lib/rag/rate-limiter';
import { resolveTargetProduct, isUnderwritingQuestion, checkProductScope } from '@/lib/rag/target-resolver';
import { precheckStatus } from '@/lib/rag/status-precheck';
import { retrieveClauses, RetrievedClauseItem, TARGET_DISTINCT_CLAUSES } from '@/lib/rag/retriever';
import { companionsToShow, issueClauses } from '@/lib/rag/issue-clauses';
import { formatPromptContext, ACTIVE_GUIDELINE, buildSentenceIndex } from '@/lib/rag/prompt';
import type { MustCheckItem, RelatedTextItem } from '@/types/sales';
import { buildDateFacts } from '@/lib/rag/date-calc';
import { buildRenewalFacts } from '@/lib/rag/renewal-calc';
import { buildClassFacts } from '@/lib/rag/cancer-class';
import { buildCoverageTerms } from '@/lib/rag/coverage-terms';
import { checkConclusion } from '@/lib/rag/judgement';
import { llmModelName, llmProvider } from '@/lib/rag/model-config';
import { callLlm } from '@/lib/rag/llm';
import { guardAnswer, type GuardResult } from '@/lib/rag/answer-guard';
import { EMBEDDING_TIMEOUT_MS, TOTAL_TIMEOUT_MS } from '@/lib/rag/llm-retry';
import { buildQuestionNotes } from '@/lib/rag/question-notes';
import { buildTableNotes, buildWordingNotes } from '@/lib/rag/table-notes';
import { verifyQuotes, collectPassedClauseIds, removedForLog } from '@/lib/rag/quote-verifier';
import { moreClauseIds } from '@/lib/evidence-view';
import { ageRuleQuote, classRuleQuote, sharedSentenceQuotes } from '@/lib/rag/quote-supplement';
import { isAbsenceClaim, ABSENCE_NO_DATA_INFO } from '@/lib/rag/absence-guard';
import { resolveSampleAnswer } from '@/lib/db';

export interface AnswerResponseWithMeta extends AnswerResponse {
  meta: {
    requestId: string;
    provider?: string;
    model?: string;
    latencyMs?: number;
    totalLatencyMs: number;
    inputTokens?: number;
    cachedInputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    reasoningEffort?: string | null;
    retrievedClauses: string[];
    guideline?: string;
    codeBlocks?: string[];
    retrievalScores?: number[];
    precheck?: string;
    relatedSentenceIds?: number[];
    relatedInvalidIds?: number[];
    /** 코드가 채운 인용 수(후보 20) */
    supplementedQuotes?: number;
    /** 위험한 답 재검사에 걸렸을 때만(후보 22) */
    answerGuard?: { conflict: string; action: string };
    /** 모델 호출 횟수(후보 19) */
    attempts?: number;
    stageLatencyMs?: {
      target_resolution?: number;
      embedding?: number;
      retrieval?: number;
      llm?: number;
      quote_check?: number;
      [key: string]: number | undefined;
    };
    error?: {
      stage: string;
      httpStatus: number;
      code: string;
    };
  };
}

// 서버 기동 시 1회 로그
logServerStartedOnce();

/**
 * 코드가 먼저 정한 응답(모델 호출 없음): 상품 범위·상태 사전 판정(GL-1.2 2-1)
 * appliedProduct는 no_data일 때만 채우고, 나머지 칸은 비운다.
 */
function codeDecidedResponse(args: {
  requestId: string;
  startTime: number;
  status: 'out_of_scope' | 'no_data' | 'need_info';
  scopeReason?: ScopeReason | null;
  appliedProduct?: AnswerResponse['appliedProduct'];
  info?: string | null;
  rule: string;
  stageLatencyMs: AnswerResponseWithMeta['meta']['stageLatencyMs'];
}) {
  const totalLatencyMs = Date.now() - args.startTime;
  logEvent({
    event: 'prechecked',
    requestId: args.requestId,
    stage: 'precheck',
    latencyMs: 0,
    ok: true,
    status: args.status,
    rule: args.rule,
  });
  logEvent({
    event: 'response_sent',
    requestId: args.requestId,
    stage: 'response',
    latencyMs: totalLatencyMs,
    ok: true,
    status: args.status,
    totalLatencyMs,
  });
  return NextResponse.json<AnswerResponseWithMeta>({
    status: args.status,
    scopeReason: args.scopeReason ?? null,
    appliedProduct: args.appliedProduct ?? null,
    info: args.info ?? null,
    conditions: null,
    evidence: [],
    unverified: null,
    meta: {
      requestId: args.requestId,
      provider: llmProvider(),
      model: llmModelName(),
      latencyMs: 0,
      totalLatencyMs,
      inputTokens: 0,
      outputTokens: 0,
      retrievedClauses: [],
      precheck: args.rule,
      stageLatencyMs: args.stageLatencyMs,
    },
  });
}

/** 사용자가 [중단]을 눌러 연결이 끊긴 요청. 받는 쪽이 없으므로 남은 처리를 멈추고 기록만 남긴다 */
function canceledResponse(requestId: string, startTime: number, stage: 'embedding' | 'llm') {
  const totalLatencyMs = Date.now() - startTime;
  logEvent({ event: 'request_canceled', requestId, stage, latencyMs: totalLatencyMs, ok: false, errorCode: 'client_canceled' });
  return NextResponse.json<AnswerResponseWithMeta>(
    {
      status: 'error',
      scopeReason: null,
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        totalLatencyMs,
        retrievedClauses: [],
        error: { stage, httpStatus: 499, code: 'client_canceled' },
      },
    },
    { status: 499 }
  );
}

const answerRequestSchema = z.object({
  consultProductId: z.string().min(1, '상담 상품 ID가 필요합니다.'),
  lastProductId: z.string().nullable().optional(),
  question: z.string().min(1, '질문 내용이 필요합니다.'),
});

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  const requestId = randomUUID();

  // 1. 요청 파싱 및 Zod 검증 (U6 요청 검증)
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: false,
      status: 'error',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>(
      {
        status: 'error',
        scopeReason: null,
        appliedProduct: null,
        info: null,
        conditions: null,
        evidence: [],
        unverified: null,
        meta: {
          requestId,
          provider: llmProvider(),
          model: llmModelName(),
          latencyMs: 0,
          totalLatencyMs,
          inputTokens: 0,
          outputTokens: 0,
          retrievedClauses: [],
          stageLatencyMs: {},
          error: {
            stage: 'request_validation',
            httpStatus: 400,
            code: 'invalid_json',
          },
        },
      },
      { status: 400 }
    );
  }

  const parsed = answerRequestSchema.safeParse(body);
  if (!parsed.success) {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: false,
      status: 'error',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>(
      {
        status: 'error',
        scopeReason: null,
        appliedProduct: null,
        info: null,
        conditions: null,
        evidence: [],
        unverified: null,
        meta: {
          requestId,
          provider: llmProvider(),
          model: llmModelName(),
          latencyMs: 0,
          totalLatencyMs,
          inputTokens: 0,
          outputTokens: 0,
          retrievedClauses: [],
          stageLatencyMs: {},
          error: {
            stage: 'request_validation',
            httpStatus: 400,
            code: 'invalid_request',
          },
        },
      },
      { status: 400 }
    );
  }

  const { consultProductId, lastProductId, question } = parsed.data;

  logEvent({
    event: 'request_received',
    requestId,
    stage: 'system',
    latencyMs: 0,
    ok: true,
    consultProductId,
    lastProductId: lastProductId || undefined,
  });

  // 2. 하루 요청 상한 점검 (DAILY_REQUEST_LIMIT = 500)
  const rateLimit = checkAndIncrementRateLimit();
  if (!rateLimit.allowed) {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'daily_limit_exceeded',
      requestId,
      stage: 'system',
      latencyMs: 0,
      ok: false,
      currentCount: rateLimit.count,
      limit: DAILY_REQUEST_LIMIT,
      statusCode: 429,
    });
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: false,
      status: 'error',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'error',
      scopeReason: null,
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmProvider(),
        model: llmModelName(),
        latencyMs: 0,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: [],
        stageLatencyMs: {},
        error: {
          stage: 'rate_limit',
          httpStatus: 429,
          code: 'daily_limit_exceeded',
        },
      },
    });
  }

  // 2-1. ANSWER_MODE === 'sample' 분기 처리
  if (process.env.ANSWER_MODE === 'sample') {
    const sampleRes = resolveSampleAnswer({
      consultProductId,
      lastProductId: lastProductId ?? null,
      question,
    });

    const verifyResult = verifyQuotes(sampleRes.evidence, sampleRes.status);
    const finalStatus = verifyResult.status as Exclude<AnswerResponse['status'], 'canceled'>;
    const isApplied = ['success', 'partial', 'unverified', 'no_data'].includes(finalStatus);
    const appliedProduct = isApplied ? sampleRes.appliedProduct : null;
    const totalLatencyMs = Date.now() - startTime;

    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: finalStatus,
      totalLatencyMs,
    });

    return NextResponse.json<AnswerResponseWithMeta>({
      status: finalStatus,
      scopeReason: sampleRes.scopeReason,
      appliedProduct,
      info: sampleRes.info,
      conditions: sampleRes.conditions,
      evidence: verifyResult.evidence,
      unverified: sampleRes.unverified,
      meta: {
        requestId,
        provider: 'sample',
        model: 'sample',
        latencyMs: 0,
        totalLatencyMs,
        retrievedClauses: verifyResult.evidence.map((e) => e.clauseId),
      },
    });
  }

  const tResolutionStart = Date.now();

  // 3. 대상 상품 = 상담 상품 (GL-1.2: 선택한 상품만 답한다. 다른 상품 질문은 3-2에서 범위 밖)
  const targetResolution = resolveTargetProduct(consultProductId);
  const resolutionMs = Date.now() - tResolutionStart;

  logEvent({
    event: 'target_resolved',
    requestId,
    stage: 'target_resolution',
    latencyMs: resolutionMs,
    ok: true,
    resolvedProductId: targetResolution.product?.id || null,
    rule: targetResolution.reason || 'consult',
  });

  // 3-1. 범위 사전 확인: 가입 심사 / 인수 질의 사전 차단 (1장 3단계)
  if (isUnderwritingQuestion(question)) {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'out_of_scope',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'out_of_scope',
      scopeReason: 'underwriting',
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmProvider(),
        model: llmModelName(),
        latencyMs: 0,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: [],
        stageLatencyMs: {
          target_resolution: resolutionMs,
        },
      },
    });
  }

  // 3-2. 상품 범위 (GL-1.2 2-1 규칙 0): 다른 상품·비교 질문은 모델 호출 없이 out_of_scope
  const productScope = checkProductScope(question, consultProductId, lastProductId || null);
  if (productScope) {
    return codeDecidedResponse({
      requestId,
      startTime,
      status: 'out_of_scope',
      scopeReason: productScope.scopeReason,
      rule: productScope.rule,
      stageLatencyMs: { target_resolution: resolutionMs },
    });
  }

  const targetProduct = targetResolution.product;
  if (!targetProduct) {
    // 상품을 찾을 수 없는 경우: U6 scopeReason(other_product) 적용
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'out_of_scope',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'out_of_scope',
      scopeReason: 'other_product',
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmProvider(),
        model: llmModelName(),
        latencyMs: 0,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: [],
        stageLatencyMs: {
          target_resolution: resolutionMs,
        },
      },
    });
  }

  // 3-3. 상태 사전 판정 (GL-1.2 2-1 규칙 1·2): 자료에 없는 정보 → no_data, 담보 지시어만 → need_info
  const statusPrecheck = precheckStatus(question, targetProduct.id);
  if (statusPrecheck) {
    return codeDecidedResponse({
      requestId,
      startTime,
      status: statusPrecheck.status,
      appliedProduct:
        statusPrecheck.status === 'no_data'
          ? { id: targetProduct.id, name: targetProduct.name, baseDate: targetProduct.baseDate }
          : null,
      info: statusPrecheck.info,
      rule: statusPrecheck.rule,
      stageLatencyMs: { target_resolution: resolutionMs },
    });
  }

  // 4. 대상 상품 약관 조항 검색 (k=TARGET_DISTINCT_CLAUSES distinct clauses, 현재 10)
  const embeddingTimeout = AbortSignal.timeout(EMBEDDING_TIMEOUT_MS);
  let retrievalResult: {
    chunks: RetrievedClauseItem[];
    retrievedClauses: string[];
    embeddingLatencyMs: number;
    retrievalLatencyMs: number;
  };
  try {
    retrievalResult = await retrieveClauses(
      question,
      targetProduct.id,
      TARGET_DISTINCT_CLAUSES,
      requestId,
      AbortSignal.any([req.signal, embeddingTimeout])
    );
  } catch (err: unknown) {
    if (req.signal.aborted) return canceledResponse(requestId, startTime, 'embedding');
    const totalLatencyMs = Date.now() - startTime;
    const isKeyError =
      !process.env.GEMINI_API_KEY ||
      (err as Error)?.name === 'MissingApiKeyError' ||
      (err as Error)?.message?.includes('GEMINI_API_KEY') ||
      (err as Error)?.message?.includes('API_KEY');
    const isTimeout = embeddingTimeout.aborted;
    const errorCode = isKeyError ? 'missing_api_key' : isTimeout ? 'embedding_timeout' : 'embedding_failed';
    const httpStatus = isTimeout ? 504 : 500;
    const embedLatency = Date.now() - tResolutionStart - resolutionMs;

    logEvent({
      event: 'embedding_failed',
      requestId,
      stage: 'embedding',
      latencyMs: embedLatency > 0 ? embedLatency : 0,
      ok: false,
      provider: 'google',
      model: 'gemini-embedding-2',
      errorCode,
      statusCode: httpStatus,
    });
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: false,
      status: 'error',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'error',
      scopeReason: null,
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: 'google',
        model: 'gemini-embedding-2',
        latencyMs: 0,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: [],
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: embedLatency > 0 ? embedLatency : 0,
        },
        error: {
          stage: 'embedding',
          httpStatus,
          code: errorCode,
        },
      },
    });
  }

  // 검색 결과가 0개면 모델을 부르지 않고 no_data 반환
  if (retrievalResult.chunks.length === 0) {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'no_data',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'no_data',
      scopeReason: null,
      appliedProduct: {
        id: targetProduct.id,
        name: targetProduct.name,
        baseDate: targetProduct.baseDate,
      },
      info: '이 상품의 등록 자료(약관·상품요약서)에서 관련 내용을 찾지 못했습니다.',
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmProvider(),
        model: llmModelName(),
        latencyMs: 0,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: [],
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: retrievalResult.embeddingLatencyMs,
          retrieval: retrievalResult.retrievalLatencyMs,
        },
      },
    });
  }

  // 쟁점 조항 붙이기(알릴 의무 위반·부활·정의·짝 조항): 검색에 없던 조항을 검색 결과 뒤에 더한다
  const issueAdded = issueClauses(question, targetProduct.id, retrievalResult.chunks.map((c) => c.clauseId));
  if (issueAdded.length) {
    retrievalResult.chunks.push(...issueAdded);
    logEvent({ event: 'issue_clauses', requestId, stage: 'retrieval', latencyMs: 0, ok: true, added: issueAdded.map((c) => c.clauseId) });
  }
  const metaRetrievedClauses = retrievalResult.chunks.map((c) => c.clauseId);
  const metaRetrievalScores = retrievalResult.chunks.map((c) => c.score);

  // 5. 프롬프트 구성 및 모델 호출
  // GL-1.2 2-2: 질문에 날짜·기간이 있으면 코드가 계산한 블록을 [질문] 뒤에 붙인다
  const dateBlock = buildDateFacts(question);
  const renewalBlock = buildRenewalFacts(question);
  // 상품별 암 분류 판정(병명이 있을 때)과 담보별 보장개시·감액 표(감액·기간·병명 질문일 때)
  const classBlock = buildClassFacts(question, targetProduct.id);
  const termsBlock = buildCoverageTerms(question, targetProduct.id, !!dateBlock);
  const tableNotes = buildTableNotes(metaRetrievedClauses);
  const wordingNotes = buildWordingNotes(metaRetrievedClauses);
  const questionNotes = buildQuestionNotes(question, targetProduct.id, metaRetrievedClauses, !!classBlock);
  const codeBlocks = [dateBlock ? 'date' : null, renewalBlock ? 'renewal' : null, classBlock ? 'class' : null, termsBlock ? 'terms' : null, tableNotes ? 'table' : null, wordingNotes ? 'wording' : null, questionNotes ? 'note' : null].filter(
    (b): b is string => !!b
  );
  const userPrompt = formatPromptContext(targetProduct, retrievalResult.chunks, question, [
    dateBlock,
    renewalBlock,
    classBlock,
    termsBlock,
    tableNotes,
    wordingNotes,
    questionNotes,
  ]);
  let llmResult: Awaited<ReturnType<typeof callLlm>>;
  let guard: GuardResult;
  const tLlmStart = Date.now();
  // 전체 30초는 요청을 받은 때부터 센다(검색에 쓴 시간 포함)
  const remainingMs = () => TOTAL_TIMEOUT_MS - (Date.now() - startTime);

  try {
    // 후보 22: 감액 조건·보장개시일과 어긋난 답은 한 번 다시 묻고, 그래도 어긋나면 단정하지 않는다
    const firstResult = await callLlm(userPrompt, remainingMs(), req.signal);
    guard = await guardAnswer(
      firstResult,
      { question, productId: targetProduct.id, userPrompt, remainingMs: remainingMs() },
      (prompt, totalMs) => callLlm(prompt, totalMs, req.signal)
    );
    if (req.signal.aborted) return canceledResponse(requestId, startTime, 'llm');
    llmResult = guard.result;
    if (guard.conflict) {
      logEvent({ event: 'answer_guard', requestId, stage: 'llm', latencyMs: 0, ok: true, conflict: guard.conflict, action: guard.action });
    }
    logEvent({
      event: 'llm_done',
      requestId,
      stage: 'llm',
      latencyMs: llmResult.latencyMs,
      attempts: llmResult.attempts,
      ok: true,
      provider: llmResult.provider,
      model: llmResult.model,
      inputTokens: llmResult.inputTokens,
      cachedInputTokens: llmResult.cachedInputTokens,
      outputTokens: llmResult.outputTokens,
      reasoningTokens: llmResult.reasoningTokens,
      reasoningEffort: llmResult.reasoningEffort,
      sdkWarnings: llmResult.sdkWarnings.length ? llmResult.sdkWarnings : undefined,
    });
    // GL-1.2 2-3: 판단용 필드는 화면 응답에 넣지 않고 기록에만 남긴다(질문·답 문장은 남기지 않음)
    logEvent({
      event: 'judgement',
      requestId,
      stage: 'llm',
      latencyMs: 0,
      ok: true,
      verdict: llmResult.judgement.verdict,
      checkCount: llmResult.judgement.checks.length,
      mismatch: checkConclusion(llmResult.judgement.verdict, llmResult.output.info, llmResult.output.status),
    });
  } catch (err: unknown) {
    if (req.signal.aborted) return canceledResponse(requestId, startTime, 'llm');
    const totalLatencyMs = Date.now() - startTime;
    const llmMs = Date.now() - tLlmStart;
    const isTimeout =
      (err as Error)?.name === 'AbortError' ||
      (err as Error)?.name === 'TimeoutError' ||
      totalLatencyMs >= TOTAL_TIMEOUT_MS;
    const isKeyError =
      !process.env.OPENAI_API_KEY ||
      (err as Error)?.name === 'MissingApiKeyError' ||
      (err as Error)?.message?.includes('OPENAI_API_KEY') ||
      (err as Error)?.message?.includes('API_KEY');

    let errorCode = 'llm_failed';
    let httpStatus = 500;
    if (isTimeout) {
      errorCode = 'timeout_30s_exceeded';
      httpStatus = 504;
    } else if (isKeyError) {
      errorCode = 'missing_api_key';
      httpStatus = 500;
    }

    logEvent({
      event: 'llm_failed',
      requestId,
      stage: 'llm',
      latencyMs: llmMs,
      ok: false,
      provider: llmProvider(),
      model: llmModelName(),
      errorCode,
      statusCode: httpStatus,
    });
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: false,
      status: 'error',
      totalLatencyMs,
    });
    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'error',
      scopeReason: null,
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmProvider(),
        model: llmModelName(),
        latencyMs: llmMs,
        totalLatencyMs,
        inputTokens: 0,
        outputTokens: 0,
        retrievedClauses: metaRetrievedClauses,
        retrievalScores: metaRetrievalScores,
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: retrievalResult.embeddingLatencyMs,
          retrieval: retrievalResult.retrievalLatencyMs,
          llm: llmMs,
        },
        error: {
          stage: 'llm',
          httpStatus,
          code: errorCode,
        },
      },
    });
  }
  const llmMs = Date.now() - tLlmStart;

  // 6. out_of_scope 응답 처리 (요구사항 3: info·conditions·unverified·appliedProduct는 null, evidence는 [])
  if (llmResult.output.status === 'out_of_scope') {
    const totalLatencyMs = Date.now() - startTime;
    const validScopeReason: ScopeReason =
      llmResult.output.scopeReason || 'other_product';

    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'out_of_scope',
      totalLatencyMs,
    });

    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'out_of_scope',
      scopeReason: validScopeReason,
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmResult.provider,
        model: llmResult.model,
        latencyMs: llmResult.latencyMs,
        totalLatencyMs,
        inputTokens: llmResult.inputTokens,
        cachedInputTokens: llmResult.cachedInputTokens,
        outputTokens: llmResult.outputTokens,
        reasoningTokens: llmResult.reasoningTokens,
        reasoningEffort: llmResult.reasoningEffort,
        retrievedClauses: metaRetrievedClauses,
        guideline: ACTIVE_GUIDELINE,
        codeBlocks,
        retrievalScores: metaRetrievalScores,
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: retrievalResult.embeddingLatencyMs,
          retrieval: retrievalResult.retrievalLatencyMs,
          llm: llmMs,
        },
      },
    });
  }

  // 6-1. need_info 응답 처리 (요구사항: evidence [], appliedProduct null, conditions/unverified null)
  if (llmResult.output.status === 'need_info') {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'need_info',
      totalLatencyMs,
    });

    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'need_info',
      scopeReason: null,
      appliedProduct: null,
      info: llmResult.output.info,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmResult.provider,
        model: llmResult.model,
        latencyMs: llmResult.latencyMs,
        totalLatencyMs,
        inputTokens: llmResult.inputTokens,
        cachedInputTokens: llmResult.cachedInputTokens,
        outputTokens: llmResult.outputTokens,
        reasoningTokens: llmResult.reasoningTokens,
        reasoningEffort: llmResult.reasoningEffort,
        retrievedClauses: metaRetrievedClauses,
        guideline: ACTIVE_GUIDELINE,
        codeBlocks,
        retrievalScores: metaRetrievalScores,
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: retrievalResult.embeddingLatencyMs,
          retrieval: retrievalResult.retrievalLatencyMs,
          llm: llmMs,
        },
      },
    });
  }

  // 6-2. no_data 응답 처리 (요구사항: appliedProduct targetProduct, evidence [], conditions/unverified null, scopeReason null)
  if (llmResult.output.status === 'no_data') {
    const totalLatencyMs = Date.now() - startTime;
    logEvent({
      event: 'response_sent',
      requestId,
      stage: 'response',
      latencyMs: totalLatencyMs,
      ok: true,
      status: 'no_data',
      totalLatencyMs,
    });

    return NextResponse.json<AnswerResponseWithMeta>({
      status: 'no_data',
      scopeReason: null,
      appliedProduct: {
        id: targetProduct.id,
        name: targetProduct.name,
        baseDate: targetProduct.baseDate,
      },
      info: llmResult.output.info,
      conditions: null,
      evidence: [],
      unverified: null,
      meta: {
        requestId,
        provider: llmResult.provider,
        model: llmResult.model,
        latencyMs: llmResult.latencyMs,
        totalLatencyMs,
        inputTokens: llmResult.inputTokens,
        cachedInputTokens: llmResult.cachedInputTokens,
        outputTokens: llmResult.outputTokens,
        reasoningTokens: llmResult.reasoningTokens,
        reasoningEffort: llmResult.reasoningEffort,
        retrievedClauses: metaRetrievedClauses,
        guideline: ACTIVE_GUIDELINE,
        codeBlocks,
        retrievalScores: metaRetrievalScores,
        stageLatencyMs: {
          target_resolution: resolutionMs,
          embedding: retrievalResult.embeddingLatencyMs,
          retrieval: retrievalResult.retrievalLatencyMs,
          llm: llmMs,
        },
      },
    });
  }

  // 7. 인용 확인 (B3-6, 요구사항 2: clauseId로 찾아 7개 필드 모두 채움)
  const tQuoteStart = Date.now();
  // 이번에 모델에 넘긴 조항(검색 + 코드 블록)이 아닌 근거는 뺀다
  const passedClauseIds = collectPassedClauseIds(metaRetrievedClauses, [dateBlock, classBlock, termsBlock]);
  // 후보 20: 코드가 계산한 보험나이의 규칙 문장이 인용에 없으면 더한다
  const sentenceIndex = buildSentenceIndex(retrievalResult.chunks);
  const ageQuote = ageRuleQuote(
    llmResult.output.info,
    verifyQuotes(llmResult.output.evidence, llmResult.output.status, passedClauseIds).evidence, // 원문과 달라 지워질 인용은 없는 것으로 봄
    dateBlock,
    sentenceIndex.all
  );
  if (ageQuote) llmResult.output.evidence.push(ageQuote);
  // 유사암·소액암 분류를 묻는 질문: 정의 문장이 인용에 없으면 더한다
  const classQuote = classRuleQuote(
    question,
    llmResult.output.info,
    verifyQuotes(llmResult.output.evidence, llmResult.output.status, passedClauseIds).evidence,
    sentenceIndex.all
  );
  if (classQuote) llmResult.output.evidence.push(classQuote);
  const verifyResult = verifyQuotes(llmResult.output.evidence, llmResult.output.status, passedClauseIds);
  // 후보 20: 답에 그대로 옮겨 쓴 약관 문장이 인용에 없으면 더한다
  const shared = sharedSentenceQuotes(llmResult.output.info, verifyResult.evidence, llmResult.output.relatedSentenceIds, sentenceIndex.all);
  const sharedVerified = verifyQuotes(shared, verifyResult.status, passedClauseIds).evidence;
  verifyResult.evidence.push(...sharedVerified);
  const supplementedQuotes = (ageQuote ? 1 : 0) + (classQuote ? 1 : 0) + sharedVerified.length;
  const quoteCheckMs = Date.now() - tQuoteStart;

  logEvent({
    event: 'quote_checked',
    requestId,
    stage: 'quote_check',
    latencyMs: quoteCheckMs,
    ok: true,
    checkedCount: verifyResult.checkedCount,
    removedCount: verifyResult.removedCount,
    removedQuotes: removedForLog(verifyResult.removed),
    notPassedCount: verifyResult.notPassedCount,
    unverifiedChanged: verifyResult.unverifiedChanged,
    supplementedQuotes,
  });

  // 7-0. 후보 16: 특약·보장 '없음' 단정은 no_data로 바꾼다(검색에 없는 것은 없음의 근거가 아님)
  const absenceGuard = isAbsenceClaim(verifyResult.status, llmResult.output.info);
  if (absenceGuard) {
    logEvent({ event: 'absence_guard', requestId, stage: 'quote_check', latencyMs: 0, ok: true, fromStatus: verifyResult.status });
    llmResult.output.info = ABSENCE_NO_DATA_INFO;
    llmResult.output.conditions = null;
    llmResult.output.unverified = null;
    llmResult.output.relatedSentenceIds = [];
    verifyResult.evidence = [];
  }
  const finalStatus = (absenceGuard ? 'no_data' : verifyResult.status) as Exclude<AnswerResponse['status'], 'canceled'>;
  // 7-1. R4: 모델이 고른 문장 번호를 원문으로 바꿔 조항별로 묶는다(개수 제한 없음, 없는 번호는 버리고 기록)
  const pickedIds = [...new Set(llmResult.output.relatedSentenceIds)].sort((a, b) => a - b);
  const relatedInvalidIds = pickedIds.filter((id) => id < 1 || id > sentenceIndex.all.length);
  const relatedText: RelatedTextItem[] = [];
  for (const id of pickedIds) {
    const s = sentenceIndex.all[id - 1];
    if (!s) continue;
    let group = relatedText.find((g) => g.clauseId === s.clauseId);
    if (!group) {
      const c = retrievalResult.chunks.find((x) => x.clauseId === s.clauseId)!;
      group = { clauseId: c.clauseId, doc: c.doc, clauseNo: c.clauseNo, title: c.title, page: c.page, sentences: [] };
      relatedText.push(group);
    }
    group.sentences.push(s.text.trim());
  }
  // 7-2. 짝 조항: 앞 조항이 근거로 나오면 조건이 적힌 문장을 항상 함께 보낸다
  const hasAnswer = ['success', 'partial', 'unverified'].includes(finalStatus);
  const mustCheck: MustCheckItem[] = hasAnswer
    ? companionsToShow(question, metaRetrievedClauses, [...verifyResult.evidence, ...relatedText].map((x) => x.clauseId)).flatMap(({ clauseId, sentence }) => {
        const c = retrievalResult.chunks.find((x) => x.clauseId === clauseId);
        return c ? [{ clauseId, doc: c.doc, clauseNo: c.clauseNo, title: c.title, page: c.page, sentence }] : [];
      })
    : [];
  // 8. appliedProduct 설정 (U6 / B3)
  // success, partial, unverified, no_data면 targetProduct
  // need_info, out_of_scope, error면 null
  const isApplied = ['success', 'partial', 'unverified', 'no_data'].includes(finalStatus);
  const appliedProduct = isApplied
    ? {
        id: targetProduct.id,
        name: targetProduct.name,
        baseDate: targetProduct.baseDate,
      }
    : null;

  const totalLatencyMs = Date.now() - startTime;

  logEvent({
    event: 'response_sent',
    requestId,
    stage: 'response',
    latencyMs: totalLatencyMs,
    ok: true,
    status: finalStatus,
    totalLatencyMs,
  });

  return NextResponse.json<AnswerResponseWithMeta>({
    status: finalStatus,
    scopeReason: null,
    appliedProduct,
    info: llmResult.output.info,
    conditions: llmResult.output.conditions,
    evidence: verifyResult.evidence,
    unverified: llmResult.output.unverified,
    relatedText,
    mustCheck,
    moreClauses: hasAnswer
      ? moreClauseIds(passedClauseIds, verifyResult.evidence, [...relatedText, ...mustCheck])
      : [],
    meta: {
      relatedSentenceIds: pickedIds,
      relatedInvalidIds,
      supplementedQuotes,
      attempts: llmResult.attempts,
      answerGuard: guard.conflict ? { conflict: guard.conflict, action: guard.action } : undefined,
      requestId,
      provider: llmResult.provider,
      model: llmResult.model,
      latencyMs: llmResult.latencyMs,
      totalLatencyMs,
      inputTokens: llmResult.inputTokens,
      cachedInputTokens: llmResult.cachedInputTokens,
      outputTokens: llmResult.outputTokens,
      reasoningTokens: llmResult.reasoningTokens,
      reasoningEffort: llmResult.reasoningEffort,
      retrievedClauses: metaRetrievedClauses,
      guideline: ACTIVE_GUIDELINE,
      codeBlocks,
      retrievalScores: metaRetrievalScores,
      stageLatencyMs: {
        target_resolution: resolutionMs,
        embedding: retrievalResult.embeddingLatencyMs,
        retrieval: retrievalResult.retrievalLatencyMs,
        llm: llmMs,
        quote_check: quoteCheckMs,
      },
    },
  });
}
