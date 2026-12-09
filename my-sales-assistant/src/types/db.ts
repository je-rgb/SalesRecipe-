/**
 * PostgreSQL + pgvector RAG 데이터베이스 모델 타입 정의
 */

export interface DbProduct {
  product_id: string;
  company: string;
  product_name: string;
  aliases: string[];
  version?: string | null;
  base_date?: string | null;
  sale_period?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type DocumentStatus = 'uploaded' | 'processing' | 'completed' | 'failed';

export interface DbDocument {
  document_id: number;
  product_id: string;
  doc_type: string;             // 보통약관, 특별약관, 상품요약서 등
  doc_name: string;             // 예: 무배당 A사 암보험 보통약관
  file_name: string;            // 원본 PDF 파일명
  gcs_uri?: string | null;      // Google Cloud Storage 경로 (gs://bucket/... or URL)
  file_size?: number | null;    // 파일 바이트 수
  file_hash?: string | null;    // 파일 SHA-256 해시
  start_page: number;
  end_page: number;
  total_pages?: number | null;
  status: DocumentStatus;
  error_message?: string | null;
  collected_date?: string | null;
  remarks?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DbChunk {
  chunk_id: number;
  document_id: number;
  product_id: string;
  clause_id?: string | null;    // 예: 'P01-C01'
  clause_no?: string | null;    // 예: '제12조', '별표 1'
  doc_type?: string | null;     // '보통약관', '특별약관'
  chunk_index: number;
  page_number?: number | null;
  title?: string | null;        // 조항 제목 (예: '보험금의 지급사유')
  content: string;              // 조항 본문 텍스트
  token_count?: number | null;
  embedding?: number[] | null;  // 1536차원 (text-embedding-3-small)
  metadata?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

/**
 * PDF 조항 파싱 후 DB 등록용 입력 파라미터
 */
export interface InsertClauseChunkInput {
  document_id: number;
  product_id: string;
  clause_id?: string;
  clause_no?: string;
  doc_type?: string;
  chunk_index: number;
  page_number?: number;
  title?: string;
  content: string;
  token_count?: number;
  embedding: number[];          // 1536 차원 벡터
  metadata?: Record<string, unknown>;
}

/**
 * 유사도 검색 결과
 */
export interface SimilarChunkResult {
  chunk_id: number;
  document_id: number;
  product_id: string;
  clause_id: string | null;
  clause_no: string | null;
  doc_type: string | null;
  page_number: number | null;
  title: string | null;
  content: string;
  similarity: number;           // 0 ~ 1 사이의 코사인 유사도
  metadata?: Record<string, unknown>;
}
