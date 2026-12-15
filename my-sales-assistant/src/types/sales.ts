export type AnswerStatus =
  | 'success'
  | 'partial'
  | 'no_data'
  | 'need_info'
  | 'unverified'
  | 'out_of_scope'
  | 'error'
  | 'canceled';

export type ScopeReason =
  | 'other_product'
  | 'recommendation'
  | 'comparison'
  | 'underwriting'
  | 'non_insurance';

export interface Product {
  id: string;
  company: string;
  name: string;
  aliases: string[];
  version: string;
  baseDate: string;
  salePeriod: string;
  docs: string[];
  pdfUrl: string;
}

export interface Clause {
  clauseId: string;
  productId: string;
  doc: string;
  section?: string;
  clauseNo: string;
  title: string;
  page: number;
  pageEnd?: number;
  text: string;
}

export interface EvidenceItem {
  clauseId: string;
  productId: string;
  doc: string;
  clauseNo: string;
  title: string;
  page: number;
  quote: string;
  /** 화면용: 같은 조항의 인용을 한 칸으로 묶은 것 */
  quotes?: string[];
  /** 화면용: 이 조항에서 함께 확인할 문장(응답 relatedText에서 붙임) */
  relatedSentences?: string[];
  /** 화면용: 근거로 인용되지 않았지만 함께 확인할 문장이 있는 조항 */
  relatedOnly?: boolean;
  /** 화면용: 줄이지 않고 항상 보여 줄 조건 문장(응답 mustCheck에서 붙임) */
  mustCheck?: string;
  /** 화면용: 답변에 인용하지 않은 조항('관련 조항 더 보기'에서 연 것) */
  moreOnly?: boolean;
}

export interface AppliedProduct {
  id: string;
  name: string;
  baseDate: string;
}

export interface AnswerRequest {
  question: string;
  consultProductId: string;
  lastProductId: string | null;
}

/** R4: 모델이 고른 '함께 확인할 약관 원문'(코드가 원문 그대로 붙임) */
export interface RelatedTextItem {
  clauseId: string;
  doc: string;
  clauseNo: string;
  title: string;
  page: number;
  sentences: string[];
}

/** 답에 꼭 함께 봐야 하는 조건 문장(짝 조항). 코드가 정해 둔 약관 문장 */
export interface MustCheckItem {
  clauseId: string;
  doc: string;
  clauseNo: string;
  title: string;
  page: number;
  sentence: string;
}

export interface AnswerResponse {
  status: Exclude<AnswerStatus, 'canceled'>;
  scopeReason: ScopeReason | null;
  appliedProduct: AppliedProduct | null;
  info: string | null;
  conditions: string | null;
  evidence: EvidenceItem[];
  unverified: string | null;
  relatedText?: RelatedTextItem[];
  mustCheck?: MustCheckItem[];
  /** 답변할 때 검토했지만 evidence·relatedText에 없는 조항 ID(성공·부분 확인·보류) */
  moreClauses?: string[];
}

export interface SampleCase {
  case: string;
  request: AnswerRequest;
  response: AnswerResponse;
}

export interface AnswersDataset {
  _note?: string;
  scopeMessages: Record<ScopeReason, string>;
  cases: SampleCase[];
}

export type ChatItem =
  | {
      id: string;
      type: 'user';
      text: string;
      question: string;
    }
  | {
      id: string;
      type: 'assistant';
      question: string;
      response: AnswerResponse | { status: 'canceled' };
      isCollapsed: boolean;
    }
  | {
      id: string;
      type: 'divider';
      productName: string;
    };

export type TestLogEventType =
  | 'question_submitted'
  | 'answer_rendered'
  | 'evidence_opened'
  | 'product_changed'
  | 'request_canceled';

export interface TestLogEvent {
  timestamp: string;
  event: TestLogEventType;
  data: Record<string, unknown>;
}
