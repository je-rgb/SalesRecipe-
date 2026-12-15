import { createGoogle } from '@ai-sdk/google';
import { embed } from 'ai';
import { getDb, EMBEDDING_MODEL_NAME, EMBEDDING_DIMENSION } from './pg-client';
import type { ClauseChunk } from './chunker';
import { logEvent } from './logger';
import { pickAuxClause } from './summary-pieces';

export interface RetrievedClauseItem extends ClauseChunk {
  distance: number;
  score: number;
}

export interface RetrievalResult {
  chunks: RetrievedClauseItem[];
  retrievedClauses: string[]; // 중복 없는 clauseId 목록 (검색 순위 순서, 최대 TARGET_DISTINCT_CLAUSES개)
  embeddingLatencyMs: number;
  retrievalLatencyMs: number;
}

export const TARGET_DISTINCT_CLAUSES = 10;
/** 늘 넣는 상위 조항 수. 그 뒤(6~10위)는 거리가 EXTRA_MAX_DISTANCE 이하일 때만 넣는다(관련 약한 조항이 결론을 흐리는 일 방지) */
export const CORE_DISTINCT_CLAUSES = 5;
export const EXTRA_MAX_DISTANCE = 0.34;

/**
 * 대상 상품의 조항만 임베딩 기반 코사인 유사도로 검색
 * k=10은 서로 다른 조항 10개 기준 (같은 조항의 조각 중복 제거). 12/12 5->10: 말을 바꾼 질문에서 정답 조항이 6~10위로 밀리는 일 대응
 */
export async function retrieveClauses(
  question: string,
  productId: string,
  targetDistinctCount: number = TARGET_DISTINCT_CLAUSES,
  requestId: string = 'retrieval',
  abortSignal?: AbortSignal
): Promise<RetrievalResult> {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.name = 'MissingApiKeyError';
    throw err;
  }

  // 1. 질문 임베딩 생성 (앞말 적용, maxRetries: 0, outputDimensionality: 1536)
  const embedStart = performance.now();
  const google = createGoogle({ apiKey: geminiApiKey });
  const embeddingModel = google.textEmbeddingModel(EMBEDDING_MODEL_NAME);

  const embeddingInput = `task: question answering | query: ${question}`;

  const { embedding } = await embed({
    model: embeddingModel,
    value: embeddingInput,
    maxRetries: 0,
    abortSignal,
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSION,
      },
    },
  });

  const embeddingLatencyMs = Math.round(performance.now() - embedStart);

  if (!embedding || embedding.length !== EMBEDDING_DIMENSION) {
    throw new Error(
      `[임베딩 생성 오류] 질문 벡터 차원(${embedding?.length})이 ${EMBEDDING_DIMENSION}과 다릅니다.`
    );
  }

  logEvent({
    event: 'embedding_done',
    requestId,
    stage: 'embedding',
    latencyMs: embeddingLatencyMs,
    ok: true,
    embeddingModel: EMBEDDING_MODEL_NAME,
    dim: EMBEDDING_DIMENSION,
  });

  // 2. PGlite 벡터 검색 (대상 상품 조항 한정)
  const retrievalStart = performance.now();
  const db = await getDb();
  const vectorString = `[${embedding.join(',')}]`;

  // 중복 제거 후 목표 개수를 채우기 위해 여유 있게(목표의 5배) 조회
  const queryLimit = targetDistinctCount * 5;

  const queryResult = await db.query<{
    chunk_id: string;
    clause_id: string;
    product_id: string;
    doc: string;
    section: string;
    clause_no: string;
    title: string;
    page: number;
    page_end?: number;
    chunk_index: number;
    text: string;
    distance: number;
  }>(
    `SELECT chunk_id, clause_id, product_id, doc, section, clause_no, title, page, page_end, chunk_index, text,
            (embedding <=> $1) as distance
     FROM clauses_chunks
     WHERE product_id = $2
     ORDER BY distance ASC
     LIMIT $3;`,
    [vectorString, productId, queryLimit]
  );

  // 3. 서로 다른 조항 목표 개수만큼 선별 (검색 순위 순서로 중복 clause_id 제거)
  const distinctClauseIds: string[] = [];
  const selectedChunks: RetrievedClauseItem[] = [];
  const seenClauseIds = new Set<string>();

  for (const row of queryResult.rows) {
    if (!seenClauseIds.has(row.clause_id)) {
      // 상위 CORE개 뒤로는 거리가 기준 이하인 조항만(거리 오름차순이라 넘으면 그 뒤도 모두 넘음)
      if (distinctClauseIds.length >= CORE_DISTINCT_CLAUSES && Number(row.distance) > EXTRA_MAX_DISTANCE) break;
      seenClauseIds.add(row.clause_id);
      distinctClauseIds.push(row.clause_id);
      const distance = Number(row.distance);
      const score = Number((1 - distance).toFixed(4));
      selectedChunks.push({
        chunkId: row.chunk_id,
        clauseId: row.clause_id,
        productId: row.product_id,
        doc: row.doc,
        section: row.section,
        clauseNo: row.clause_no,
        title: row.title,
        page: row.page,
        pageEnd: row.page_end ?? undefined,
        chunkIndex: row.chunk_index,
        text: row.text,
        distance,
        score,
      });

      if (distinctClauseIds.length >= targetDistinctCount) {
        break;
      }
    }
  }

  // 3-1. 상품요약서 보조 색인: 표에 묻힌 조항 1개까지 뒤에 더한다
  const fifth = selectedChunks[CORE_DISTINCT_CLAUSES - 1]?.distance;
  try {
    const aux = await db.query<{ clause_id: string; distance: number }>(
      `SELECT clause_id, (embedding <=> $1) as distance FROM summary_pieces WHERE product_id = $2 ORDER BY distance ASC;`,
      [vectorString, productId]
    );
    const pick = pickAuxClause(aux.rows, distinctClauseIds, fifth);
    if (pick) {
      const { rows } = await db.query<(typeof queryResult.rows)[number]>(
        `SELECT chunk_id, clause_id, product_id, doc, section, clause_no, title, page, page_end, chunk_index, text
         FROM clauses_chunks WHERE clause_id = $1 ORDER BY chunk_index ASC, id ASC LIMIT 1;`,
        [pick.clauseId]
      );
      const row = rows[0];
      if (row) {
        distinctClauseIds.push(row.clause_id);
        selectedChunks.push({
          chunkId: row.chunk_id,
          clauseId: row.clause_id,
          productId: row.product_id,
          doc: row.doc,
          section: row.section,
          clauseNo: row.clause_no,
          title: row.title,
          page: row.page,
          pageEnd: row.page_end ?? undefined,
          chunkIndex: row.chunk_index,
          text: row.text,
          distance: pick.distance,
          score: Number((1 - pick.distance).toFixed(4)),
        });
        logEvent({ event: 'summary_aux', requestId, stage: 'retrieval', latencyMs: 0, ok: true, added: [row.clause_id] });
      }
    }
  } catch (err) {
    // 보조 색인 표가 없으면(등록을 다시 하지 않은 DB) 기존 검색만 쓴다
    logEvent({ event: 'summary_aux', requestId, stage: 'retrieval', latencyMs: 0, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
  const retrievalLatencyMs = Math.round(performance.now() - retrievalStart);

  logEvent({
    event: 'retrieval_done',
    requestId,
    stage: 'retrieval',
    latencyMs: retrievalLatencyMs,
    ok: true,
    targetProductId: productId,
    count: selectedChunks.length,
    topScore: selectedChunks.length > 0 ? selectedChunks[0].score : 0,
    retrievedClauseIds: distinctClauseIds,
  });

  return {
    chunks: selectedChunks,
    retrievedClauses: distinctClauseIds,
    embeddingLatencyMs,
    retrievalLatencyMs,
  };
}
