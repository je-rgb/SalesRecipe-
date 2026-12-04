'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import type { Product } from '@/types/sales';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface ProductSelectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  selectedProductId: string | null;
  onSelectProduct: (product: Product) => void;
}

export function ProductSelectModal({
  open,
  onOpenChange,
  products,
  selectedProductId,
  onSelectProduct,
}: ProductSelectModalProps) {
  const companies = React.useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.company)));
    return ['전체', ...unique];
  }, [products]);

  const [activeCompany, setActiveCompany] = React.useState<string>('전체');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setActiveCompany('전체');
    }
    onOpenChange(nextOpen);
  };

  const filteredProducts = React.useMemo(() => {
    if (activeCompany === '전체') return products;
    return products.filter((p) => p.company === activeCompany);
  }, [products, activeCompany]);

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      ariaLabel="설명할 상품 선택"
    >
      <DialogContent className="max-w-[740px] space-y-4">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-bold text-[var(--text)]">
                설명할 상품 선택
              </h2>
              <span className="rounded-[6px] bg-[var(--primary-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--primary)]">
                상품군: 암보험
              </span>
            </div>
            <p className="text-[13px] text-[var(--text-sub)]">
              지금 고객에게 설명하는 상품을 고르세요. 누르면 바로 적용되고, 상담 중 [변경]으로 바꿀 수 있습니다.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleOpenChange(false)}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>닫기</span>
          </Button>
        </div>

        {/* 보험사 탭 */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="보험사 필터">
          {companies.map((company) => {
            const isSelected = activeCompany === company;
            return (
              <button
                key={company}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveCompany(company)}
                className={cn(
                  'min-h-[36px] rounded-[8px] border px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                  isSelected
                    ? 'border-[var(--primary)] bg-[var(--primary-bg)] text-[var(--primary)] font-semibold'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-sub)] hover:bg-[var(--gray)]'
                )}
              >
                {company}
              </button>
            );
          })}
        </div>

        {/* 상품 표 (확인 버튼 없이 누르면 바로 적용) */}
        <div className="max-h-[320px] overflow-y-auto rounded-[12px] border border-[var(--line)]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>상품명</TableHead>
                <TableHead>판매 기간</TableHead>
                <TableHead>약관 기준일</TableHead>
                <TableHead>등록 자료</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProducts.map((product) => {
                const isCurrent = selectedProductId === product.id;
                const isSingleDoc = product.docs.length === 1;
                return (
                  <TableRow
                    key={product.id}
                    onClick={() => onSelectProduct(product)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectProduct(product);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-pressed={isCurrent}
                    className={cn(
                      'cursor-pointer hover:bg-[var(--primary-bg)]/60',
                      isCurrent && 'bg-[var(--primary-bg)]'
                    )}
                  >
                    <TableCell className="font-semibold text-[var(--text)]">
                      <div className="flex items-center gap-2">
                        <span>{product.name}</span>
                        {isCurrent && (
                          <span className="rounded-[6px] bg-[var(--primary)] px-1.5 py-0.5 text-[12px] font-medium text-white">
                            현재 선택
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-[var(--text-sub)]">
                      {product.salePeriod}
                    </TableCell>
                    <TableCell className="text-[var(--text-sub)]">
                      {product.baseDate}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          'inline-block rounded-[6px] px-2 py-0.5 text-[12px] font-medium',
                          isSingleDoc
                            ? 'border border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn)]'
                            : 'bg-[var(--gray)] text-[var(--text-sub)]'
                        )}
                      >
                        {product.docs.join(', ')}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* 판매 시기·미등록 안내 */}
        <div className="space-y-1 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-[12px] text-[var(--warn)]">
          <p>
            같은 상품도 판매 시기에 따라 약관이 다릅니다. 고객이 가입한·가입할 상품의 판매 기간을 확인하고 고르세요.
          </p>
          <p>목록에 없는 상품은 아직 등록되지 않은 상품입니다.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
