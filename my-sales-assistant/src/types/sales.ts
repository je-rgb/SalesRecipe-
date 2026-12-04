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
  clauseNo: string;
  title: string;
  page: number;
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

export interface AnswerResponse {
  status: Exclude<AnswerStatus, 'canceled'>;
  scopeReason: ScopeReason | null;
  appliedProduct: AppliedProduct | null;
  info: string | null;
  conditions: string | null;
  evidence: EvidenceItem[];
  unverified: string | null;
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
