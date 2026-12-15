// 상품요약서 보조 색인(후보 17)
// 상품요약서의 긴 표 조항은 담보가 여러 개 섞여 있어 "○○ 보장이 있는지" 질문과 거리가 멀게 잡힌다.
// 조항을 짧은 조각으로 다시 임베딩해 두고, 기존 검색에 없던 조항 1개를 뒤에 더할 때만 쓴다(기존 결과는 그대로).
import type { Clause } from '@/types/sales';

export const PIECE_TARGET_CHARS = 150;
/** 조각 거리가 기존 검색 5위 거리보다 이만큼 이상 가까워야 붙인다 */
export const AUX_MARGIN = 0.02;

export interface SummaryPiece {
  clauseId: string;
  productId: string;
  pieceIndex: number;
  text: string;
  embedText: string;
}

/** 낱말 경계에서 150자 안팎으로 자르고, 앞 조각의 끝 1/3을 겹친다 */
export function splitPieces(text: string, target = PIECE_TARGET_CHARS): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    let j = i;
    let len = 0;
    while (j < words.length && len < target) len += words[j++].length + 1;
    out.push(words.slice(i, j).join(' '));
    if (j >= words.length) break;
    let k = j;
    let back = 0;
    while (k > i + 1 && back < target / 3) back += words[--k].length + 1;
    i = k;
  }
  return out;
}

export function buildSummaryPieces(clauses: Clause[]): SummaryPiece[] {
  return clauses
    .filter((c) => c.doc === '상품요약서')
    .flatMap((c) => {
      const section = (c as Clause & { section?: string }).section;
      const head = `title: ${section ? `${section} · ` : ''}${c.clauseNo} ${c.title} | text: `;
      return splitPieces(c.text).map((text, pieceIndex) => ({
        clauseId: c.clauseId,
        productId: c.productId,
        pieceIndex,
        text,
        embedText: head + text,
      }));
    });
}

/** 붙일 조항 하나를 고른다. rows는 거리 오름차순. 없으면 null */
export function pickAuxClause(
  rows: { clause_id: string; distance: number }[],
  selected: string[],
  fifthDistance: number | undefined
): { clauseId: string; distance: number } | null {
  if (fifthDistance === undefined) return null;
  const top = rows.find((r) => !selected.includes(r.clause_id));
  if (!top || Number(top.distance) > fifthDistance - AUX_MARGIN) return null;
  return { clauseId: top.clause_id, distance: Number(top.distance) };
}
