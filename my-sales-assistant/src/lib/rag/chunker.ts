import type { Clause } from '@/types/sales';

export interface ClauseChunk {
  chunkId?: string;
  clauseId: string;
  productId: string;
  doc: string;
  section?: string;
  clauseNo: string;
  title: string;
  page: number;
  pageEnd?: number;
  chunkIndex?: number;
  text: string;
  embedText?: string;
}

/**
 * 긴 조항을 분할하는 기준 길이 (글자 수)
 * spec_backend.md 10장 결정 3 기준: 1,500자
 */
export const MAX_CHUNK_LENGTH = 1500;

/**
 * 단일 조항을 조각으로 분할
 * 규칙:
 * 1. 조항 경계를 넘지 않음
 * 2. 1,500자 이하의 조항은 분할하지 않고 단일 조각으로 유지
 * 3. 1,500자를 초과하는 긴 조항만 문단(\n\n) 또는 줄바꿈(\n), 마침표 단위로 분할
 * 4. 모든 조각은 원본 조항의 clauseId, productId, doc, clauseNo, title, page를 그대로 유지
 */
export function chunkClause(clause: Clause, maxLength: number = MAX_CHUNK_LENGTH): ClauseChunk[] {
  const text = clause.text || '';
  
  // 1,500자 이하이거나 텍스트가 비어 있는 경우 단일 조각으로 반환
  if (text.length <= maxLength) {
    return [
      {
        clauseId: clause.clauseId,
        productId: clause.productId,
        doc: clause.doc,
        clauseNo: clause.clauseNo,
        title: clause.title,
        page: clause.page,
        chunkIndex: 0,
        text,
      },
    ];
  }

  // 1,500자 초과 시: 문단 단위 분할 시도
  const paragraphs = text.split(/\n+/);
  const chunks: string[] = [];
  let currentChunk = '';

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;

    if (!currentChunk) {
      currentChunk = trimmedPara;
    } else if ((currentChunk + '\n' + trimmedPara).length <= maxLength) {
      currentChunk += '\n' + trimmedPara;
    } else {
      chunks.push(currentChunk);
      currentChunk = trimmedPara;
    }
  }

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  // 만약 단일 문단 자체가 maxLength를 초과하여 chunk가 1개뿐이거나 여전히 긴 경우 문장 단위 분할
  const finalChunks: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length <= maxLength) {
      finalChunks.push(chunk);
    } else {
      // 문장 단위(. )로 쪼개기
      const sentences = chunk.split(/(?<=\.\s+)/);
      let subChunk = '';
      for (const sent of sentences) {
        if (!subChunk) {
          subChunk = sent;
        } else if ((subChunk + sent).length <= maxLength) {
          subChunk += sent;
        } else {
          finalChunks.push(subChunk.trim());
          subChunk = sent;
        }
      }
      if (subChunk.trim()) {
        finalChunks.push(subChunk.trim());
      }
    }
  }

  return finalChunks.map((chunkText, index) => ({
    clauseId: clause.clauseId,
    productId: clause.productId,
    doc: clause.doc,
    clauseNo: clause.clauseNo,
    title: clause.title,
    page: clause.page,
    chunkIndex: index,
    text: chunkText,
  }));
}

/**
 * 전체 조항 목록을 청킹
 */
export function chunkAllClauses(clauses: Clause[], maxLength: number = MAX_CHUNK_LENGTH): ClauseChunk[] {
  const result: ClauseChunk[] = [];
  for (const clause of clauses) {
    const chunks = chunkClause(clause, maxLength);
    result.push(...chunks);
  }
  return result;
}

/**
 * 임베딩 생성용 텍스트 포맷
 * 앞말 포맷: "title: {section} · {clauseNo} {title} | text: {embedText}"
 */
export function formatEmbeddingText(chunk: {
  section?: string;
  clauseNo: string;
  title: string;
  embedText?: string;
  text?: string;
}): string {
  const sectionPart = chunk.section ? `${chunk.section} · ` : '';
  const textPart = chunk.embedText || chunk.text || '';
  return `title: ${sectionPart}${chunk.clauseNo} ${chunk.title} | text: ${textPart}`;
}
