import productsData from '@/data/products.json';
import clausesData from '@/data/clauses.json';
import answersData from '@/data/answers.json';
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
 * Resolves a question against sample_data/answers.json first (exact match on request.question),
 * with a deterministic [샘플] fallback for custom or example questions so the prototype works smoothly.
 */
export function resolveSampleAnswer(request: AnswerRequest): AnswerResponse {
  const trimmed = request.question.trim();

  // 1. Exact match in answers.json (per 화면설계기준 5-2)
  const exactCase = answers.cases.find(
    (entry) => entry.request.question.trim() === trimmed
  );
  if (exactCase) {
    const rawApplied = exactCase.response.appliedProduct;
    let validProduct: Product | undefined;
    let skipExactCase = false;
    if (rawApplied && rawApplied.id) {
      validProduct = getProductById(rawApplied.id);
      if (!validProduct) {
        // appliedProduct가 지금 products.json에 없는 상품(P04, P05 등)을 가리키는 사례는 건너뛰고 대체 응답 사용
        skipExactCase = true;
      }
    }
    if (!skipExactCase) {
      return {
        ...exactCase.response,
        appliedProduct: validProduct
          ? {
              id: validProduct.id,
              name: validProduct.name,
              baseDate: validProduct.baseDate,
            }
          : (rawApplied ? null : null),
      };
    }
  }

  // 2. Deterministic sample fallback adhering to U2 & U6 rules (no fabricated numbers)
  const consultProduct =
    getProductById(request.consultProductId) ?? products[0];
  const mentionedProduct = findProductMentionedInQuestion(trimmed);
  const usesDemonstrative = /그\s*상품|이\s*상품|해당\s*상품|방금/.test(trimmed);
  const targetProduct =
    mentionedProduct ??
    (usesDemonstrative && request.lastProductId
      ? getProductById(request.lastProductId) ?? consultProduct
      : consultProduct);

  // Check out-of-scope patterns
  if (/(과거병력|병력|아팠|가입\s*가능|가입돼|가입\s*될까|심사|인수)/.test(trimmed)) {
    return {
      status: 'out_of_scope',
      scopeReason: 'underwriting',
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
    };
  }

  if (/(비교|어디가\s*더|차이)/.test(trimmed) && /(A사|B사|C사)/.test(trimmed)) {
    return {
      status: 'out_of_scope',
      scopeReason: 'comparison',
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
    };
  }

  if (/(추천|뭐가\s*좋|골라)/.test(trimmed)) {
    return {
      status: 'out_of_scope',
      scopeReason: 'recommendation',
      appliedProduct: null,
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
    };
  }

  // 그 밖의 대체 응답: 실제 조항을 근거로 붙이지 않고 샘플 모드 안내 문구 반환
  return {
    status: 'unverified',
    scopeReason: null,
    appliedProduct: {
      id: targetProduct.id,
      name: targetProduct.name,
      baseDate: targetProduct.baseDate,
    },
    info: '[샘플] 샘플 모드에서는 이 질문의 답을 만들지 않습니다. 실제 답변은 ANSWER_MODE=rag로 확인해 주세요.',
    conditions: null,
    evidence: [],
    unverified: null,
  };
}
