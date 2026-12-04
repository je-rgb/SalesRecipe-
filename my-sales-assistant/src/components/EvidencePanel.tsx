'use client';

import * as React from 'react';
import { BookOpen, ExternalLink, X } from 'lucide-react';
import type { Clause, EvidenceItem, Product } from '@/types/sales';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EvidencePanelProps {
  selectedProduct: Product | null;
  activeEvidence: EvidenceItem | null;
  activeClause: Clause | null;
  activeClauseProduct: Product | null;
  onCloseClause: () => void;
  onGoToClauseViewer: (productId?: string) => void;
}

function HighlightedClauseText({
  text,
  quote,
}: {
  text: string;
  quote: string;
}) {
  if (!quote || !text.includes(quote)) {
    return <span>{text}</span>;
  }
  const idx = text.indexOf(quote);
  const before = text.slice(0, idx);
  const after = text.slice(idx + quote.length);
  return (
    <span>
      {before}
      <mark className="rounded-[4px] bg-[var(--highlight)] px-1 py-0.5 font-semibold text-[var(--text)]">
        {quote}
      </mark>
      {after}
    </span>
  );
}

export function EvidencePanel({
  selectedProduct,
  activeEvidence,
  activeClause,
  activeClauseProduct,
  onCloseClause,
  onGoToClauseViewer,
}: EvidencePanelProps) {
  const [pdfNoticeClauseId, setPdfNoticeClauseId] = React.useState<
    string | null
  >(null);

  const pdfNotice =
    Boolean(activeClause) && pdfNoticeClauseId === activeClause?.clauseId;
  const isClauseOpen = Boolean(
    activeClause && activeEvidence && activeClauseProduct
  );

  const renderPanelContent = () => {
    if (!isClauseOpen || !activeClause || !activeEvidence || !activeClauseProduct) {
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
                {activeClauseProduct.name} · {activeClause.doc}
              </h2>
              <p className="text-[12px] text-[var(--text-sub)]">
                버전 {activeClauseProduct.version} · 기준일{' '}
                {activeClauseProduct.baseDate} · {activeClause.page}쪽
              </p>
              <p className="text-[12px] text-[var(--text-mute)]">
                출처: {activeClauseProduct.company} 공시실 (공개 자료)
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={onCloseClause}>
              <X className="h-4 w-4" aria-hidden="true" />
              <span>닫기</span>
            </Button>
          </div>
        </div>

        {/* 조항 본문 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold text-[var(--text)]">
              {activeClause.clauseNo}({activeClause.title})
            </h3>
          </div>

          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-4 text-[15px] leading-[1.7] whitespace-pre-wrap text-[var(--text)]">
            <HighlightedClauseText
              text={activeClause.text}
              quote={activeEvidence.quote}
            />
          </div>
        </div>

        {/* 하단 범례 + PDF 링크 */}
        <div className="space-y-2.5 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-4">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-sub)]">
            <span
              className="inline-block h-3.5 w-3.5 rounded-[3px] border border-[var(--warn-line)] bg-[var(--highlight)]"
              aria-hidden="true"
            />
            <span>노란 표시: 답변에 사용한 문장</span>
          </div>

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
                  setPdfNoticeClauseId(activeClause.clauseId)
                }
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>공시실 PDF 열기</span>
              </Button>
              {pdfNotice && (
                <p className="text-[12px] text-[var(--text-mute)]">
                  {activeClauseProduct.pdfUrl} (샘플 단계에서는 외부 PDF 대신 조항 원문을 표시합니다.)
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
        {renderPanelContent()}
      </aside>

      {/* 1280px 미만: 조항이 열렸을 때 오른쪽 서랍으로 표시 */}
      {isClauseOpen && (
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
    </>
  );
}
