// 전체 원문 보기: 상품의 모든 조항을 문서 순서로 놓고, 지금 고른 답변 카드의 근거를 표시한다.
// 표시 계산은 markClauseText를 그대로 쓰고, 여기서는 배치·번호·위치 키만 만든다.
import type { Clause, EvidenceItem } from '@/types/sales';
import { getClauses } from '@/lib/db';
import { markClauseText, type MarkPart } from '@/lib/clause-marks';

export interface DocPart extends MarkPart {
  /** 표시(노랑·파랑)일 때만. `조항ID#순번` */
  key?: string;
}

export interface DocClause {
  clause: Clause;
  /** 근거 번호(1부터). 이 답변의 근거가 아니면 0 */
  evNo: number;
  /** 답할 때 검토했지만 인용하지 않은 조항 */
  reviewed: boolean;
  parts: DocPart[];
  /** 원문 위치를 찾지 못한 함께 확인할 문장과 위치 키 */
  missing: { key: string; text: string }[];
  /** 표시가 하나라도 있으면 true */
  hasMarks: boolean;
}

export interface MarkRef { key: string; clauseId: string; kind: 1 | 2 }

export interface ClauseDocument {
  clauses: DocClause[];
  /** 문서 순서의 표시 목록 */
  marks: MarkRef[];
  /** 표시 종류별 유무(범례용) */
  hasYellow: boolean;
  hasBlue: boolean;
}

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
/** 근거 번호 글자. 20개를 넘으면 (21)처럼 쓴다 */
export const circled = (n: number) => (n >= 1 && n <= 20 ? CIRCLED[n - 1] : `(${n})`);

export function buildClauseDocument(productId: string, group: EvidenceItem[], more: EvidenceItem[]): ClauseDocument {
  const evByClause = new Map<string, { ev: EvidenceItem; no: number }>();
  group.forEach((ev, i) => { if (!evByClause.has(ev.clauseId)) evByClause.set(ev.clauseId, { ev, no: i + 1 }); });
  const reviewedIds = new Set(more.map((m) => m.clauseId));
  const marks: MarkRef[] = [];
  const clauses = getClauses(productId).map<DocClause>((clause) => {
    const hit = evByClause.get(clause.clauseId);
    const base = { clause, evNo: hit?.no ?? 0, reviewed: !hit && reviewedIds.has(clause.clauseId) };
    if (!hit) return { ...base, parts: [{ kind: 0, text: clause.text }], missing: [], hasMarks: false };
    const r = markClauseText(clause.text, hit.ev.quotes ?? hit.ev.quote, hit.ev.relatedSentences ?? []);
    let n = 0;
    const parts = r.parts.map<DocPart>((p) => {
      if (p.kind === 0) return p;
      const key = `${clause.clauseId}#${n++}`;
      marks.push({ key, clauseId: clause.clauseId, kind: p.kind });
      return { ...p, key };
    });
    const missing = r.missing.map((text, i) => {
      const key = `${clause.clauseId}#m${i}`;
      marks.push({ key, clauseId: clause.clauseId, kind: 1 });
      return { key, text };
    });
    return { ...base, parts, missing, hasMarks: n > 0 || missing.length > 0 };
  });
  return {
    clauses,
    marks,
    hasYellow: marks.some((m) => m.kind === 2),
    hasBlue: marks.some((m) => m.kind === 1),
  };
}

/** 위치 키를 실제 이동 대상으로 바꾼다. 조항 ID만 오면 그 조항의 첫 표시(없으면 조항 제목) */
export function resolveFocus(doc: ClauseDocument, key: string): { clauseId: string; markKey: string | null; markIndex: number } | null {
  if (!key) return null;
  const idx = doc.marks.findIndex((m) => m.key === key);
  if (idx >= 0) return { clauseId: doc.marks[idx].clauseId, markKey: key, markIndex: idx };
  const first = doc.marks.findIndex((m) => m.clauseId === key);
  if (first >= 0) return { clauseId: key, markKey: doc.marks[first].key, markIndex: first };
  return doc.clauses.some((c) => c.clause.clauseId === key) ? { clauseId: key, markKey: null, markIndex: -1 } : null;
}
