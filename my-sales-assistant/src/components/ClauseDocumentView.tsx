'use client';

import * as React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { circled, resolveFocus, type ClauseDocument, type DocClause } from '@/lib/full-clause-view';

export const RELATED_MARK = 'rounded-[4px] bg-[#DCE8FF] px-0.5 py-0.5 text-[var(--text)] underline decoration-[var(--primary)] decoration-1 underline-offset-4';
const QUOTE_MARK = 'rounded-[4px] bg-[var(--highlight)] px-1 py-0.5 font-semibold text-[var(--text)]';

/** 근거 번호 꼬리표 */
export function EvBadge({ no }: { no: number }) {
  return (
    <span
      aria-label={`근거 ${no}번`}
      className="mr-1 inline-flex h-[18px] min-w-[18px] select-none items-center justify-center rounded-full bg-[var(--primary)] px-1 align-[1px] text-[11px] leading-none font-bold text-white"
    >
      {circled(no)}
    </span>
  );
}

const ClauseItem = React.memo(function ClauseItem({
  dc,
  open,
  flashKey,
  showDocHead,
  onToggle,
}: {
  dc: DocClause;
  open: boolean;
  flashKey: string | null;
  showDocHead: boolean;
  onToggle: (clauseId: string) => void;
}) {
  const { clause } = dc;
  const firstMarkIdx = dc.parts.findIndex((p) => p.kind !== 0);
  // 번호 꼬리표는 첫 표시 앞에 둔다. 표시가 없는 근거 조항은 제목에 둔다
  const badgeOnTitle = dc.evNo > 0 && !dc.hasMarks;
  const flash = (key?: string) => (key && key === flashKey ? 'clause-mark-flash' : '');
  return (
    <section data-clause={clause.clauseId} className="border-b border-[var(--line)] last:border-b-0">
      {showDocHead && (
        <h3 className="bg-[var(--gray)] px-4 py-2 text-[13px] font-bold text-[var(--text)]">{clause.doc}</h3>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(clause.clauseId)}
        className="flex w-full items-start gap-1.5 px-4 py-2.5 text-left hover:bg-[var(--gray)]"
      >
        {open ? (
          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-mute)]" aria-hidden="true" />
        ) : (
          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-mute)]" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 text-[14px] font-semibold text-[var(--text)]">
          {badgeOnTitle && <EvBadge no={dc.evNo} />}
          {clause.clauseNo}({clause.title})
          <span className="ml-1.5 text-[12px] font-normal text-[var(--text-mute)]">
            {clause.section && clause.section !== clause.doc ? `${clause.section} · ` : ''}
            {clause.page}쪽
          </span>
          {dc.reviewed && (
            <span className="ml-1.5 inline-block rounded-[5px] bg-[var(--gray)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-sub)] ring-1 ring-[var(--line)]">
              검토한 조항
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 pl-[38px] text-[15px] leading-[1.7] whitespace-pre-wrap text-[var(--text)]">
          {dc.parts.map((p, i) =>
            p.kind === 0 ? (
              <React.Fragment key={i}>{p.text}</React.Fragment>
            ) : (
              <React.Fragment key={i}>
                {i === firstMarkIdx && dc.evNo > 0 && <EvBadge no={dc.evNo} />}
                <mark data-mark={p.key} className={cn(p.kind === 2 ? QUOTE_MARK : RELATED_MARK, flash(p.key))}>
                  {p.text}
                </mark>
              </React.Fragment>
            )
          )}
          {dc.missing.length > 0 && (
            <span className="mt-3 block space-y-1 border-t border-[var(--line)] pt-3">
              <span className="block text-[12px] font-semibold text-[var(--primary)]">
                {firstMarkIdx < 0 && dc.evNo > 0 && <EvBadge no={dc.evNo} />}
                함께 확인할 문장(원문 위치를 찾지 못해 따로 표시)
              </span>
              {dc.missing.map((m) => (
                <mark key={m.key} data-mark={m.key} className={cn(RELATED_MARK, 'block', flash(m.key))}>
                  {m.text}
                </mark>
              ))}
            </span>
          )}
        </div>
      )}
    </section>
  );
});

interface Props {
  doc: ClauseDocument;
  /** 지금 보는 표시 위치 키(표시 키 또는 조항 ID)와 이동 요청 번호 */
  focusKey: string;
  focusSeq: number;
  /** true면 모든 조항을 펼친 상태(넓은 화면) */
  allOpen?: boolean;
  /** 스크롤이 일어나는 바깥 요소 */
  scrollRef: React.RefObject<HTMLElement | null>;
}

/** 상품 전체 조항 목록. 표시가 있는 조항만 처음부터 펼친다 */
export function ClauseDocumentView({ doc, focusKey, focusSeq, allOpen = false, scrollRef }: Props) {
  const [expanded, setExpanded] = React.useState<Set<string>>(
    () => new Set(doc.clauses.filter((c) => c.hasMarks).map((c) => c.clause.clauseId))
  );
  const [flash, setFlash] = React.useState<{ key: string; seq: number } | null>(null);
  const [seenSeq, setSeenSeq] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const doneSeq = React.useRef(-1);

  const onToggle = React.useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  // 이동 요청이 오면 그 조항을 펼치고 깜빡일 표시를 정한다(렌더 중 상태 갱신: 같은 렌더에서 바로 반영됨)
  if (seenSeq !== focusSeq) {
    setSeenSeq(focusSeq);
    const target = resolveFocus(doc, focusKey);
    if (target) {
      if (!expanded.has(target.clauseId)) setExpanded(new Set(expanded).add(target.clauseId));
      setFlash(target.markKey ? { key: target.markKey, seq: focusSeq } : null);
    }
  }

  // 펼쳐진 화면이 그려진 뒤 그 표시로 스크롤한다
  React.useEffect(() => {
    const target = resolveFocus(doc, focusKey);
    const root = rootRef.current;
    const sc = scrollRef.current;
    if (!target || !root || !sc || doneSeq.current === focusSeq) return;
    const el = target.markKey
      ? root.querySelector<HTMLElement>(`[data-mark="${target.markKey}"]`)
      : root.querySelector<HTMLElement>(`[data-clause="${target.clauseId}"]`);
    if (!el) return;
    doneSeq.current = focusSeq;
    const er = el.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    const offset = er.top - sr.top;
    const top = er.height > sc.clientHeight * 0.6 ? offset - 24 : offset - (sc.clientHeight - er.height) / 2;
    sc.scrollTo({ top: Math.max(0, sc.scrollTop + top) });
  });

  // 깜빡임은 1초 남짓 뒤에 끈다
  React.useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash((f) => (f === flash ? null : f)), 1200);
    return () => clearTimeout(t);
  }, [flash]);

  return (
    <div ref={rootRef}>
      {doc.clauses.map((dc, i) => {
        const showDocHead = i === 0 || doc.clauses[i - 1].clause.doc !== dc.clause.doc;
        return (
          <ClauseItem
            key={dc.clause.clauseId}
            dc={dc}
            open={allOpen || expanded.has(dc.clause.clauseId)}
            flashKey={flash && dc.hasMarks ? flash.key : null}
            showDocHead={showDocHead}
            onToggle={onToggle}
          />
        );
      })}
    </div>
  );
}

/** '표시 n/m ▲▼'. 노랑·파랑 표시를 원문 순서로 센다 */
export function MarkNav({ doc, focusKey, onFocus }: { doc: ClauseDocument; focusKey: string; onFocus: (key: string) => void }) {
  const total = doc.marks.length;
  const cur = resolveFocus(doc, focusKey)?.markIndex ?? -1;
  const go = (i: number) => { if (i >= 0 && i < total) onFocus(doc.marks[i].key); };
  const btn = 'inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)] hover:bg-[var(--gray)] disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="표시 이동">
      <span className="text-[13px] font-semibold text-[var(--text)]" data-mark-count>
        표시 {cur >= 0 ? cur + 1 : '-'}/{total}
      </span>
      <button type="button" className={btn} aria-label="이전 표시" disabled={total === 0 || cur === 0} onClick={() => go(cur < 0 ? total - 1 : cur - 1)}>▲</button>
      <button type="button" className={btn} aria-label="다음 표시" disabled={total === 0 || cur === total - 1} onClick={() => go(cur + 1)}>▼</button>
    </div>
  );
}

/** 범례: 노랑·파랑 설명과 번호 설명 한 줄 */
export function ClauseLegend({ doc, hasEvidence, hasReviewed }: { doc: ClauseDocument; hasEvidence: boolean; hasReviewed: boolean }) {
  const row = 'flex items-center gap-2 text-[12px] text-[var(--text-sub)]';
  return (
    <>
      {doc.hasYellow && (
        <div className={row}>
          <span className="inline-block h-3.5 w-3.5 rounded-[3px] border border-[var(--warn-line)] bg-[var(--highlight)]" aria-hidden="true" />
          <span>노란 표시: 답변에 사용한 문장</span>
        </div>
      )}
      {doc.hasBlue && (
        <div className={row}>
          <span className="inline-block h-3.5 w-3.5 rounded-[3px] border border-[var(--primary)] bg-[#DCE8FF]" aria-hidden="true" />
          <span>파란 표시: 함께 확인할 문장</span>
        </div>
      )}
      {hasEvidence && (
        <div className={row}>
          <EvBadge no={1} />
          <span>번호: 답변 카드 근거 번호와 같습니다</span>
        </div>
      )}
      {hasReviewed && (
        <div className={row}>
          <span className="rounded-[5px] bg-[var(--gray)] px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-[var(--line)]">검토한 조항</span>
          <span>답할 때 검토했지만 인용하지 않은 조항</span>
        </div>
      )}
    </>
  );
}
