'use client';

import * as React from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import type {
  AnswerResponse,
  EvidenceItem,
  Product,
  ScopeReason,
} from '@/types/sales';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface AnswerCardProps {
  question: string;
  response: AnswerResponse | { status: 'canceled' };
  consultProduct: Product | null;
  scopeMessages: Record<ScopeReason, string>;
  isCollapsed: boolean;
  activeClauseId: string | null;
  onToggleCollapse: () => void;
  onOpenEvidence: (evidence: EvidenceItem) => void;
  onRefillQuestion: (question: string) => void;
  onRetryQuestion: (question: string) => void;
  onCancelErrorCard: () => void;
  onCancelNeedInfoCard: () => void;
  onOpenClauseViewer: (productId?: string) => void;
}

function splitInfo(info: string | null): {
  conclusion: string;
  confirmed: string;
} {
  if (!info) return { conclusion: '', confirmed: '' };
  const dotIdx = info.indexOf('. ');
  if (dotIdx === -1) {
    return { conclusion: info, confirmed: '' };
  }
  return {
    conclusion: info.slice(0, dotIdx + 1),
    confirmed: info.slice(dotIdx + 2).trim(),
  };
}

function truncateQuote(quote: string): string {
  if (!quote) return '';
  return quote.length > 52 ? `${quote.slice(0, 52)}...` : quote;
}

const STATUS_META: Record<
  string,
  {
    tag: string;
    title: string;
    description?: string;
    tone: 'warn' | 'gray' | 'err';
  }
> = {
  partial: {
    tag: '부분 확인',
    title: '일부 정보만 확인했습니다.',
    description: '확인한 내용만 안내하고, 나머지는 확인 후 다시 안내하세요.',
    tone: 'warn',
  },
  unverified: {
    tag: '답변 보류',
    title: '정확한 근거를 확인하지 못했습니다.',
    description:
      '관련 조항은 있지만 답을 단정할 만큼 분명하지 않습니다. 추정해서 답하지 않습니다.',
    tone: 'warn',
  },
  out_of_scope: {
    tag: '지원 범위 밖',
    title: '지원 범위 밖입니다.',
    tone: 'warn',
  },
  no_data: {
    tag: '자료 없음',
    title: '관련 자료를 찾지 못했습니다.',
    description:
      '등록된 약관에서 관련 조항을 찾지 못했습니다. 원문을 직접 찾아보거나 질문을 바꿔 주세요.',
    tone: 'gray',
  },
  need_info: {
    tag: '추가 정보 필요',
    title: '추가 정보가 필요합니다.',
    description: '대상 상품·특약·조건을 특정하지 못해 답하지 않았습니다.',
    tone: 'gray',
  },
  canceled: {
    tag: '중단됨',
    title: '요청을 중단했습니다.',
    description: '중단한 요청의 결과는 표시하지 않습니다.',
    tone: 'gray',
  },
  error: {
    tag: '오류',
    title: '요청을 처리하지 못했습니다.',
    description:
      '다시 시도하거나 중단해 주세요. 이전 답변은 그대로 남아 있습니다.',
    tone: 'err',
  },
};

export function AnswerCard({
  question,
  response,
  consultProduct,
  scopeMessages,
  isCollapsed,
  activeClauseId,
  onToggleCollapse,
  onOpenEvidence,
  onRefillQuestion,
  onRetryQuestion,
  onCancelErrorCard,
  onCancelNeedInfoCard,
  onOpenClauseViewer,
}: AnswerCardProps) {
  if (response.status === 'canceled') {
    const meta = STATUS_META.canceled;
    return (
      <div className="w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
        <div className="space-y-2">
          <span className="inline-block rounded-[6px] bg-[var(--gray)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-sub)]">
            {meta.tag}
          </span>
          <h3 className="text-[18px] font-bold text-[var(--text)]">
            {meta.title}
          </h3>
          <p className="text-[15px] text-[var(--text-sub)]">
            {meta.description}
          </p>
        </div>
      </div>
    );
  }

  const applied = response.appliedProduct;
  const isOtherProduct =
    Boolean(applied) &&
    Boolean(consultProduct) &&
    applied!.id !== consultProduct!.id;

  const { conclusion, confirmed } = splitInfo(response.info);

  // 접힌 카드 (화면 05·07 등: 새 질문 시 이전 답변 접힘)
  if (isCollapsed) {
    const collapsedTitle =
      response.status === 'success'
        ? conclusion
        : STATUS_META[response.status]?.title ?? '';

    return (
      <div className="flex w-full items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-mute)]">
            {applied ? (
              <span className="font-medium text-[var(--primary)]">
                {applied.name} · 기준일 {applied.baseDate}
              </span>
            ) : (
              <span>{STATUS_META[response.status]?.tag}</span>
            )}
            {isOtherProduct && consultProduct && (
              <span className="rounded-[6px] bg-[var(--primary-bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--primary)]">
                다른 상품 질문 · 상담 상품({consultProduct.company})은 그대로
              </span>
            )}
          </div>
          <p className="truncate text-[15px] font-semibold text-[var(--text)]">
            {collapsedTitle}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onToggleCollapse}>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
          <span>펼치기</span>
        </Button>
      </div>
    );
  }

  // 적용 상품 머리줄 (appliedProduct가 있으면 성공·상태 카드 공통 표시)
  const renderAppliedHeader = () => {
    if (!applied) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--primary-bg)] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-[6px] bg-[var(--primary)] px-2 py-0.5 text-[12px] font-semibold text-white">
            적용 상품
          </span>
          <span className="text-[13px] font-semibold text-[var(--text)]">
            {applied.name} · 기준일 {applied.baseDate}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isOtherProduct && consultProduct && (
            <span className="rounded-[6px] border border-[var(--primary)]/30 bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--primary)]">
              다른 상품 질문 · 상담 상품({consultProduct.company})은 그대로
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={onToggleCollapse}>
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
            <span>접기</span>
          </Button>
        </div>
      </div>
    );
  };

  // 관련 근거 줄 렌더링 (성공·부분 확인·보류 공통)
  const renderEvidenceList = (evidence: EvidenceItem[]) => {
    if (evidence.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className="text-[13px] font-semibold text-[var(--text-sub)]">
          관련 근거
        </h4>
        <div className="space-y-2">
          {evidence.map((ev) => {
            const isSelected = activeClauseId === ev.clauseId;
            return (
              <div
                key={ev.clauseId}
                className={cn(
                  'rounded-[10px] px-3.5 py-2.5 transition-colors',
                  isSelected
                    ? 'border-[1.5px] border-[var(--primary)] bg-[var(--primary-bg)]'
                    : 'border border-[var(--line)] bg-[var(--gray)]'
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-semibold text-[var(--text)]">
                    {ev.doc} {ev.clauseNo}({ev.title}) · {ev.page}쪽
                  </span>
                  <Button
                    variant={isSelected ? 'default' : 'primaryOutline'}
                    size="sm"
                    onClick={() => onOpenEvidence(ev)}
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>원문 보기</span>
                  </Button>
                </div>
                <p className="mt-1 text-[13px] text-[var(--text-sub)]">
                  “{truncateQuote(ev.quote)}”
                </p>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // 1) 성공 답변 카드 (화면 04, 05, 07)
  if (response.status === 'success') {
    const conditionLines = response.conditions
      ? response.conditions
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
      : [];

    return (
      <div className="w-full overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
        {renderAppliedHeader()}

        <div className="space-y-4 p-5">
          {/* 결론 한 줄 (17px 굵게) */}
          <p className="text-[17px] font-bold leading-snug text-[var(--text)]">
            {conclusion}
          </p>

          {/* 확인된 정보 (값이 있을 때만 표시, B1) */}
          {confirmed && (
            <div className="space-y-1">
              <h4 className="text-[13px] font-semibold text-[var(--text-sub)]">
                확인된 정보
              </h4>
              <p className="text-[15px] text-[var(--text)]">{confirmed}</p>
            </div>
          )}

          {/* 적용 조건 (값이 있을 때만 표시, B1) */}
          {conditionLines.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="text-[13px] font-semibold text-[var(--text-sub)]">
                적용 조건
              </h4>
              <ul className="list-disc space-y-1 pl-5 text-[15px] text-[var(--text)]">
                {conditionLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 관련 근거 (항상 표시) */}
          {renderEvidenceList(response.evidence)}

          {/* 카드 아래 고정 문구 */}
          <p className="border-t border-[var(--line)] pt-3 text-[12px] text-[var(--text-mute)]">
            등록된 근거 자료로만 답합니다. 고객에게 안내하기 전 원문을 확인하세요.
          </p>
        </div>
      </div>
    );
  }

  // 2) 상태 카드 공통 (partial, unverified, out_of_scope, no_data, need_info, error)
  const meta = STATUS_META[response.status];
  const cardBorderClass =
    response.status === 'error'
      ? 'border-[var(--err-line)]'
      : response.status === 'partial' ||
          response.status === 'unverified' ||
          response.status === 'out_of_scope'
        ? 'border-[var(--warn-line)]'
        : 'border-[var(--line)]';

  const tagClass =
    response.status === 'error'
      ? 'border border-[var(--err-line)] bg-[var(--err-bg)] text-[var(--err)]'
      : response.status === 'no_data'
        ? 'bg-[var(--gray)] text-[var(--text-sub)]'
        : 'border border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn)]';

  const description =
    response.status === 'out_of_scope' && response.scopeReason
      ? scopeMessages[response.scopeReason]
      : meta.description;

  return (
    <div
      className={cn(
        'w-full overflow-hidden rounded-[12px] border bg-[var(--surface)]',
        cardBorderClass
      )}
    >
      {renderAppliedHeader()}

      <div className="space-y-4 p-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'inline-block rounded-[6px] px-2 py-0.5 text-[12px] font-semibold',
                tagClass
              )}
            >
              {meta.tag}
            </span>
            {!applied && (
              <Button variant="ghost" size="sm" onClick={onToggleCollapse}>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>접기</span>
              </Button>
            )}
          </div>

          <h3 className="text-[18px] font-bold text-[var(--text)]">
            {meta.title}
          </h3>

          {description && (
            <p className="text-[15px] text-[var(--text-sub)]">{description}</p>
          )}
        </div>

        {/* 부분 확인 상자: 확인한 것(초록) / 확인하지 못한 것(주황) */}
        {response.status === 'partial' && (
          <div className="space-y-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--gray)] p-3.5">
            {response.info && (
              <div className="space-y-1">
                <span className="inline-block rounded-[6px] bg-[var(--ok-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--ok)]">
                  확인한 것
                </span>
                <p className="text-[15px] text-[var(--text)]">{response.info}</p>
              </div>
            )}
            {response.unverified && (
              <div className="space-y-1 border-t border-[var(--line)] pt-2.5">
                <span className="inline-block rounded-[6px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--warn)]">
                  확인하지 못한 것
                </span>
                <p className="text-[15px] text-[var(--text)]">
                  {response.unverified}
                </p>
              </div>
            )}
          </div>
        )}

        {/* 추가 확인 예시 상자 */}
        {response.status === 'need_info' && (
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--gray)] px-3.5 py-2.5 text-[13px] text-[var(--text-sub)]">
            예: &quot;(상품명) 면책기간은?&quot;처럼 상품명을 넣어 주세요.
          </div>
        )}

        {/* 관련 근거 (부분 확인·보류) */}
        {(response.status === 'partial' || response.status === 'unverified') &&
          renderEvidenceList(response.evidence)}

        {/* 상태별 버튼 (최대 2개, 오류의 [다시 시도]만 파랑) */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {response.status === 'partial' && response.evidence[0] && (
            <Button
              variant="outline"
              onClick={() => onOpenEvidence(response.evidence[0])}
            >
              <span>원문 보기</span>
            </Button>
          )}

          {response.status === 'unverified' && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  if (response.evidence[0]) {
                    onOpenEvidence(response.evidence[0]);
                  } else {
                    onOpenClauseViewer(applied?.id);
                  }
                }}
              >
                <span>원문에서 직접 찾기</span>
              </Button>
              <Button
                variant="outline"
                onClick={() => onRefillQuestion(question)}
              >
                <span>질문 다시 입력</span>
              </Button>
            </>
          )}

          {response.status === 'out_of_scope' && (
            <Button
              variant="outline"
              onClick={() => onRefillQuestion(question)}
            >
              <span>질문 다시 입력</span>
            </Button>
          )}

          {response.status === 'no_data' && (
            <>
              <Button
                variant="outline"
                onClick={() => onOpenClauseViewer(applied?.id)}
              >
                <span>약관 보기</span>
              </Button>
              <Button
                variant="outline"
                onClick={() => onRefillQuestion(question)}
              >
                <span>질문 다시 입력</span>
              </Button>
            </>
          )}

          {response.status === 'need_info' && (
            <>
              <Button
                variant="outline"
                onClick={() => onRefillQuestion(question)}
              >
                <span>질문 다시 입력</span>
              </Button>
              <Button variant="outline" onClick={onCancelNeedInfoCard}>
                <span>취소</span>
              </Button>
            </>
          )}

          {response.status === 'error' && (
            <>
              <Button
                variant="default"
                onClick={() => onRetryQuestion(question)}
              >
                <span>다시 시도</span>
              </Button>
              <Button variant="outline" onClick={onCancelErrorCard}>
                <span>중단</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
