'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ArrowUp,
  Download,
  Loader2,
  RefreshCw,
  Square,
} from 'lucide-react';
import {
  getAllClauses,
  getClauseById,
  getProductById,
  getProducts,
  getSampleCases,
  getScopeMessages,
} from '@/lib/db';
import type { AnswerResponseWithMeta } from '@/app/api/answer/route';
import type {
  ChatItem,
  EvidenceItem,
  Product,
  TestLogEvent,
  TestLogEventType,
} from '@/types/sales';
import { Sidebar, type ActiveMenu } from '@/components/Sidebar';
import { ProductSelectModal } from '@/components/ProductSelectModal';
import { AnswerCard } from '@/components/AnswerCard';
import { EvidencePanel, type EvidenceView } from '@/components/EvidencePanel';
import { ClausesViewer } from '@/components/ClausesViewer';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SalesAssistantApp() {
  const searchParams = useSearchParams();
  const isTestMode = searchParams.get('test') === '1';

  const products = React.useMemo(() => getProducts(), []);
  const allClauses = React.useMemo(() => getAllClauses(), []);
  const scopeMessages = React.useMemo(() => getScopeMessages(), []);
  const sampleCases = React.useMemo(() => getSampleCases(), []);

  // 메뉴 상태 ('consult' | 'clauses')
  const [activeMenu, setActiveMenu] = React.useState<ActiveMenu>('consult');
  const [clauseViewerProductId, setClauseViewerProductId] = React.useState<
    string | null
  >(null);

  // 상담 상태
  const [selectedProduct, setSelectedProduct] = React.useState<Product | null>(
    null
  );
  const [isProductModalOpen, setIsProductModalOpen] = React.useState(false);
  const [conversation, setConversation] = React.useState<ChatItem[]>([]);
  const [lastProductId, setLastProductId] = React.useState<string | null>(null);
  const [prevLastProductId, setPrevLastProductId] = React.useState<
    string | null
  >(null);

  // 입력·로딩 상태
  const [inputValue, setInputValue] = React.useState('');
  const [emptySubmitWarning, setEmptySubmitWarning] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);

  // 오른쪽 원문 패널 상태
  const [activeEvidence, setActiveEvidence] =
    React.useState<EvidenceItem | null>(null);
  // 전체 원문 보기: 열린 답변 카드의 근거 묶음과 지금 보는 표시 위치(패널과 넓은 화면이 같이 쓴다)
  const [evidenceView, setEvidenceView] = React.useState<EvidenceView | null>(null);
  const evidenceViewSeq = React.useRef(0);
  const [focus, setFocus] = React.useState({ key: '', seq: 0 });
  const closeEvidence = () => {
    setActiveEvidence(null);
    setEvidenceView(null);
  };

  // 시험용 기록 (?test=1)
  const [logEvents, setLogEvents] = React.useState<TestLogEvent[]>([]);

  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const chatBottomRef = React.useRef<HTMLDivElement>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const timeoutIdRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageIdSeqRef = React.useRef(1);

  const nextId = (prefix: string) => {
    const id = `${prefix}-${messageIdSeqRef.current}`;
    messageIdSeqRef.current += 1;
    return id;
  };

  // Esc 키로 팝업 닫기 → 원문 패널 닫기 (화면설계기준 5-1)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (isProductModalOpen) {
        setIsProductModalOpen(false);
      } else if (activeEvidence) {
        setActiveEvidence(null);
        setEvidenceView(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isProductModalOpen, activeEvidence]);

  // 타이머 및 진행 중 요청 정리
  React.useEffect(() => {
    return () => {
      if (timeoutIdRef.current) {
        clearTimeout(timeoutIdRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort('unmount');
      }
    };
  }, []);

  // 시험용 이벤트 기록 (U7)
  const recordLog = React.useCallback(
    (event: TestLogEventType, data: Record<string, unknown>) => {
      if (!isTestMode) return;
      setLogEvents((prev) => [
        ...prev,
        {
          timestamp: new Date().toISOString(),
          event,
          data,
        },
      ]);
    },
    [isTestMode]
  );

  // 상품 선택 / 변경 (U3)
  const handleSelectProduct = (product: Product) => {
    const beforeProductId = selectedProduct?.id ?? null;

    if (beforeProductId && beforeProductId !== product.id) {
      if (conversation.length > 0) {
        setConversation((prev) => [
          ...prev,
          {
            id: nextId('divider'),
            type: 'divider',
            productName: product.name,
          },
        ]);
      }
      // U3: 구분선 뒤 지시어는 구분선 뒤 질문만 봄
      setLastProductId(null);
      setPrevLastProductId(null);
    }

    if (beforeProductId !== product.id) {
      recordLog('product_changed', {
        beforeProductId,
        afterProductId: product.id,
      });
    }

    setSelectedProduct(product);
    setIsProductModalOpen(false);
    setEmptySubmitWarning(false);

    // 5-1: 상품 선택 직후 입력창에 초점 자동 이동
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  // 질문 전송
  const submitQuestion = async (rawQuestion: string) => {
    if (!selectedProduct || isLoading) return;

    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      setEmptySubmitWarning(true);
      inputRef.current?.focus();
      return;
    }

    setEmptySubmitWarning(false);
    setInputValue('');
    setIsLoading(true);

    const consultProductId = selectedProduct.id;
    const currentLastProductId = lastProductId;

    recordLog('question_submitted', {
      question: trimmed,
      consultProductId,
      appliedProductId: currentLastProductId ?? consultProductId,
    });

    // 이전 답변 자동 접힘 (5-3)
    setConversation((prev) => [
      ...prev.map((item) =>
        item.type === 'assistant' ? { ...item, isCollapsed: true } : item
      ),
      {
        id: nextId('user'),
        type: 'user',
        text: trimmed,
        question: trimmed,
      },
    ]);

    requestAnimationFrame(() => {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // 클라이언트 타임아웃 35초 (서버 30초 컷오프 고려)
    timeoutIdRef.current = setTimeout(() => {
      controller.abort('timeout');
    }, 35000);

    try {
      const res = await fetch('/api/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consultProductId,
          lastProductId: currentLastProductId,
          question: trimmed,
        }),
        signal: controller.signal,
      });

      if (timeoutIdRef.current) {
        clearTimeout(timeoutIdRef.current);
        timeoutIdRef.current = null;
      }

      let data: AnswerResponseWithMeta;
      if (!res.ok) {
        try {
          data = await res.json();
        } catch {
          data = {
            status: 'error',
            scopeReason: null,
            appliedProduct: null,
            info: null,
            conditions: null,
            evidence: [],
            unverified: null,
            meta: {
              requestId: '',
              totalLatencyMs: 0,
              retrievedClauses: [],
            },
          };
        }
      } else {
        data = await res.json();
      }

      // 사용자가 이미 [중단]을 누른 경우 늦게 온 응답 무시
      if (controller.signal.aborted) {
        return;
      }

      abortControllerRef.current = null;

      setConversation((prev) => [
        ...prev,
        {
          id: nextId('assistant'),
          type: 'assistant',
          question: trimmed,
          response: data,
          isCollapsed: false,
        },
      ]);

      setPrevLastProductId(currentLastProductId);
      if (data.appliedProduct) {
        setLastProductId(data.appliedProduct.id);
      }

      setIsLoading(false);

      recordLog('answer_rendered', {
        status: data.status,
        requestId: data.meta?.requestId,
        response: data,
        evidence: data.evidence,
      });

      requestAnimationFrame(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        inputRef.current?.focus();
      });
    } catch {
      if (timeoutIdRef.current) {
        clearTimeout(timeoutIdRef.current);
        timeoutIdRef.current = null;
      }

      // 사용자가 직접 [중단]을 눌러 취소된 경우는 handleCancelLoading에서 처리
      if (controller.signal.aborted && controller.signal.reason !== 'timeout') {
        return;
      }

      abortControllerRef.current = null;

      // 네트워크 오류 / 타임아웃 / 파싱 실패 등: 06 4장 표준 오류 상태
      const errorResponse: AnswerResponseWithMeta = {
        status: 'error',
        scopeReason: null,
        appliedProduct: null,
        info: null,
        conditions: null,
        evidence: [],
        unverified: null,
        meta: {
          requestId: '',
          totalLatencyMs: 0,
          retrievedClauses: [],
        },
      };

      setConversation((prev) => [
        ...prev,
        {
          id: nextId('assistant'),
          type: 'assistant',
          question: trimmed,
          response: errorResponse,
          isCollapsed: false,
        },
      ]);

      setIsLoading(false);

      recordLog('answer_rendered', {
        status: 'error',
        requestId: '',
        response: errorResponse,
        evidence: [],
      });

      requestAnimationFrame(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        inputRef.current?.focus();
      });
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuestion(inputValue);
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    // 한글을 조합하는 중의 Enter는 글자를 확정하는 키라 보내지 않는다(맥·윈도우 입력기 공통)
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // 5-1: 처리 중이면 보내지 않고 그대로 둠
      if (isLoading || !selectedProduct) return;
      submitQuestion(inputValue);
    }
  };

  // 로딩 중 [중단] (화면 11·12)
  const handleCancelLoading = () => {
    if (timeoutIdRef.current) {
      clearTimeout(timeoutIdRef.current);
      timeoutIdRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort('user_cancel');
      abortControllerRef.current = null;
    }
    setIsLoading(false);

    recordLog('request_canceled', {});

    setConversation((prev) => [
      ...prev,
      {
        id: nextId('assistant'),
        type: 'assistant',
        question: '',
        response: { status: 'canceled' },
        isCollapsed: false,
      },
    ]);

    requestAnimationFrame(() => {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    });
  };

  // 오류 카드 [중단] (5-3)
  const handleCancelErrorCard = (itemId: string) => {
    recordLog('request_canceled', { source: 'error_card' });
    setConversation((prev) =>
      prev.map((item) =>
        item.id === itemId && item.type === 'assistant'
          ? { ...item, response: { status: 'canceled' } }
          : item
      )
    );
    inputRef.current?.focus();
  };

  // 추가 확인 카드 [취소] (5-3)
  const handleCancelNeedInfoCard = (itemId: string) => {
    setConversation((prev) => {
      const idx = prev.findIndex((item) => item.id === itemId);
      if (idx === -1) return prev;
      const removeStart =
        idx > 0 && prev[idx - 1].type === 'user' ? idx - 1 : idx;
      return [...prev.slice(0, removeStart), ...prev.slice(idx + 1)];
    });
    setLastProductId(prevLastProductId);
    inputRef.current?.focus();
  };

  const handleRefillQuestion = (question: string) => {
    setInputValue(question);
    setEmptySubmitWarning(false);
    inputRef.current?.focus();
  };

  const handleToggleCollapse = (itemId: string) => {
    setConversation((prev) =>
      prev.map((item) =>
        item.id === itemId && item.type === 'assistant'
          ? { ...item, isCollapsed: !item.isCollapsed }
          : item
      )
    );
  };

  // 원문 보기 (U4·U7)
  const handleOpenEvidence = (evidence: EvidenceItem, group: EvidenceItem[], more: EvidenceItem[]) => {
    setActiveEvidence(evidence);
    setEvidenceView((prev) => (prev && prev.group === group ? prev : { id: ++evidenceViewSeq.current, group, more }));
    setFocus((f) => ({ key: evidence.clauseId, seq: f.seq + 1 }));
    recordLog('evidence_opened', {
      clauseId: evidence.clauseId,
      kind: evidence.moreOnly ? 'more' : evidence.relatedOnly ? 'related' : 'cited',
    });
  };

  const handleOpenClauseViewer = (productId?: string) => {
    setClauseViewerProductId(productId ?? selectedProduct?.id ?? null);
    setActiveMenu('clauses');
  };

  // 시험 기록 JSON 내려받기 (U7)
  const handleDownloadLogs = () => {
    const blob = new Blob([JSON.stringify(logEvents, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sales_recipe_test_log_${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const activeClause = activeEvidence
    ? getClauseById(activeEvidence.clauseId) ?? null
    : null;
  const activeClauseProduct = activeClause
    ? getProductById(activeClause.productId) ?? null
    : null;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* 왼쪽 사이드바 (96px 고정) */}
      <Sidebar activeMenu={activeMenu} onSelectMenu={setActiveMenu} />

      {/* 오른쪽 전체 영역 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 상단 헤더 (64px, 제목만. 단 ?test=1일 때만 기록 내려받기 버튼 표시) */}
        <header className="flex h-[64px] shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--surface)] px-8">
          <h1 className="text-[18px] font-bold text-[var(--text)]">
            {activeMenu === 'consult' ? '상담 지원' : '약관 보기'}
          </h1>

          {isTestMode && (
            <div className="flex items-center gap-3">
              <span className="rounded-[6px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--warn)]">
                시험 기록 모드 (?test=1)
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadLogs}
                disabled={logEvents.length === 0}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>기록 내려받기(JSON) ({logEvents.length})</span>
              </Button>
            </div>
          )}
        </header>

        {/* 본문: 상담 지원 또는 약관 보기 */}
        {activeMenu === 'clauses' ? (
          <ClausesViewer
            key={clauseViewerProductId ?? 'default'}
            products={products}
            allClauses={allClauses}
            initialProductId={clauseViewerProductId}
          />
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* 가운데 대화 영역 (원문 패널 앞까지 전체 너비 사용, 좌우 32px 여백) */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden px-8 pt-6">
              <div className="flex min-h-0 w-full flex-1 flex-col">
                {/* 상담 상품 띠 (상품 선택 전에는 숨김, 높이 56px, 스크롤해도 고정) */}
                {selectedProduct && (
                  <div
                    className="mb-4 flex min-h-[56px] shrink-0 items-center justify-between gap-4 rounded-[12px] border-[1.5px] border-[var(--primary)] bg-[var(--surface)] px-4 py-2"
                    aria-label="현재 상담 상품"
                  >
                    <div className="min-w-0">
                      <span className="block text-[12px] font-semibold text-[var(--primary)]">
                        상담 상품
                      </span>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-[16px] font-bold text-[var(--text)]">
                          {selectedProduct.name}
                        </span>
                        <span className="text-[12px] text-[var(--text-mute)]">
                          판매 {selectedProduct.salePeriod} · 기준일{' '}
                          {selectedProduct.baseDate}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {isLoading && (
                        <span className="text-[12px] text-[var(--text-mute)]">
                          처리 중에는 바꿀 수 없습니다
                        </span>
                      )}
                      <Button
                        variant="primaryOutline"
                        size="sm"
                        disabled={isLoading}
                        onClick={() => setIsProductModalOpen(true)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>변경</span>
                      </Button>
                    </div>
                  </div>
                )}

                {/* 대화 스크롤 영역 */}
                <main className="flex-1 overflow-y-auto pr-2 pb-6">
                  {!selectedProduct ? (
                    /* 화면 01: 홈 (상품 미선택) */
                    <div className="flex h-full flex-col items-start justify-center py-8">
                      <div className="w-full space-y-6">
                        <div className="space-y-2">
                          <h2 className="text-[24px] font-bold leading-snug text-[var(--text)]">
                            상담할 상품을 고르면 바로 질문할 수 있습니다
                          </h2>
                          <p className="text-[15px] text-[var(--text-sub)]">
                            등록된 약관·상품요약서를 근거로 답하고, 근거가 없으면 답을 보류합니다.
                          </p>
                        </div>

                        <div>
                          <Button
                            size="lg"
                            onClick={() => setIsProductModalOpen(true)}
                          >
                            <span>상담 상품 선택</span>
                          </Button>
                        </div>

                        {/* 예시 질문 3개: 버튼 모양·마우스 반응 없는 순수 안내 글자 */}
                        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                          <p className="text-[13px] font-semibold text-[var(--text-sub)]">
                            고객이 자주 묻는 질문 예시
                          </p>
                          <ul className="mt-2.5 space-y-1.5 text-[15px] text-[var(--text)]">
                            <li>암보험 들면 언제부터 보장돼요?</li>
                            <li>유방암은 일반암이에요, 소액암이에요?</li>
                            <li>진단만 받으면 무조건 나와요?</li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  ) : conversation.length === 0 && !isLoading ? (
                    /* 화면 03: 상품 선택 후 빈 상태 */
                    <div className="flex h-full flex-col items-start justify-center py-8">
                      <div className="w-full space-y-5">
                        <div className="space-y-1.5">
                          <p className="text-[18px] font-bold text-[var(--text)]">
                            궁금한 보장 내용이나 특약 조건을 입력해 주세요.
                          </p>
                          <p className="text-[15px] text-[var(--text-sub)]">
                            답변마다 적용 상품과 원문 근거를 함께 보여 줍니다.
                          </p>
                        </div>

                        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                          <p className="text-[13px] font-semibold text-[var(--text-sub)]">
                            이렇게도 물을 수 있어요
                          </p>
                          <ul className="mt-2 space-y-1 text-[14px] text-[var(--text-sub)]">
                            <li>암 진단 받으면 언제부터 보장돼요?</li>
                            <li>진단만 받으면 무조건 나와요?</li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* 대화 흐름 (화면 04~12) */
                    <div className="space-y-5">
                      {conversation.map((item) => {
                        if (item.type === 'divider') {
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-3 py-2"
                              role="separator"
                            >
                              <div className="h-px flex-1 bg-[var(--line)]" />
                              <span className="text-[12px] font-medium text-[var(--text-mute)]">
                                상담 상품이 {item.productName}로 바뀌었습니다
                              </span>
                              <div className="h-px flex-1 bg-[var(--line)]" />
                            </div>
                          );
                        }

                        if (item.type === 'user') {
                          return (
                            <div key={item.id} className="flex justify-end">
                              <div className="max-w-[70%] rounded-[16px] bg-[var(--primary)] px-4 py-2.5 text-[15px] whitespace-pre-wrap text-white">
                                {item.text}
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div key={item.id} className="flex justify-start">
                            <AnswerCard
                              question={item.question}
                              response={item.response}
                              consultProduct={selectedProduct}
                              scopeMessages={scopeMessages}
                              isCollapsed={item.isCollapsed}
                              activeEvidence={activeEvidence}
                              onToggleCollapse={() =>
                                handleToggleCollapse(item.id)
                              }
                              onOpenEvidence={handleOpenEvidence}
                              onRefillQuestion={handleRefillQuestion}
                              onRetryQuestion={(q) => submitQuestion(q)}
                              onCancelErrorCard={() =>
                                handleCancelErrorCard(item.id)
                              }
                              onCancelNeedInfoCard={() =>
                                handleCancelNeedInfoCard(item.id)
                              }
                              onOpenClauseViewer={handleOpenClauseViewer}
                            />
                          </div>
                        );
                      })}

                      {/* 화면 11: 로딩·중단 가능 카드 */}
                      {isLoading && (
                        <div className="flex justify-start">
                          <div className="w-full space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="inline-flex items-center gap-1"
                                aria-hidden="true"
                              >
                                <span className="loading-dot-1 h-2 w-2 rounded-full bg-[var(--primary)]" />
                                <span className="loading-dot-2 h-2 w-2 rounded-full bg-[var(--primary)]" />
                                <span className="loading-dot-3 h-2 w-2 rounded-full bg-[var(--primary)]" />
                              </span>
                              <span className="text-[16px] font-bold text-[var(--text)]">
                                지원 정보를 확인하고 있습니다.
                              </span>
                            </div>
                            <p className="text-[14px] text-[var(--text-sub)]">
                              확인하는 동안 이전 답변과 원문은 볼 수 있습니다. 상품 변경과 새 질문은 끝난 뒤 가능합니다.
                            </p>
                            <div>
                              <Button
                                variant="outline"
                                onClick={handleCancelLoading}
                              >
                                <Square
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>중단</span>
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}

                      <div ref={chatBottomRef} />
                    </div>
                  )}
                </main>

                {/* 하단 고정 입력창 */}
                <footer className="shrink-0 border-t border-[var(--line)] bg-[var(--bg)] py-4">
                  {/* ?test=1 모드에서만 표시되는 샘플 질문 빠른 입력 도우미 */}
                  {isTestMode && selectedProduct && (
                    <div className="mb-2 flex items-center gap-2">
                      <label
                        htmlFor="test-sample-select"
                        className="text-[12px] font-medium text-[var(--text-sub)]"
                      >
                        테스트 케이스 선택:
                      </label>
                      <select
                        id="test-sample-select"
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          setInputValue(e.target.value);
                          setEmptySubmitWarning(false);
                          inputRef.current?.focus();
                        }}
                        className="min-h-[32px] rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[12px] text-[var(--text)]"
                      >
                        <option value="">
                          샘플 질문 12건 중 선택해 입력창에 채우기...
                        </option>
                        {sampleCases.map((sc) => (
                          <option key={sc.case} value={sc.request.question}>
                            [{sc.case}] {sc.request.question}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <form onSubmit={handleFormSubmit} className="space-y-2">
                    <div
                      className={cn(
                        'flex min-h-[60px] items-center gap-2.5 rounded-[12px] border border-[var(--line)] px-3 py-2',
                        selectedProduct
                          ? 'bg-[var(--surface)]'
                          : 'bg-[var(--gray)]'
                      )}
                    >
                      <textarea
                        ref={inputRef}
                        rows={1}
                        value={inputValue}
                        onChange={(e) => {
                          setInputValue(e.target.value);
                          if (emptySubmitWarning && e.target.value.trim()) {
                            setEmptySubmitWarning(false);
                          }
                        }}
                        onKeyDown={handleTextareaKeyDown}
                        disabled={!selectedProduct}
                        placeholder={
                          selectedProduct
                            ? '약관이나 보장 기준에 대해 질문하세요. (Enter 전송, Shift+Enter 줄바꿈)'
                            : '상담 상품을 먼저 선택해 주세요.'
                        }
                        aria-label="질문 입력"
                        className={cn(
                          'max-h-[120px] min-h-[40px] flex-1 resize-none bg-transparent px-1 py-2 text-[15px] text-[var(--text)] placeholder:text-[var(--text-mute)] focus:outline-none',
                          !selectedProduct &&
                            'cursor-not-allowed text-[var(--text-mute)]'
                        )}
                      />

                      {isLoading ? (
                        <Button
                          type="button"
                          variant="subtle"
                          disabled
                          className="shrink-0"
                        >
                          <span
                            className="hidden motion-reduce:inline"
                            aria-hidden="true"
                          >
                            •••
                          </span>
                          <Loader2
                            className="motion-spin h-4 w-4 animate-spin motion-reduce:hidden"
                            aria-hidden="true"
                          />
                          <span>처리 중</span>
                        </Button>
                      ) : (
                        <Button
                          type="submit"
                          disabled={!selectedProduct}
                          className="shrink-0"
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          <span>질문</span>
                        </Button>
                      )}
                    </div>

                    {/* 입력창 아래 안내 문구 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12px]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-medium text-[var(--warn)]">
                          고객 이름·주민번호·병력은 입력하지 마세요.
                        </span>
                        {emptySubmitWarning && (
                          <span
                            role="alert"
                            className="font-semibold text-[var(--err)]"
                          >
                            질문을 입력해 주세요.
                          </span>
                        )}
                      </div>
                      <span className="text-[var(--text-mute)]">
                        {isLoading
                          ? '이전 요청이 끝나면 보낼 수 있습니다'
                          : '한 번에 질문 1개씩 처리합니다'}
                      </span>
                    </div>
                  </form>
                </footer>
              </div>
            </div>

            {/* 오른쪽 원문 근거 영역 */}
            <EvidencePanel
              selectedProduct={selectedProduct}
              activeEvidence={activeEvidence}
              activeClause={activeClause}
              activeClauseProduct={activeClauseProduct}
              evidenceView={evidenceView}
              focusKey={focus.key}
              focusSeq={focus.seq}
              onFocusMark={(key) => setFocus((f) => ({ key, seq: f.seq + 1 }))}
              onCloseClause={closeEvidence}
              onGoToClauseViewer={handleOpenClauseViewer}
            />
          </div>
        )}
      </div>

      {/* 상품 선택 팝업 (화면 02) */}
      <ProductSelectModal
        open={isProductModalOpen}
        onOpenChange={setIsProductModalOpen}
        products={products}
        selectedProductId={selectedProduct?.id ?? null}
        onSelectProduct={handleSelectProduct}
      />
    </div>
  );
}
