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
    return exactCase.response;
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

  // Follow-up summary or general sample question -> match relevant clause of targetProduct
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
      info: null,
      conditions: null,
      evidence: [],
      unverified: null,
    };
  }

  const quote = `[샘플] ${clause.title} 조항에서 답변에 쓴 문장`;
  const verifiedQuote = clause.text.includes(quote)
    ? quote
    : clause.text.split('. ')[0];

  if (/요약/.test(trimmed)) {
    return {
      status: 'success',
      scopeReason: null,
      appliedProduct: {
        id: targetProduct.id,
        name: targetProduct.name,
        baseDate: targetProduct.baseDate,
      },
      info: `[샘플] ${targetProduct.name} 안내 내용을 고객 설명용으로 정리했습니다. [샘플] 자세한 지급 기준과 예외 사항은 약관 ${clause.clauseNo}을 확인하세요.`,
      conditions: `[샘플] 실제 안내 전 약관 원문 확인 필요 (${clause.clauseNo})`,
      evidence: [
        {
          clauseId: clause.clauseId,
          productId: clause.productId,
          doc: clause.doc,
          clauseNo: clause.clauseNo,
          title: clause.title,
          page: clause.page,
          quote: verifiedQuote,
        },
      ],
      unverified: null,
    };
  }

  return {
    status: 'success',
    scopeReason: null,
    appliedProduct: {
      id: targetProduct.id,
      name: targetProduct.name,
      baseDate: targetProduct.baseDate,
    },
    info: `[샘플] ${targetProduct.name}의 관련 기준은 ${clause.doc} ${clause.clauseNo}(${clause.title})에서 정합니다. [샘플] 세부 내용은 원문 근거를 확인해 주세요.`,
    conditions: `[샘플] 가입 시점 및 특약 가입 여부에 따라 달라질 수 있음 (${clause.clauseNo})`,
    evidence: [
      {
        clauseId: clause.clauseId,
        productId: clause.productId,
        doc: clause.doc,
        clauseNo: clause.clauseNo,
        title: clause.title,
        page: clause.page,
        quote: verifiedQuote,
      },
    ],
    unverified: null,
  };
}
