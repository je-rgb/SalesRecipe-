const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
const { PDFParse } = require('pdf-parse');

const GCS_BUCKET = process.env.GCS_BUCKET || 'songpa-ai14-insurance-docs';
const OPENAI_MODEL = 'text-embedding-3-small';
const EMBEDDING_DIM = 1536;
const BATCH_SIZE = 50; // OpenAI 배치 크기

const pool = new Pool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectionTimeoutMillis: 10000,
});

// 파일명에서 상품 메타데이터 추론
function inferProductInfo(fileName) {
  // 예: P01_교보통합암_약관_20260629.pdf
  const match = fileName.match(/^(P\d+)_([^_]+)_([^_]+)_(\d{8})\.pdf$/i);
  if (!match) {
    return {
      productId: 'UNKNOWN',
      productName: fileName,
      company: '기타',
      docType: '기타',
      baseDate: null,
    };
  }

  const [, productId, rawName, docType, rawDate] = match;
  let company = '기타';
  if (rawName.includes('교보')) company = '교보생명';
  else if (rawName.includes('현대')) company = '현대해상';
  else if (rawName.includes('KB')) company = 'KB손해보험';

  const baseDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;

  return {
    productId,
    productName: rawName,
    company,
    docType,
    baseDate,
  };
}

// OpenAI 배치 임베딩 호출
async function getEmbeddingsBatch(texts) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY가 설정되지 않았습니다.');

  const cleanTexts = texts.map(t => t.replace(/\s+/g, ' ').trim().slice(0, 8000));

  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      input: cleanTexts,
      dimensions: EMBEDDING_DIM,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`OpenAI API Error (${res.status}): ${err.error?.message || res.statusText}`);
  }

  const data = await res.json();
  return data.data.map(item => item.embedding);
}

// 약관 텍스트에서 조항 파싱
function parseClausesFromPages(pages, productId, docType) {
  const chunks = [];
  let current = null;
  let chunkIndex = 0;

  // 약관 헤더 탐지 정규식: 제O조(제목), 제O조, [별표O] 등
  const clauseHeaderRegex = /^(?:【\s*)?(제\s*\d+\s*조(?:\s*\([^)]+\)|\[[^\]]+\])?|\[별표\s*[^\]]+\])(?:\s*】)?/;

  for (let pageNum = 1; pageNum < pages.length; pageNum++) {
    const pageText = pages[pageNum] || '';
    const lines = pageText.split('\n');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // 목차 라인 제외: 점선(····)이 3개 이상 있거나 너무 짧은 조항 타이틀
      const isTocLine = /[·.]{3,}\s*\d+$/.test(line);

      const match = line.match(clauseHeaderRegex);
      if (match && !isTocLine) {
        // 이전 조항 저장
        if (current && current.content.length >= 40) {
          chunks.push(current);
        }

        const header = match[1].trim();
        // 조항 번호와 제목 분리: 예) "제3조 (보험금의 지급사유)"
        const subMatch = header.match(/^(제\s*\d+\s*조|\[별표\s*[^\]]+\])\s*(?:\(([^)]+)\)|\[([^\]]+)\])?/);
        const clauseNo = subMatch ? subMatch[1].replace(/\s+/g, '') : header;
        const title = subMatch ? (subMatch[2] || subMatch[3] || '').trim() : '';

        chunkIndex++;
        current = {
          productId,
          clauseId: `${productId}-C${String(chunkIndex).padStart(3, '0')}`,
          clauseNo,
          docType,
          chunkIndex,
          pageNumber: pageNum,
          title: title || header,
          content: line + '\n',
        };
      } else if (current) {
        current.content += line + '\n';

        // 조항 내용이 너무 길어지면 (1,500자 초과) 서브 청크로 분할
        if (current.content.length > 1500) {
          chunks.push({ ...current });
          chunkIndex++;
          current = {
            productId,
            clauseId: `${productId}-C${String(chunkIndex).padStart(3, '0')}`,
            clauseNo: current.clauseNo,
            docType,
            chunkIndex,
            pageNumber: pageNum,
            title: current.title ? `${current.title} (계속)` : '조항 내용 (계속)',
            content: '',
          };
        }
      } else if (docType !== '약관' && line.length > 30) {
        // 약관이 아닌 요약서/사업방법서는 단락별 청킹
        if (!current) {
          chunkIndex++;
          current = {
            productId,
            clauseId: `${productId}-D${String(chunkIndex).padStart(3, '0')}`,
            clauseNo: `섹션-${chunkIndex}`,
            docType,
            chunkIndex,
            pageNumber: pageNum,
            title: line.slice(0, 50),
            content: line + '\n',
          };
        } else {
          current.content += line + '\n';
          if (current.content.length > 1000) {
            chunks.push(current);
            current = null;
          }
        }
      }
    }
  }

  if (current && current.content.length >= 40) {
    chunks.push(current);
  }

  return chunks;
}

async function processFile(filePath) {
  const fileName = path.basename(filePath);
  console.log(`\n========================================`);
  console.log(`📄 Processing file: ${fileName}`);

  const info = inferProductInfo(fileName);
  const fileBuf = fs.readFileSync(filePath);
  const fileSize = fileBuf.length;
  const fileHash = crypto.createHash('sha256').update(fileBuf).digest('hex');
  const gcsUri = `gs://${GCS_BUCKET}/rawdata/${fileName}`;

  // 1. 상품 등록 (products)
  await pool.query(
    `
    INSERT INTO products (product_id, company, product_name, aliases, version, base_date, sale_period)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (product_id) DO UPDATE SET
      company = EXCLUDED.company,
      product_name = EXCLUDED.product_name,
      base_date = COALESCE(EXCLUDED.base_date, products.base_date);
    `,
    [
      info.productId,
      info.company,
      info.productName,
      [info.productName, `${info.company} ${info.productName}`],
      '1.0',
      info.baseDate,
      `${info.baseDate ? info.baseDate.slice(0, 7) : ''}~`,
    ]
  );

  // 2. 문서 등록 (documents)
  console.log(`Registering document in DB (GCS URI: ${gcsUri})...`);
  const docRes = await pool.query(
    `
    INSERT INTO documents (
      product_id, doc_type, doc_name, file_name, gcs_uri,
      file_size, file_hash, start_page, end_page, total_pages, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 1, 1, 'processing')
    RETURNING document_id;
    `,
    [info.productId, info.docType, `${info.productName} ${info.docType}`, fileName, gcsUri, fileSize, fileHash]
  );
  const documentId = docRes.rows[0].document_id;

  // 3. PDF 텍스트 및 페이지 추출
  console.log('Extracting text and pages with pdf-parse...');
  const parser = new PDFParse(new Uint8Array(fileBuf));
  await parser.load();
  const textResult = await parser.getText();
  const totalPages = textResult.total || 1;
  const pages = textResult.text.split(/--\s*\d+\s*of\s*\d+\s*--/);

  // 문서 페이지 수 갱신
  await pool.query(
    `UPDATE documents SET total_pages = $1, end_page = $1 WHERE document_id = $2`,
    [totalPages, documentId]
  );

  // 4. 조항 단위 분할
  console.log(`Splitting into clauses across ${totalPages} pages...`);
  const chunks = parseClausesFromPages(pages, info.productId, info.docType);
  console.log(`-> Extracted ${chunks.length} clause chunks.`);

  if (chunks.length === 0) {
    console.log('⚠️ No valid clauses extracted, marking document completed.');
    await pool.query(`UPDATE documents SET status = 'completed' WHERE document_id = $1`, [documentId]);
    return;
  }

  // 5. OpenAI 임베딩 생성 및 DB 일괄 적재 (배치)
  console.log(`Generating OpenAI embeddings (${OPENAI_MODEL}) & inserting to Cloud SQL...`);

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const textsToEmbed = batch.map(c => `[${c.title || c.clauseNo}] ${c.content.slice(0, 1000)}`);

    const embeddings = await getEmbeddingsBatch(textsToEmbed);

    // DB Insert Transaction
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (let j = 0; j < batch.length; j++) {
        const item = batch[j];
        const emb = embeddings[j];
        const vectorStr = `[${emb.join(',')}]`;

        await client.query(
          `
          INSERT INTO chunks (
            document_id, product_id, clause_id, clause_no, doc_type,
            chunk_index, page_number, title, content, embedding
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector)
          `,
          [
            documentId,
            item.productId,
            item.clauseId,
            item.clauseNo,
            item.docType,
            item.chunkIndex,
            item.pageNumber,
            item.title,
            item.content,
            vectorStr,
          ]
        );
      }
      await client.query('COMMIT');
    } catch (insertErr) {
      await client.query('ROLLBACK');
      throw insertErr;
    } finally {
      client.release();
    }

    const progress = Math.min(i + BATCH_SIZE, chunks.length);
    console.log(`  Processed ${progress}/${chunks.length} chunks (${Math.round((progress / chunks.length) * 100)}%)`);

    // Rate Limit 완화 딜레이
    await new Promise(r => setTimeout(r, 200));
  }

  await pool.query(`UPDATE documents SET status = 'completed' WHERE document_id = $1`, [documentId]);
  console.log(`✅ File ${fileName} successfully processed and stored!`);
}

async function main() {
  console.log(`=== Insurance Policy PDF Ingestion Pipeline ===`);
  console.log(`Database: ${process.env.DB_NAME} (${process.env.DB_HOST})`);
  console.log(`GCS Bucket: gs://${GCS_BUCKET}`);
  console.log(`Embedding Model: ${OPENAI_MODEL} (${EMBEDDING_DIM}d)\n`);

  const rawdataDir = path.join(__dirname, '..', 'rawdata');
  const files = fs.readdirSync(rawdataDir).filter(f => f.endsWith('.pdf'));

  // 명령행 인자로 특정 파일만 지정한 경우 (예: node ingest.js P02_현대두배암_상품요약서_20260701.pdf)
  const targetArg = process.argv[2];
  const targetFiles = targetArg ? files.filter(f => f.includes(targetArg)) : files;

  console.log(`Found ${targetFiles.length} target PDF files:`);
  targetFiles.forEach(f => console.log(` - ${f}`));

  for (const file of targetFiles) {
    const fullPath = path.join(rawdataDir, file);
    try {
      await processFile(fullPath);
    } catch (err) {
      console.error(`❌ Error processing ${file}:`, err);
    }
  }

  console.log(`\n🎉 Ingestion finished! Verifying chunks count...`);
  const countRes = await pool.query(`
    SELECT
      p.product_id,
      p.product_name,
      d.doc_type,
      d.file_name,
      COUNT(c.chunk_id) AS chunks_count
    FROM documents d
    JOIN products p ON d.product_id = p.product_id
    LEFT JOIN chunks c ON d.document_id = c.document_id
    GROUP BY p.product_id, p.product_name, d.doc_type, d.file_name
    ORDER BY p.product_id, d.doc_type;
  `);
  console.table(countRes.rows);

  await pool.end();
}

main().catch(err => {
  console.error('Fatal Pipeline Error:', err);
  process.exit(1);
});
