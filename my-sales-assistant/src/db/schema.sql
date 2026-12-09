-- 1. pgvector 확장 활성화
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. 보험 상품 테이블 (products)
CREATE TABLE IF NOT EXISTS products (
    product_id VARCHAR(50) PRIMARY KEY,
    company VARCHAR(100) NOT NULL DEFAULT '',
    product_name VARCHAR(255) NOT NULL,
    aliases TEXT[] DEFAULT '{}',
    version VARCHAR(50),
    base_date DATE,
    sale_period VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 기존 테이블이 있을 경우 누락 컬럼 추가
ALTER TABLE products ADD COLUMN IF NOT EXISTS company VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS aliases TEXT[] DEFAULT '{}';
ALTER TABLE products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

-- 3. 약관 문서 / PDF 파일 테이블 (documents)
CREATE TABLE IF NOT EXISTS documents (
    document_id SERIAL PRIMARY KEY,
    product_id VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
    doc_type VARCHAR(50) NOT NULL,             -- '보통약관', '특별약관', '상품요약서'
    doc_name VARCHAR(255) NOT NULL,            -- 문서 표시 명칭
    file_name VARCHAR(255) NOT NULL,           -- 원본 PDF 파일명
    gcs_uri TEXT,                              -- Google Cloud Storage 경로 (예: gs://bucket/path/to.pdf)
    file_size BIGINT,                          -- 파일 크기 (Bytes)
    file_hash VARCHAR(64),                     -- 파일 무결성/중복 체크용 해시 (SHA-256)
    start_page INT NOT NULL DEFAULT 1,
    end_page INT NOT NULL DEFAULT 1,
    total_pages INT,
    status VARCHAR(30) NOT NULL DEFAULT 'uploaded', -- 'uploaded', 'processing', 'completed', 'failed'
    error_message TEXT,
    collected_date DATE,
    remarks TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 기존 테이블이 있을 경우 누락 컬럼 추가
ALTER TABLE documents ADD COLUMN IF NOT EXISTS gcs_uri TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_size BIGINT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_hash VARCHAR(64);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS total_pages INT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'uploaded';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

-- 4. 조항 단위 분할 청크 및 임베딩 벡터 테이블 (chunks)
-- OpenAI text-embedding-3-small 모델(1536차원) 기준
CREATE TABLE IF NOT EXISTS chunks (
    chunk_id SERIAL PRIMARY KEY,
    document_id INT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
    product_id VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
    clause_id VARCHAR(50),                     -- 조항 비즈니스 식별자 (예: 'P01-C01')
    clause_no VARCHAR(100),                    -- 조항 번호 (예: '제○조', '제12조', '별표 1')
    doc_type VARCHAR(50),                      -- 약관 구분 ('보통약관', '특별약관')
    chunk_index INT NOT NULL,                  -- 청크 순번
    page_number INT,                           -- PDF 페이지 번호
    title VARCHAR(255),                        -- 조항 제목 (예: '보험금의 지급사유', '암 분류표')
    content TEXT NOT NULL,                     -- 조항 본문 텍스트
    token_count INT,                           -- OpenAI 토큰 수
    embedding vector(1536),                    -- OpenAI text-embedding-3-small (1536차원)
    metadata JSONB DEFAULT '{}'::jsonb,        -- 유연한 메타데이터 (태그, 구조 등)
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 기존 테이블이 있을 경우 누락 컬럼 추가
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS product_id VARCHAR(50) REFERENCES products(product_id) ON DELETE CASCADE;
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS clause_no VARCHAR(100);
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS doc_type VARCHAR(50);
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS token_count INT;
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

-- 5. 인덱스 생성
-- 기본 B-Tree 인덱스
CREATE INDEX IF NOT EXISTS idx_products_company ON products(company);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(product_name);
CREATE INDEX IF NOT EXISTS idx_documents_product_id ON documents(product_id);
CREATE INDEX IF NOT EXISTS idx_documents_doc_type ON documents(doc_type);
CREATE INDEX IF NOT EXISTS idx_chunks_product_id ON chunks(product_id);
CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_clause_id ON chunks(clause_id);
CREATE INDEX IF NOT EXISTS idx_chunks_page_number ON chunks(page_number);

-- 6. pgvector HNSW 코사인 유사도 검색 인덱스 (기존 인덱스가 없으면 생성)
CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
ON chunks USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- 7. 코사인 유사도 검색을 위한 편의 SQL 함수 (옵션)
CREATE OR REPLACE FUNCTION match_policy_chunks(
    query_embedding vector(1536),
    match_threshold double precision DEFAULT 0.3,
    match_count int DEFAULT 5,
    filter_product_id varchar DEFAULT NULL
)
RETURNS TABLE (
    chunk_id INT,
    product_id VARCHAR,
    clause_id VARCHAR,
    clause_no VARCHAR,
    title VARCHAR,
    doc_type VARCHAR,
    page_number INT,
    content TEXT,
    similarity double precision
)
LANGUAGE sql STABLE
AS $$
    SELECT
        c.chunk_id,
        c.product_id,
        c.clause_id,
        c.clause_no,
        c.title,
        c.doc_type,
        c.page_number,
        c.content,
        1 - (c.embedding <=> query_embedding) AS similarity
    FROM chunks c
    WHERE
        c.embedding IS NOT NULL
        AND (filter_product_id IS NULL OR c.product_id = filter_product_id)
        AND (1 - (c.embedding <=> query_embedding)) >= match_threshold
    ORDER BY c.embedding <=> query_embedding
    LIMIT match_count;
$$;
