'use client';

import * as React from 'react';
import { BookOpen, ExternalLink, Maximize2, X } from 'lucide-react';
import type { Clause, EvidenceItem, Product } from '@/types/sales';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { buildClauseDocument } from '@/lib/full-clause-view';
import { ClauseDocumentView, ClauseLegend, MarkNav } from '@/components/ClauseDocumentView';
import { FullClauseOverlay } from '@/components/FullClauseOverlay';

/** 지금 열린 답변 카드의 근거 묶음. id가 같으면 같은 카드다 */
export interface EvidenceView {
  id: number;
  group: EvidenceItem[];
  more: EvidenceItem[];
}

interface EvidencePanelProps {
  selectedProduct: Product | null;
  activeEvidence: EvidenceItem | null;
  activeClause: Clause | null;
  activeClauseProduct: Product | null;
  evidenceView: EvidenceView | null;
  focusKey: string;
  focusSeq: number;
  onFocusMark: (key: string) => void;
  onCloseClause: () => void;
  onGoToClauseViewer: (productId?: string) => void;
}

// 1280px(xl) 이상이면 오른쪽 고정 패널, 미만이면 서랍. 한쪽만 그려 긴 원문을 두 번 만들지 않는다
const WIDE_QUERY = '(min-width: 1280px)';
function useIsWide() {
  return React.useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE_QUERY);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false
  );
}

export function EvidencePanel({
  selectedProduct,
  activeEvidence,
  activeClause,
  activeClauseProduct,
  evidenceView,
  focusKey,
  focusSeq,
  onFocusMark,
  onCloseClause,
  onGoToClauseViewer,
}: EvidencePanelProps) {
  const isWide = useIsWide();
  // 넓게 보기를 연 답변 카드의 id. 다른 카드·닫기로 바뀌면 자동으로 꺼진다
  const [wideFor, setWideFor] = React.useState<number | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [pdfNoticeClauseId, setPdfNoticeClauseId] = React.useState<
    string | null
  >(null);

  const pdfNotice =
    Boolean(activeClauseProduct) && pdfNoticeClauseId === activeClauseProduct?.id;
  const isClauseOpen = Boolean(
    activeClause && activeEvidence && activeClauseProduct && evidenceView
  );
  const productId = activeClauseProduct?.id ?? '';
  // 상품 전체 조항과 표시 위치. 답변 카드(또는 상품)가 바뀔 때만 다시 계산한다
  const doc = React.useMemo(
    () => (evidenceView && productId ? buildClauseDocument(productId, evidenceView.group, evidenceView.more) : null),
    [evidenceView, productId]
  );
  const showWide = isWide && isClauseOpen && wideFor === evidenceView?.id;

  const renderPanelContent = () => {
    if (!isClauseOpen || !doc || !evidenceView || !activeClauseProduct) {
      return (
        <div className="flex h-full flex-col justify-between p-6">
          <div className="space-y-4">
            <h2 className="text-[16px] font-bold text-[var(--text)]">
              원문 근거
            </h2>
            <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-4 text-[14px] text-[var(--text-sub)]">
              <p>
                답변의 [원문 보기]를 누르면 해당 약관 조항이 여기에 열립니다.
              </p>
              <p>AI 답변 없이 약관을 직접 볼 수도 있습니다.</p>
              {selectedProduct && (
                <p className="pt-1 text-[13px] font-medium text-[var(--text)]">
                  등록 자료: {selectedProduct.docs.join(', ')}
                </p>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => onGoToClauseViewer(selectedProduct?.id)}
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>약관 보기로 이동</span>
            </Button>
          </div>
        </div>
      );
    }

    const isRealPdfUrl = /^https?:\/\//i.test(activeClauseProduct.pdfUrl);

    return (
      <div className="flex h-full flex-col">
        {/* 상단 메타 */}
        <div className="border-b border-[var(--line)] bg-[var(--surface)] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-[16px] font-bold text-[var(--text)]">
                {activeClauseProduct.name} · 약관 전체
              </h2>
              <p className="text-[12px] text-[var(--text-sub)]">
                버전 {activeClauseProduct.version} · 기준일{' '}
                {activeClauseProduct.baseDate}
              </p>
              <p className="text-[12px] text-[var(--text-mute)]">
                출처: {activeClauseProduct.company} 공시실 (공개 자료)
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {/* 1280px 미만 서랍은 이미 화면 대부분을 덮으므로 넓게 보기를 숨긴다 */}
              {isWide && (
                <Button variant="outline" size="sm" onClick={() => setWideFor(evidenceView.id)}>
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  <span>넓게 보기</span>
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={onCloseClause}>
                <X className="h-4 w-4" aria-hidden="true" />
                <span>닫기</span>
              </Button>
            </div>
          </div>
          <div className="mt-3">
            <MarkNav doc={doc} focusKey={focusKey} onFocus={onFocusMark} />
          </div>
        </div>

        {/* 상품 전체 조항 (표시가 있는 조항만 펼침) */}
        <div ref={scrollRef} data-panel-scroll className="flex-1 overflow-y-auto">
          <ClauseDocumentView key={evidenceView.id} doc={doc} focusKey={focusKey} focusSeq={focusSeq} scrollRef={scrollRef} />
        </div>

        {/* 하단 범례 + PDF 링크 */}
        <div className="space-y-2.5 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-4">
          <ClauseLegend
            doc={doc}
            hasEvidence={evidenceView.group.length > 0}
            hasReviewed={doc.clauses.some((c) => c.reviewed)}
          />

          {isRealPdfUrl ? (
            <a
              href={activeClauseProduct.pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--primary)] hover:bg-[var(--primary-bg)]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>공시실 PDF 열기</span>
            </a>
          ) : (
            <div className="space-y-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setPdfNoticeClauseId(activeClauseProduct.id)
                }
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>공시실 PDF 열기</span>
              </Button>
              {pdfNotice && (
                <p className="text-[12px] text-[var(--text-mute)]">
                  {activeClauseProduct.pdfUrl} (조항 원문을 표시 중이며 PDF 주소는 참고용입니다.)
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* 데스크톱 (1280px 이상: 고정 패널, 1440 기준 448px / 1280 기준 360px) */}
      <aside
        aria-label="원문 근거 패널"
        className="hidden h-full shrink-0 border-l border-[var(--line)] bg-[var(--surface)] xl:block xl:w-[360px] min-[1400px]:w-[448px]"
      >
        {isWide && renderPanelContent()}
      </aside>

      {/* 1280px 미만: 조항이 열렸을 때 오른쪽 서랍으로 표시 */}
      {isClauseOpen && !isWide && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30 xl:hidden">
          <div
            className="flex-1"
            onClick={onCloseClause}
            aria-hidden="true"
          />
          <aside
            aria-label="원문 근거 서랍"
            className={cn(
              'h-full w-full max-w-[448px] border-l border-[var(--line)] bg-[var(--surface)]'
            )}
          >
            {renderPanelContent()}
          </aside>
        </div>
      )}

      {showWide && doc && evidenceView && activeClauseProduct && (
        <FullClauseOverlay
          product={activeClauseProduct}
          doc={doc}
          group={evidenceView.group}
          hasReviewed={doc.clauses.some((c) => c.reviewed)}
          focusKey={focusKey}
          focusSeq={focusSeq}
          onFocus={onFocusMark}
          onBack={() => setWideFor(null)}
        />
      )}
    </>
  );
}
