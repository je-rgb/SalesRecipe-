import productsData from '@/data/products.json';
import clausesData from '@/data/clauses.json';
import answersData from '@/data/answers.json';
import {
  preClassifyStatus,
  verifyAndPopulateEvidence,
} from '@/lib/guideline';
import type {
  AnswersDataset,
  AnswerRequest,
  AnswerResponse,
  Clause,
  Product,
  ScopeReason,
} from '@/types/sales';

const products = productsData as Product[];
const clauses = clausesData as Clause[];
const answers = answersData as AnswersDataset;

export function getProducts(): Product[] {
  return products;
}

export function getProductById(productId: string): Product | undefined {
  return products.find((product) => product.id === productId);
}

export function getAllClauses(): Clause[] {
  return clauses;
}

export function getClauses(productId: string): Clause[] {
  return clauses.filter((clause) => clause.productId === productId);
}

export function getClauseById(clauseId: string): Clause | undefined {
  return clauses.find((clause) => clause.clauseId === clauseId);
}

export function getScopeMessages(): Record<ScopeReason, string> {
  return answers.scopeMessages;
}

export function getSampleCases() {
  return answers.cases;
}

function findProductMentionedInQuestion(question: string): Product | undefined {
  const normalized = question.replace(/\s+/g, '');
  for (const product of products) {
    const candidates = [product.name.replace(' [샘플]', ''), ...product.aliases];
    if (
      candidates.some((alias) => normalized.includes(alias.replace(/\s+/g, '')))
    ) {
      return product;
    }
  }
  return undefined;
}

/**
 * GL-1.2 챗봇 답변 지침 반영
 * 1. 대상 상품 = 상담 상품 (선택한 상품만 답함)
 * 2. 2-1 상태 사전 판정 (심사 질문, 규칙 0 상품 범위, 규칙 1 자료 없는 정보, 규칙 2 담보 지시어)
 * 3. 조항 검색 및 인용 검증/근거 칸 채우기
 */
export function resolveSampleAnswer(request: AnswerRequest): AnswerResponse {
  const trimmed = request.question.trim();

  // 1. [GL-1.2 2-1] 상태 사전 판정 (심사 질문 -> 규칙 0 -> 규칙 1 -> 규칙 2)
  const preResult = preClassifyStatus({
    question: trimmed,
    consultProductId: request.consultProductId,
    lastProductId: request.lastProductId,
    products,
    clauses,
  });

  if (preResult) {
    return preResult.response;
  }

  // 2. answers.json 정확 일치 케이스 확인 (샘플 데이터셋)
  const exactCase = answers.cases.find(
    (entry) =>
      entry.request.question.trim() === trimmed &&
      (!entry.request.consultProductId ||
        entry.request.consultProductId === request.consultProductId)
  );
  if (exactCase) {
    return exactCase.response;
  }

  // 3. 대상 상품은 항상 상담 상품 (GL-1.2 규칙: 선택한 상품만 답한다)
  const consultProduct =
    getProductById(request.consultProductId) ?? products[0];
  const targetProduct = consultProduct;

  // 4. 조항 매칭 및 샘플 응답 생성
  const productClauses = getClauses(targetProduct.id);
  const clause =
    (/유방암|소액암|분류/.test(trimmed) &&
      (productClauses.find((c) => c.doc === '특별약관') ??
        productClauses.find((c) => c.title.includes('암 분류표')))) ||
    (/면책|지급하지\s*않/.test(trimmed) &&
      productClauses.find((c) => c.title.includes('지급하지 않는 사유'))) ||
    (/보장|언제부터|개시/.test(trimmed) &&
      productClauses.find((c) => c.title.includes('보장개시일'))) ||
    productClauses[0];

  if (!clause) {
    return {
      status: 'no_data',
      scopeReason: null,
      appliedProduct: {
        id: targetProduct.id,
        name: targetProduct.name,
        baseDate: targetProduct.baseDate,
      },
      info: `이 상품의 등록 자료(약관·상품요약서)에서 해당 내용에 관한 조항을 찾지 못했습니다.`,
      conditions: '',
      evidence: [],
      unverified: '',
    };
  }

  // 인용문은 원문에 존재하는 문장 1개를 발췌
  const sentences = clause.text.split(/(?<=[.!?])\s+/);
  const firstSentence = sentences[0] || clause.text.slice(0, 100);

  // 2-5 인용 확인 & 2-4 근거 칸 채우기 통과
  const { evidence, status } = verifyAndPopulateEvidence(
    [
      {
        clauseId: clause.clauseId,
        quote: firstSentence,
      },
    ],
    getClauseById,
    'success'
  );

  return {
    status,
    scopeReason: null,
    appliedProduct: {
      id: targetProduct.id,
      name: targetProduct.name,
      baseDate: targetProduct.baseDate,
    },
    info: `${targetProduct.name}의 관련 기준은 ${clause.doc} ${clause.clauseNo}(${clause.title})에서 정합니다. 세부 내용은 원문 근거를 확인해 주세요.`,
    conditions: `가입 시점 및 특약 가입 여부에 따라 달라질 수 있음 (${clause.clauseNo})`,
    evidence,
    unverified: '',
  };
}
