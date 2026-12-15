'use client';

import * as React from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Search, X } from 'lucide-react';
import type { Clause, Product } from '@/types/sales';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface ClausesViewerProps {
  products: Product[];
  allClauses: Clause[];
  initialProductId?: string | null;
}

export function ClausesViewer({
  products,
  allClauses,
  initialProductId,
}: ClausesViewerProps) {
  const [selectedProductId, setSelectedProductId] = React.useState<string>(
    initialProductId && products.some((p) => p.id === initialProductId)
      ? initialProductId
      : products[0]?.id ?? ''
  );
  const [searchQuery, setSearchQuery] = React.useState('');
  const [expandedClauseIds, setExpandedClauseIds] = React.useState<
    Record<string, boolean>
  >({});
  const [pdfNotice, setPdfNotice] = React.useState(false);

  const selectedProduct = React.useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? products[0],
    [products, selectedProductId]
  );

  const productClauses = React.useMemo(
    () => allClauses.filter((c) => c.productId === selectedProduct?.id),
    [allClauses, selectedProduct]
  );

  const filteredClauses = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return productClauses;
    return productClauses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.text.toLowerCase().includes(q) ||
        c.clauseNo.toLowerCase().includes(q) ||
        c.doc.toLowerCase().includes(q) ||
        (c.section && c.section.toLowerCase().includes(q))
    );
  }, [productClauses, searchQuery]);

  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    setSearchQuery('');
    setExpandedClauseIds({});
    setPdfNotice(false);
  };

  const toggleClause = (clauseId: string) => {
    setExpandedClauseIds((prev) => ({
      ...prev,
      [clauseId]: !prev[clauseId],
    }));
  };

  const isRealPdfUrl = selectedProduct
    ? /^https?:\/\//i.test(selectedProduct.pdfUrl)
    : false;

  return (
    <div className="flex flex-1 overflow-hidden bg-[var(--bg)]">
      {/* 왼쪽 등록 상품 목록 */}
      <section
        aria-label="등록 상품 목록"
        className="flex w-[320px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--surface)] xl:w-[360px]"
      >
        <div className="border-b border-[var(--line)] px-5 py-4">
          <h2 className="text-[16px] font-bold text-[var(--text)]">
            등록 상품 (암보험)
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-sub)]">
            AI 답변 없이 등록된 약관을 직접 찾아봅니다.
          </p>
        </div>

        <div className="flex-1 divide-y divide-[var(--line)] overflow-y-auto">
          {products.map((product) => {
            const isSelected = product.id === selectedProduct?.id;
            const isSingleDoc = product.docs.length === 1;
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => handleSelectProduct(product.id)}
                aria-current={isSelected ? 'true' : undefined}
                className={cn(
                  'w-full px-5 py-3.5 text-left transition-colors cursor-pointer',
                  isSelected
                    ? 'border-l-[3px] border-l-[var(--primary)] bg-[var(--primary-bg)]'
                    : 'hover:bg-[var(--bg)]'
                )}
              >
                <p className="text-[15px] font-semibold text-[var(--text)]">
                  {product.name}
                </p>
                <p
                  className={cn(
                    'mt-1 text-[12px]',
                    isSingleDoc ? 'text-[var(--warn)]' : 'text-[var(--text-mute)]'
                  )}
                >
                  {product.salePeriod} · {product.docs.join(', ')}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 오른쪽 조항 목록 + 검색 + 전문 */}
      <section
        aria-label="약관 조항 목록"
        className="flex min-w-0 flex-1 flex-col overflow-hidden p-6"
      >
        {selectedProduct && (
          <div className="mx-auto flex h-full w-full max-w-[900px] flex-col gap-4">
            {/* 상품 정보 헤더 */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
              <div className="space-y-1">
                <h2 className="text-[18px] font-bold text-[var(--text)]">
                  {selectedProduct.name}
                </h2>
                <p className="text-[13px] text-[var(--text-sub)]">
                  버전 {selectedProduct.version} · 기준일 {selectedProduct.baseDate} · 판매 기간 {selectedProduct.salePeriod} · 등록 자료: {selectedProduct.docs.join(', ')}
                </p>
              </div>

              <div className="flex flex-col items-end gap-1">
                {isRealPdfUrl ? (
                  <a
                    href={selectedProduct.pdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--primary)] hover:bg-[var(--primary-bg)]"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span>공시실 PDF 열기</span>
                  </a>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPdfNotice((prev) => !prev)}
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span>공시실 PDF 열기</span>
                  </Button>
                )}
                {pdfNotice && (
                  <span className="text-[12px] text-[var(--text-mute)]">
                    {selectedProduct.pdfUrl} (참고용 PDF 주소)
                  </span>
                )}
              </div>
            </div>

            {/* 검색칸 */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-mute)]"
                  aria-hidden="true"
                />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="조항 제목·키워드 검색"
                  aria-label="조항 제목·키워드 검색"
                  className="min-h-[42px] pl-10 pr-20"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute top-1/2 right-2 inline-flex min-h-[30px] -translate-y-1/2 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium text-[var(--text-sub)] hover:bg-[var(--gray)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>지우기</span>
                  </button>
                )}
              </div>
            </div>

            {/* 조항 목록 */}
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {filteredClauses.length === 0 ? (
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-[15px] text-[var(--text-sub)]">
                  검색어와 일치하는 조항이 없습니다. 검색어를 지우면 전체 조항을 볼 수 있습니다.
                </div>
              ) : (
                filteredClauses.map((clause) => {
                  const isExpanded = Boolean(expandedClauseIds[clause.clauseId]);
                  return (
                    <div
                      key={clause.clauseId}
                      className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
                    >
                      <button
                        type="button"
                        onClick={() => toggleClause(clause.clauseId)}
                        aria-expanded={isExpanded}
                        className="flex min-h-[52px] w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-[var(--bg)] cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'rounded-[6px] px-2 py-0.5 text-[12px] font-medium',
                              clause.doc === '특별약관'
                                ? 'bg-[var(--primary-bg)] text-[var(--primary)]'
                                : clause.doc === '상품요약서'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-[var(--gray)] text-[var(--text-sub)]'
                            )}
                          >
                            {clause.doc}
                          </span>
                          {clause.section && (
                            <span className="text-[13px] font-medium text-[var(--text-sub)]">
                              {clause.section} ·
                            </span>
                          )}
                          <span className="text-[15px] font-semibold text-[var(--text)]">
                            {clause.clauseNo} {clause.title}
                          </span>
                        </div>

                        <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--primary)]">
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                              <span>접기</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                              <span>펼치기</span>
                            </>
                          )}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="space-y-3 border-t border-[var(--line)] bg-[var(--bg)] px-5 py-4">
                          <p className="whitespace-pre-wrap text-[15px] leading-[1.7] text-[var(--text)]">
                            {clause.text}
                          </p>
                          <p className="text-[12px] text-[var(--text-mute)]">
                            {clause.page}쪽 · 원문 그대로
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
