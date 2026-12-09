import "server-only";
import { pool } from "@/lib/pg";
import type {
  DbProduct,
  DbDocument,
  InsertClauseChunkInput,
  SimilarChunkResult,
} from "@/types/db";

/**
 * pgvector용 벡터 배열 문자열 직렬화: [0.01, -0.02, 0.03, ...]
 */
export function formatVector(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

/**
 * 1. 보험 상품 등록 또는 업데이트 (Upsert)
 */
export async function upsertProduct(product: {
  productId: string;
  company: string;
  productName: string;
  aliases?: string[];
  version?: string;
  baseDate?: string;
  salePeriod?: string;
}): Promise<DbProduct> {
  const query = `
    INSERT INTO products (
      product_id, company, product_name, aliases, version, base_date, sale_period, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
    ON CONFLICT (product_id) DO UPDATE SET
      company = EXCLUDED.company,
      product_name = EXCLUDED.product_name,
      aliases = EXCLUDED.aliases,
      version = EXCLUDED.version,
      base_date = EXCLUDED.base_date,
      sale_period = EXCLUDED.sale_period,
      updated_at = CURRENT_TIMESTAMP
    RETURNING *;
  `;

  const values = [
    product.productId,
    product.company,
    product.productName,
    product.aliases ?? [],
    product.version ?? null,
    product.baseDate ?? null,
    product.salePeriod ?? null,
  ];

  const res = await pool.query(query, values);
  return res.rows[0];
}

/**
 * 2. 약관 PDF 문서 등록 (GCS 경로 및 메타데이터 포함)
 */
export async function createDocument(doc: {
  productId: string;
  docType: string;
  docName: string;
  fileName: string;
  gcsUri?: string;
  fileSize?: number;
  fileHash?: string;
  startPage?: number;
  endPage?: number;
  totalPages?: number;
  collectedDate?: string;
  remarks?: string;
}): Promise<DbDocument> {
  const query = `
    INSERT INTO documents (
      product_id, doc_type, doc_name, file_name, gcs_uri, file_size, file_hash,
      start_page, end_page, total_pages, collected_date, remarks
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    RETURNING *;
  `;

  const values = [
    doc.productId,
    doc.docType,
    doc.docName,
    doc.fileName,
    doc.gcsUri ?? null,
    doc.fileSize ?? null,
    doc.fileHash ?? null,
    doc.startPage ?? 1,
    doc.endPage ?? (doc.totalPages ?? 1),
    doc.totalPages ?? null,
    doc.collectedDate ?? null,
    doc.remarks ?? null,
  ];

  const res = await pool.query(query, values);
  return res.rows[0];
}

/**
 * 3. 조항 단위 분할 청크 및 임베딩 벡터 저장 (단건)
 */
export async function insertClauseChunk(
  input: InsertClauseChunkInput
): Promise<number> {
  const query = `
    INSERT INTO chunks (
      document_id, product_id, clause_id, clause_no, doc_type,
      chunk_index, page_number, title, content, token_count,
      embedding, metadata
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11::vector, $12
    )
    RETURNING chunk_id;
  `;

  const values = [
    input.document_id,
    input.product_id,
    input.clause_id ?? null,
    input.clause_no ?? null,
    input.doc_type ?? null,
    input.chunk_index,
    input.page_number ?? null,
    input.title ?? null,
    input.content,
    input.token_count ?? null,
    formatVector(input.embedding),
    JSON.stringify(input.metadata ?? {}),
  ];

  const res = await pool.query(query, values);
  return res.rows[0].chunk_id;
}

/**
 * 4. 조항 단위 분할 청크 일괄 저장 (Batch Transaction)
 */
export async function insertClauseChunksBatch(
  chunks: InsertClauseChunkInput[]
): Promise<number[]> {
  if (!chunks.length) return [];

  const client = await pool.connect();
  const chunkIds: number[] = [];

  try {
    await client.query("BEGIN");

    const query = `
      INSERT INTO chunks (
        document_id, product_id, clause_id, clause_no, doc_type,
        chunk_index, page_number, title, content, token_count,
        embedding, metadata
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11::vector, $12
      )
      RETURNING chunk_id;
    `;

    for (const chunk of chunks) {
      const values = [
        chunk.document_id,
        chunk.product_id,
        chunk.clause_id ?? null,
        chunk.clause_no ?? null,
        chunk.doc_type ?? null,
        chunk.chunk_index,
        chunk.page_number ?? null,
        chunk.title ?? null,
        chunk.content,
        chunk.token_count ?? null,
        formatVector(chunk.embedding),
        JSON.stringify(chunk.metadata ?? {}),
      ];

      const res = await client.query(query, values);
      chunkIds.push(res.rows[0].chunk_id);
    }

    await client.query("COMMIT");
    return chunkIds;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * 5. 질문 임베딩 벡터 기반 코사인 유사도 약관 조항 검색
 *
 * @param queryEmbedding OpenAI text-embedding-3-small로 생성한 1536차원 벡터
 * @param options.productId 특정 상품 ID 필터링 (선택)
 * @param options.matchCount 가져올 상위 조항 개수 (기본값: 5)
 * @param options.similarityThreshold 최소 유사도 임계값 (0~1, 기본값: 0.3)
 */
export async function searchSimilarChunks(
  queryEmbedding: number[],
  options: {
    productId?: string;
    matchCount?: number;
    similarityThreshold?: number;
  } = {}
): Promise<SimilarChunkResult[]> {
  const { productId, matchCount = 5, similarityThreshold = 0.3 } = options;

  const vectorStr = formatVector(queryEmbedding);

  let query = `
    SELECT
      c.chunk_id,
      c.document_id,
      c.product_id,
      c.clause_id,
      c.clause_no,
      c.doc_type,
      c.page_number,
      c.title,
      c.content,
      c.metadata,
      1 - (c.embedding <=> $1::vector) AS similarity
    FROM chunks c
    WHERE c.embedding IS NOT NULL
  `;

  const params: (string | number)[] = [vectorStr];

  if (productId) {
    params.push(productId);
    query += ` AND c.product_id = $${params.length}`;
  }

  params.push(similarityThreshold);
  query += ` AND (1 - (c.embedding <=> $1::vector)) >= $${params.length}`;

  query += ` ORDER BY c.embedding <=> $1::vector ASC`;

  params.push(matchCount);
  query += ` LIMIT $${params.length};`;

  const res = await pool.query(query, params);

  return res.rows.map((row) => ({
    chunk_id: row.chunk_id,
    document_id: row.document_id,
    product_id: row.product_id,
    clause_id: row.clause_id,
    clause_no: row.clause_no,
    doc_type: row.doc_type,
    page_number: row.page_number,
    title: row.title,
    content: row.content,
    similarity: parseFloat(row.similarity),
    metadata: row.metadata,
  }));
}
