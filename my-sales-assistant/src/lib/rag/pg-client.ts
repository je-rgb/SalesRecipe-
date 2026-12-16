import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';

export const EMBEDDING_MODEL_NAME = 'gemini-embedding-2';
export const EMBEDDING_DIMENSION = 1536;

// 검색 DB에 꼭 있어야 하는 빈 폴더. 압축 프로그램에 따라 빈 폴더를 만들지 않아 DB가 열리지 않을 수 있어 먼저 채운다
const EMPTY_DIRS = [
  'pg_commit_ts', 'pg_dynshmem', 'pg_logical/mappings', 'pg_logical/snapshots', 'pg_notify', 'pg_replslot', 'pg_serial',
  'pg_snapshots', 'pg_stat', 'pg_stat_tmp', 'pg_tblspc', 'pg_twophase', 'pg_wal/archive_status', 'pg_wal/summaries',
];
export function restoreEmptyDirs(dataDir: string): void {
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) return; // 아직 만들지 않은 DB
  for (const d of EMPTY_DIRS) fs.mkdirSync(path.join(dataDir, d), { recursive: true });
}

let dbInstance: PGlite | null = null;

export function getDbPath(): string {
  if (process.env.PGLITE_DATA_DIR) {
    return process.env.PGLITE_DATA_DIR;
  }
  // Windows OneDrive 환경에서는 PGlite의 lock file(postmaster.pid) 생성이 권한 오류로 실패하므로
  // 로컬 AppData 경로로 자동 전환 및 동기화합니다.
  if (process.platform === 'win32' && process.cwd().includes('OneDrive')) {
    const localDir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'my-sales-assistant', 'pglite');
    const repoDir = path.join(process.cwd(), '.data', 'pglite');
    if (fs.existsSync(repoDir)) {
      const repoVersion = path.join(repoDir, 'PG_VERSION');
      const localVersion = path.join(localDir, 'PG_VERSION');
      const needsSync =
        !fs.existsSync(localVersion) ||
        (fs.existsSync(repoVersion) && fs.statSync(repoVersion).mtimeMs > fs.statSync(localVersion).mtimeMs);

      if (needsSync) {
        fs.mkdirSync(localDir, { recursive: true });
        fs.cpSync(repoDir, localDir, { recursive: true });
      }
    }
    return localDir;
  }
  return path.join(process.cwd(), '.data', 'pglite');
}

/**
 * PGlite 싱글톤 인스턴스 반환
 * pgvector 확장을 탑재하여 단일 인스턴스 유지
 */
export async function getDb(): Promise<PGlite> {
  if (!dbInstance) {
    const dataDir = getDbPath();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    restoreEmptyDirs(dataDir);
    const pidFile = path.join(dataDir, 'postmaster.pid');
    if (fs.existsSync(pidFile)) {
      try {
        fs.unlinkSync(pidFile);
      } catch {}
    }
    dbInstance = new PGlite(dataDir, {
      extensions: { vector },
    });
    await dbInstance.exec('CREATE EXTENSION IF NOT EXISTS vector;');
  }
  return dbInstance;
}

/**
 * DB 연결 종료 (스크립트 완료 시 또는 프로세스 종료 시)
 */
export async function closeDb(): Promise<void> {
  if (dbInstance) {
    await dbInstance.close();
    dbInstance = null;
  }
}

/**
 * DB 테이블 초기화 및 스키마 생성
 * 매 ingest 실행 시 테이블을 DROP & CREATE 하여 완전히 새로 구성
 */
export async function initializeSchema(db: PGlite): Promise<void> {
  await db.exec(`
    CREATE EXTENSION IF NOT EXISTS vector;

    -- 임베딩 메타데이터 보관 테이블
    DROP TABLE IF EXISTS embedding_meta;
    CREATE TABLE embedding_meta (
      key VARCHAR(64) PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- 조항 청크 및 vector(1536) 저장 테이블
    DROP TABLE IF EXISTS clauses_chunks;
    CREATE TABLE clauses_chunks (
      id SERIAL PRIMARY KEY,
      chunk_id VARCHAR(64) NOT NULL,
      clause_id VARCHAR(32) NOT NULL,
      product_id VARCHAR(32) NOT NULL,
      doc VARCHAR(64) NOT NULL,
      section VARCHAR(128) NOT NULL,
      clause_no VARCHAR(64) NOT NULL,
      title TEXT NOT NULL,
      page INTEGER NOT NULL,
      page_end INTEGER,
      chunk_index INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL,
      embedding vector(${EMBEDDING_DIMENSION})
    );

    CREATE INDEX idx_clauses_product_id ON clauses_chunks(product_id);
    CREATE INDEX idx_clauses_clause_id ON clauses_chunks(clause_id);
    CREATE INDEX idx_clauses_chunk_id ON clauses_chunks(chunk_id);
  `);
}

/**
 * DB에 저장된 임베딩 모델명과 코드 상수 일치 여부 검증
 * 답변 API 시작 시 불일치하면 즉시 예외를 발생시켜 비정상 응답 차단
 */
export async function verifyEmbeddingModel(
  db: PGlite,
  expectedModel: string = EMBEDDING_MODEL_NAME
): Promise<{ ok: boolean; modelName?: string; dimension?: number }> {
  try {
    const modelRow = await db.query<{ value: string }>(
      "SELECT value FROM embedding_meta WHERE key = 'model_name';"
    );
    const dimRow = await db.query<{ value: string }>(
      "SELECT value FROM embedding_meta WHERE key = 'dimension';"
    );

    const storedModel = modelRow.rows[0]?.value;
    const storedDim = dimRow.rows[0]?.value ? parseInt(dimRow.rows[0].value, 10) : undefined;

    if (!storedModel || storedModel !== expectedModel) {
      throw new Error(
        `[DB 검증 오류] DB에 저장된 임베딩 모델('${storedModel || '없음'}')이 코드 상수('${expectedModel}')와 다릅니다. 'npm run ingest'를 다시 실행해야 합니다.`
      );
    }

    return {
      ok: true,
      modelName: storedModel,
      dimension: storedDim,
    };
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(`[DB 검증 오류] 임베딩 메타데이터 확인 실패: ${String(err)}`);
  }
}
