// 근거 표시용 정리. 답변 내용과 인용 자체는 바꾸지 않는다.
import type { EvidenceItem, MustCheckItem, RelatedTextItem } from '@/types/sales';

/** 같은 조항의 인용을 한 칸으로 묶는다. 순서는 처음 나온 순서, 인용문은 quotes에 모두 남긴다 */
export function groupEvidence(evidence: EvidenceItem[]): EvidenceItem[] {
  const groups = new Map<string, EvidenceItem & { quotes: string[] }>();
  for (const ev of evidence) {
    const g = groups.get(ev.clauseId);
    if (!g) groups.set(ev.clauseId, { ...ev, quotes: [ev.quote] });
    else if (!g.quotes.includes(ev.quote)) g.quotes.push(ev.quote);
  }
  return [...groups.values()];
}

/** 답변할 때 검토했지만 근거 칸에 나오지 않는 조항. 받은 순서를 지킨다 */
export function moreClauseIds(
  passed: Iterable<string>,
  evidence: Pick<EvidenceItem, 'clauseId'>[],
  related: Pick<RelatedTextItem, 'clauseId'>[]
): string[] {
  const shown = new Set([...evidence, ...related].map((x) => x.clauseId));
  return [...new Set(passed)].filter((id) => !shown.has(id));
}

const squash = (s: string) => s.replace(/\s+/g, '');

/** 짝 조항의 조건 문장을 근거 칸에 붙인다. 칸이 없으면 새로 만든다. 같은 문장이 이미 인용됐으면 겹쳐 쓰지 않는다 */
export function addMustCheck(items: EvidenceItem[], mustCheck: MustCheckItem[], productId: string, maxQuote: number): EvidenceItem[] {
  const out = [...items];
  for (const m of mustCheck) {
    const i = out.findIndex((x) => x.clauseId === m.clauseId);
    if (i < 0) {
      out.push({ clauseId: m.clauseId, productId, doc: m.doc, clauseNo: m.clauseNo, title: m.title, page: m.page, quote: '', relatedSentences: [m.sentence], relatedOnly: true, mustCheck: m.sentence });
      continue;
    }
    const it = out[i];
    const quoted = (it.quotes ?? [it.quote]).some((q) => q.length <= maxQuote && squash(q).includes(squash(m.sentence)));
    if (quoted) continue;
    const related = it.relatedSentences ?? [];
    const known = related.some((s) => squash(s).includes(squash(m.sentence)));
    out[i] = { ...it, mustCheck: m.sentence, relatedSentences: known ? related : [...related, m.sentence] };
  }
  return out;
}
