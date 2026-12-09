import "server-only";
import { Pool, PoolConfig } from "pg";

const poolConfig: PoolConfig = {
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
};

// Cloud SQL 직접 공용 IP 연결 시 SSL이 요구될 수 있습니다.
// Auth Proxy를 통한 127.0.0.1 연결 시에는 SSL이 필요하지 않습니다.
if (
  process.env.DB_SSL === "true" ||
  (process.env.DB_HOST &&
    !["127.0.0.1", "localhost"].includes(process.env.DB_HOST) &&
    process.env.DB_SSL !== "false")
) {
  poolConfig.ssl = {
    rejectUnauthorized: false,
  };
}

const globalForPg = globalThis as unknown as {
  pgPool?: Pool;
};

export const pool = globalForPg.pgPool ?? new Pool(poolConfig);

if (process.env.NODE_ENV !== "production") {
  globalForPg.pgPool = pool;
}
