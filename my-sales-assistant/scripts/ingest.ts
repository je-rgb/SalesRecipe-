import fs from 'fs';
import path from 'path';
import { loadEnvConfig } from '@next/env';
import { createGoogle } from '@ai-sdk/google';
import { embedMany } from 'ai';
import type { Clause } from '../src/types/sales';
import { buildSummaryPieces } from '../src/lib/rag/summary-pieces';
import {
  formatEmbeddingText,
  type ClauseChunk,
} from '../src/lib/rag/chunker';
import {
  getDb,
  closeDb,
  initializeSchema,
  EMBEDDING_MODEL_NAME,
  EMBEDDING_DIMENSION,
  getDbPath,
} from '../src/lib/rag/pg-client';

// 1. Next.js와 동일한 순서(.env.local -> .env)로 환경 변수 로드
const projectDir = process.cwd();
loadEnvConfig(projectDir);

// 상품요약서 보조 색인 등록(summary_pieces 표만 다시 만든다). --aux-only면 이것만 실행한다
async function ingestSummaryPieces(clauses: Clause[], geminiApiKey: string) {
  const pieces = buildSummaryPieces(clauses);
  const model = createGoogle({ apiKey: geminiApiKey }).textEmbeddingModel(EMBEDDING_MODEL_NAME);
  const vectors: number[][] = [];
  for (let i = 0; i < pieces.length; i += 30) {
    const values = pieces.slice(i, i + 30).map((p) => p.embedText);
    const { embeddings } = await embedMany({
      model,
      values,
      providerOptions: { google: { outputDimensionality: EMBEDDING_DIMENSION } },
    });
    if (embeddings.length !== values.length || embeddings.some((v) => v.length !== EMBEDDING_DIMENSION)) {
      throw new Error('[보조 색인 오류] 임베딩 개수 또는 차원이 맞지 않습니다.');
    }
    vectors.push(...embeddings);
    if (i + 30 < pieces.length) await new Promise((resolve) => setTimeout(resolve, 20_000));
  }
  const db = await getDb();
  await db.exec(`
    DROP TABLE IF EXISTS summary_pieces;
    CREATE TABLE summary_pieces (
      id SERIAL PRIMARY KEY,
      clause_id VARCHAR(32) NOT NULL,
      product_id VARCHAR(32) NOT NULL,
      piece_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      embedding vector(${EMBEDDING_DIMENSION})
    );
    CREATE INDEX idx_summary_product_id ON summary_pieces(product_id);
  `);
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    await db.query(
      'INSERT INTO summary_pieces (clause_id, product_id, piece_index, text, embedding) VALUES ($1, $2, $3, $4, $5);',
      [p.clauseId, p.productId, p.pieceIndex, p.text, `[${vectors[i].join(',')}]`]
    );
  }
  console.log(`[보조 색인] 상품요약서 조각 ${pieces.length}개 저장`);
}

async function runIngest() {
  console.log('================================================================');
  console.log(' 세일즈 레시피 약관 데이터 등록 (npm run ingest)');
  console.log('================================================================');
  console.log('[안내] PGlite DB 폴더는 한 번에 한 프로세스만 열 수 있습니다.');
  console.log('      개발 서버(npm run dev)가 구동 중인 경우 파일 잠금 충돌이 발생할 수');
  console.log('      있으므로, 개발 서버를 중단한 상태에서 실행하는 것을 권장합니다.');
  console.log(`[DB 경로] ${getDbPath()}`);
  console.log('----------------------------------------------------------------');

  // 2. GEMINI_API_KEY 확인 (키 값은 절대 출력하지 않음)
  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    console.error('[오류] GEMINI_API_KEY가 설정되지 않았습니다. .env 또는 .env.local을 확인해 주세요.');
    process.exit(1);
  }

  // 3. clauses.json 및 chunks.json 파일 읽기
  const clausesFilePath = path.join(projectDir, 'src', 'data', 'clauses.json');
  if (!fs.existsSync(clausesFilePath)) {
    console.error(`[오류] 약관 데이터 파일을 찾을 수 없습니다: ${clausesFilePath}`);
    process.exit(1);
  }
  const chunksFilePath = path.join(projectDir, 'src', 'data', 'chunks.json');
  if (!fs.existsSync(chunksFilePath)) {
    console.error(`[오류] 조각 데이터 파일을 찾을 수 없습니다: ${chunksFilePath}`);
    process.exit(1);
  }

  const rawClauses = fs.readFileSync(clausesFilePath, 'utf-8');
  const clauses: Clause[] = JSON.parse(rawClauses);

  if (process.argv.includes('--aux-only')) {
    await ingestSummaryPieces(clauses, geminiApiKey);
    await closeDb();
    return;
  }

  const rawChunks = fs.readFileSync(chunksFilePath, 'utf-8');
  const allChunks: (ClauseChunk & { chunkId: string; section: string; embedText: string; pageEnd?: number })[] = JSON.parse(rawChunks);

  console.log(`[데이터 로드] 원본 조항: ${clauses.length}개, 사전 생성 조각: ${allChunks.length}개`);

  // 4. 통계 집계용 변수
  const productClauseCountMap: Record<string, number> = {};
  for (const clause of clauses) {
    productClauseCountMap[clause.productId] = (productClauseCountMap[clause.productId] || 0) + 1;
  }

  const productChunkCountMap: Record<string, number> = {};
  const docChunkCountMap: Record<string, number> = {};

  for (const chunk of allChunks) {
    productChunkCountMap[chunk.productId] = (productChunkCountMap[chunk.productId] || 0) + 1;
    docChunkCountMap[chunk.doc] = (docChunkCountMap[chunk.doc] || 0) + 1;
  }

  // 5. Google 제공사 직접 생성 (createGoogle)
  const google = createGoogle({
    apiKey: geminiApiKey,
  });
  const embeddingModel = google.textEmbeddingModel(EMBEDDING_MODEL_NAME);

  console.log(`[임베딩 생성 시작] 모델: ${EMBEDDING_MODEL_NAME}, 차원: ${EMBEDDING_DIMENSION}`);

  // 6. 배치 임베딩 생성 및 검증
  const BATCH_SIZE = 30;
  const BATCH_DELAY_MS = 20_000;
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < allChunks.length; i += BATCH_SIZE) {
    const batchChunks = allChunks.slice(i, i + BATCH_SIZE);
    const batchTexts = batchChunks.map(formatEmbeddingText);

    // gemini-embedding-2 호출: 앞말 방식 사용, taskType 미전달, outputDimensionality: 1536 명시
    const response = await embedMany({
      model: embeddingModel,
      values: batchTexts,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSION,
        },
      },
    });

    // 요청 조각 수 == 응답 벡터 수 검사 (합쳐짐 오류 방지)
    if (response.embeddings.length !== batchTexts.length) {
      throw new Error(
        `[임베딩 정합성 오류] 요청 조각 수(${batchTexts.length})와 응답 벡터 수(${response.embeddings.length})가 일치하지 않습니다.`
      );
    }

    // 각 벡터의 차원이 1536인지 전수 검사
    for (let j = 0; j < response.embeddings.length; j++) {
      const vec = response.embeddings[j];
      if (vec.length !== EMBEDDING_DIMENSION) {
        throw new Error(
          `[차원 불일치 오류] 조각 ${i + j}의 벡터 차원(${vec.length})이 ${EMBEDDING_DIMENSION}과 다릅니다.`
        );
      }
    }

    allEmbeddings.push(...response.embeddings);
    process.stdout.write(`  - 임베딩 진행률: ${allEmbeddings.length}/${allChunks.length}\r`);

    // Gemini 무료 등급 한도(분당 100회) 아래로 맞춤: 30개 보낸 뒤 20초 쉼(분당 약 90회)
    if (i + BATCH_SIZE < allChunks.length) {
      await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS));
    }
  }
  console.log(`\n[임베딩 완료] 총 ${allEmbeddings.length}개 벡터 생성 및 정합성 검증 완료`);

  // 7. PGlite DB 초기화 및 데이터 저장
  console.log('[DB 저장 시작] PGlite 테이블 재생성 및 데이터 삽입');
  const db = await getDb();
  await initializeSchema(db);

  // 메타데이터 저장 (모델명, 차원)
  await db.query(
    "INSERT INTO embedding_meta (key, value) VALUES ('model_name', $1), ('dimension', $2);",
    [EMBEDDING_MODEL_NAME, String(EMBEDDING_DIMENSION)]
  );

  // 청크 및 벡터 삽입
  for (let i = 0; i < allChunks.length; i++) {
    const chunk = allChunks[i];
    const embedding = allEmbeddings[i];
    const vectorString = `[${embedding.join(',')}]`;

    await db.query(
      `INSERT INTO clauses_chunks 
        (chunk_id, clause_id, product_id, doc, section, clause_no, title, page, page_end, chunk_index, text, embedding) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);`,
      [
        chunk.chunkId,
        chunk.clauseId,
        chunk.productId,
        chunk.doc,
        chunk.section || '',
        chunk.clauseNo,
        chunk.title,
        chunk.page,
        chunk.pageEnd ?? null,
        chunk.chunkIndex ?? 0,
        chunk.text,
        vectorString,
      ]
    );
  }

  await ingestSummaryPieces(clauses, geminiApiKey);

  // DB 닫기
  await closeDb();
  console.log('[DB 저장 완료] 모든 조각 및 벡터가 PGlite에 안전하게 보관되었습니다.');

  // 8. 최종 점검 리포트 출력
  console.log('\n================================================================');
  console.log(' 약관 등록 완료 점검 리포트 (팀 데이터 패키지 등록)');
  console.log('================================================================');
  console.log('1. 상품별 조항 수 및 조각 수:');
  const allProdIds = Array.from(
    new Set([...Object.keys(productClauseCountMap), ...Object.keys(productChunkCountMap)])
  ).sort();
  for (const prodId of allProdIds) {
    const cCount = productClauseCountMap[prodId] || 0;
    const kCount = productChunkCountMap[prodId] || 0;
    console.log(`   - 상품 [${prodId}]: ${cCount}개 조항 / ${kCount}개 조각`);
  }
  console.log('----------------------------------------------------------------');
  console.log('2. doc별 조각 수:');
  for (const [docName, count] of Object.entries(docChunkCountMap)) {
    console.log(`   - [${docName}]: ${count}개 조각`);
  }
  console.log('----------------------------------------------------------------');
  console.log(`3. 총 조항 수: ${clauses.length}개, 총 조각 수: ${allChunks.length}개`);
  console.log('4. 개수 일치 및 정합성 검사:');
  console.log(`   - 임베딩 모델      : ${EMBEDDING_MODEL_NAME}`);
  console.log(`   - 요청 조각 수    : ${allChunks.length}개`);
  console.log(`   - 수신 벡터 수    : ${allEmbeddings.length}개 (일치: OK)`);
  console.log(`   - 벡터 차원 검증  : 전수 ${EMBEDDING_DIMENSION}차원 (일치: OK)`);
  console.log('================================================================\n');
}

runIngest().catch((err) => {
  console.error('\n[치명적 오류] 약관 등록 스크립트 실행 중 실패:');
  console.error(err);
  process.exit(1);
});
