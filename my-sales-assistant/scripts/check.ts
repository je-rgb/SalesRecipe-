// 실행 전 점검(맥·윈도우 공통): Node 버전, .env, 검색 DB. 외부 API는 부르지 않고 키 값은 출력하지 않는다.
// 개발 서버를 끈 상태에서 npm run check
import fs from 'fs';
import { loadEnvConfig } from '@next/env';
import chunks from '../src/data/chunks.json';
import clauses from '../src/data/clauses.json';
import type { Clause } from '../src/types/sales';
import { buildSummaryPieces } from '../src/lib/rag/summary-pieces';
import { getDb, closeDb, getDbPath, verifyEmbeddingModel } from '../src/lib/rag/pg-client';

let failed = 0;
const report = (ok: boolean, name: string, hint = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? '[정상]' : '[확인]'} ${name}${ok || !hint ? '' : `\n       → ${hint}`}`);
};

async function main() {
  console.log(`운영체제 ${process.platform} ${process.arch}, 폴더 ${process.cwd()}`);
  const [major, minor] = process.versions.node.split('.').map(Number);
  report((major === 22 && minor >= 13) || major >= 24, `Node.js ${process.versions.node}`, 'Node.js 24 LTS를 설치하세요.');

  loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });
  const wrongName = fs.readdirSync('.').find((f) => /^\.?env(\.example)?\.txt$/i.test(f));
  for (const key of ['OPENAI_API_KEY', 'GEMINI_API_KEY']) {
    report(
      !!process.env[key]?.trim(),
      `${key} ${process.env[key]?.trim() ? '있음' : '없음'}`,
      wrongName ? `파일 이름이 ${wrongName}입니다. .env로 바꾸세요.` : '.env.example을 복사해 .env를 만들고 키를 넣으세요.'
    );
  }

  const again = '개발 서버를 끄고 다시 해 보세요. 그래도 안 되면 .data 폴더를 지우고 npm run ingest를 실행하세요.';
  if (!fs.existsSync(getDbPath())) {
    report(false, '검색 DB 없음', '개발 서버를 끄고 npm run ingest를 실행하세요.');
  } else {
    try {
      const db = await getDb();
      await verifyEmbeddingModel(db);
      const { rows } = await db.query<{ chunk_id: string; text: string }>('SELECT chunk_id, text FROM clauses_chunks;');
      const saved = new Map(rows.map((r) => [r.chunk_id, r.text]));
      const same = rows.length === chunks.length && chunks.every((c) => saved.get(c.chunkId) === c.text);
      report(same, `검색 DB 조각 ${rows.length}개, 약관 파일과 ${same ? '같음' : '다름'}`, again);
      const pieces = buildSummaryPieces(clauses as Clause[]).length;
      const aux = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM summary_pieces;')).rows[0].n;
      report(aux === pieces, `상품요약서 보조 색인 ${aux}개`, 'npm run ingest -- --aux-only를 실행하세요.');
      const near = await db.query(
        'SELECT 1 FROM clauses_chunks ORDER BY embedding <=> (SELECT embedding FROM clauses_chunks LIMIT 1) LIMIT 5;'
      );
      report(near.rows.length === 5, '벡터 검색', again);
    } catch (err) {
      report(false, `검색 DB를 열지 못함: ${err instanceof Error ? err.message : String(err)}`, again);
    } finally {
      await closeDb().catch(() => {});
    }
  }
  console.log(failed ? `\n확인할 항목 ${failed}개` : '\n모두 정상입니다. npm run dev로 시작하세요.');
  process.exitCode = failed ? 1 : 0;
}

main();
