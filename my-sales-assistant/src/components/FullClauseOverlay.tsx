'use client';

import * as React from 'react';
import { Minimize2 } from 'lucide-react';
import type { EvidenceItem, Product } from '@/types/sales';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { circled, type ClauseDocument } from '@/lib/full-clause-view';
import { ClauseDocumentView, ClauseLegend, MarkNav } from '@/components/ClauseDocumentView';

interface Props {
  product: Product;
  doc: ClauseDocument;
  group: EvidenceItem[];
  hasReviewed: boolean;
  focusKey: string;
  focusSeq: number;
  onFocus: (key: string) => void;
  onBack: () => void;
}

const quoteLine = (ev: EvidenceItem) => {
  const q = ev.relatedOnly ? ev.relatedSentences?.[0] : ev.quotes?.[0] ?? ev.quote;
  const t = (q ?? '').replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
};

/** 넓은 화면: 상품 전체를 모두 펼쳐 놓고, 왼쪽에 근거 목록, 스크롤바 옆에 표시 위치 점을 둔다 */
export function FullClauseOverlay({ product, doc, group, hasReviewed, focusKey, focusSeq, onFocus, onBack }: Props) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [dots, setDots] = React.useState<{ key: string; kind: 1 | 2; pos: number }[]>([]);

  // 표시 위치를 문서 전체 길이 대비 비율로 계산해 점으로 보여 준다
  React.useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => {
      const base = content.getBoundingClientRect().top;
      const h = content.scrollHeight || 1;
      setDots(
        doc.marks.flatMap((m) => {
          const el = content.querySelector<HTMLElement>(`[data-mark="${m.key}"]`);
          return el ? [{ key: m.key, kind: m.kind, pos: (el.getBoundingClientRect().top - base) / h }] : [];
        })
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    return () => ro.disconnect();
  }, [doc]);

  // Esc는 패널로 돌아가기(원문 패널 닫기까지 가지 않게 먼저 처리)
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // App의 Esc 처리(원문 패널 닫기)가 건너뛰도록 표시
      e.stopImmediatePropagation();
      onBack();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [onBack]);

  const curKey = (() => {
    const i = doc.marks.findIndex((m) => m.key === focusKey);
    return i >= 0 ? doc.marks[i].key : doc.marks.find((m) => m.clauseId === focusKey)?.key ?? '';
  })();

  return (
    <div role="dialog" aria-label="전체 원문 보기" className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--surface)] px-6 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-[16px] font-bold text-[var(--text)]">{product.name} · 약관 전체</h2>
          <p className="text-[12px] text-[var(--text-sub)]">
            버전 {product.version} · 기준일 {product.baseDate} · 출처: {product.company} 공시실 (공개 자료)
          </p>
        </div>
        <div className="flex items-center gap-4">
          <MarkNav doc={doc} focusKey={focusKey} onFocus={onFocus} />
          <Button variant="outline" size="sm" onClick={onBack}>
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
            <span>패널로 돌아가기</span>
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside aria-label="근거 목록" className="flex w-[300px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface)]">
          <div className="flex-1 space-y-2 overflow-y-auto p-4">
            <h3 className="text-[13px] font-semibold text-[var(--text-sub)]">관련 근거</h3>
            {group.length === 0 && <p className="text-[13px] text-[var(--text-sub)]">이 답변에는 인용한 근거가 없습니다.</p>}
            {group.map((ev, i) => {
              const active = doc.marks.find((m) => m.key === curKey)?.clauseId === ev.clauseId;
              return (
                <button
                  key={`${ev.clauseId}-${i}`}
                  type="button"
                  data-ev-item={i + 1}
                  onClick={() => onFocus(ev.clauseId)}
                  className={cn(
                    'w-full rounded-[10px] px-3 py-2 text-left transition-colors',
                    active ? 'border-[1.5px] border-[var(--primary)] bg-[var(--primary-bg)]' : 'border border-[var(--line)] bg-[var(--gray)] hover:bg-[var(--primary-bg)]'
                  )}
                >
                  <span className="block text-[13px] font-semibold text-[var(--text)]">
                    <span className="mr-1 text-[var(--primary)]">{circled(i + 1)}</span>
                    {ev.clauseNo}({ev.title}) · {ev.page}쪽
                  </span>
                  {quoteLine(ev) && <span className="mt-0.5 block text-[12px] text-[var(--text-sub)]">“{quoteLine(ev)}”</span>}
                </button>
              );
            })}
          </div>
          <div className="space-y-2 border-t border-[var(--line)] px-4 py-3">
            <ClauseLegend doc={doc} hasEvidence={group.length > 0} hasReviewed={hasReviewed} />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 justify-center">
          <div ref={scrollRef} data-wide-scroll className="h-full min-w-0 flex-1 overflow-y-auto">
            <div ref={contentRef} className="relative mx-auto my-4 max-w-[860px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <ClauseDocumentView doc={doc} focusKey={focusKey} focusSeq={focusSeq} allOpen scrollRef={scrollRef} />
            </div>
          </div>
          {/* 스크롤바 옆 표시 위치 점 */}
          <div className="relative w-[14px] shrink-0 border-l border-[var(--line)] bg-[var(--surface)]" aria-label="표시 위치" data-dot-rail>
            {dots.map((d) => (
              <button
                key={d.key}
                type="button"
                data-dot={d.key}
                aria-label={d.kind === 2 ? '노란 표시로 이동' : '파란 표시로 이동'}
                onClick={() => onFocus(d.key)}
                style={{ top: `calc(${(d.pos * 100).toFixed(2)}% )` }}
                className={cn(
                  'absolute left-1/2 h-[9px] w-[9px] -translate-x-1/2 rounded-full border',
                  d.kind === 2 ? 'border-[var(--warn-line)] bg-[#F2C500]' : 'border-[var(--primary)] bg-[#7FA3F0]',
                  d.key === curKey && 'ring-2 ring-[var(--text)] ring-offset-1'
                )}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
