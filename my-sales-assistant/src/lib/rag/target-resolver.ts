import productsData from '@/data/products.json';
import type { Product } from '@/types/sales';

const products = productsData as Product[];

export interface TargetResolutionResult {
  status: 'resolved' | 'not_found';
  product?: Product;
  reason?: 'consult';
}

export type ProductScopeReason = 'other_product' | 'comparison';

export interface ProductScopeResult {
  scopeReason: ProductScopeReason;
  rule: 'two_or_more_products' | 'other_product_named' | 'comparison_named' | 'other_product_unnamed' | 'product_deixis_last';
}

export function getAllProducts(): Product[] {
  return products;
}

export function getProductById(id: string): Product | undefined {
  return products.find((p) => p.id === id);
}

/**
 * 질문 텍스트에서 언급된 등록 상품들을 모두 탐색
 */
export function findMentionedProducts(question: string): Product[] {
  const normalized = question.replace(/\s+/g, '');
  const matched: Product[] = [];

  for (const product of products) {
    const candidates = [
      product.name.replace(/\s+/g, '').replace(/\[샘플\]/g, ''),
      ...product.aliases.map((a) => a.replace(/\s+/g, '')),
    ];

    if (candidates.some((cand) => cand.length > 0 && normalized.includes(cand))) {
      matched.push(product);
    }
  }

  return matched;
}

/**
 * 대상 상품 판정 (GL-1.2, 12/7 결정: 선택한 상담 상품만 답한다)
 * - 대상 상품은 항상 상담 상품(consultProductId)이다.
 * - 질문 속 다른 상품, 직전 상품(lastProductId)으로 대상 상품을 바꾸지 않는다.
 *   다른 상품을 묻는 질문은 checkProductScope()가 범위 밖으로 돌려보낸다.
 */
export function resolveTargetProduct(consultProductId: string): TargetResolutionResult {
  const product = consultProductId ? getProductById(consultProductId) : undefined;
  return product ? { status: 'resolved', product, reason: 'consult' } : { status: 'not_found' };
}

// 이름 없이 다른 상품을 가리키는 말. "다른 담보·특약·보험금"은 같은 상품 안의 이야기라 잡지 않는다.
const OTHER_PRODUCT_UNNAMED =
  /다른\s*(?:회사|보험사|상품|암보험|보험(?!금|료|기간|나이|수익자|계약자|가입금액))|타사|타\s*보험사/;
// 다른 회사'에게' 정보를 주거나 알리는 이야기(개인정보 제공, 중복 가입 알림 등)는 이 상품의 약관 내용이라 잡지 않는다.
// '에·에게·한테 + 제공·통보·넘겨 등'과 '와·과·랑·하고 + 공유'만 받는다. '에서'(그 회사 상품 이야기)와
// '에 대해·에 관해·에 비해'(그 회사 상품을 묻는 말), '랑 비교해서 알려줘'는 예외가 아니다.
const OTHER_CO = String.raw`(?:다른\s*(?:보험\s*)?(?:회사|보험사)|타\s*보험사|타사)`;
const TO_OTHER_COMPANY = new RegExp(
  `${OTHER_CO}[^?.!]{0,20}?(?:에(?!\\s*(?:서|대해|대한|관해|관한|비해))|에게|한테)\\s*[^?.!]{0,10}?(?:제공|통보|공유|조회|전달|넘기|넘겨|넘긴|넘어가|알리|알려|보내|보낸)` +
    `|${OTHER_CO}[^?.!]{0,20}?(?:와|과|랑|하고)\\s*[^?.!]{0,6}?공유`
);
// 후보 23: 개인정보 등을 넘기는 조건을 묻는 말은 '에·에게'가 없어도("협회 같은 데 넘기려면") 이 상품의 약관 내용이다.
// 다른 회사의 '상품'이나 '비교'를 묻는 말이면 예외로 하지 않는다.
const PERSONAL_INFO = /(?:개인|신용|고객|질병|상해|병력|건강|계약자)\s*(?:관련\s*)?정보/;
const HAND_OVER = /제공|통보|공유|조회|전달|넘기|넘겨|넘긴|넘어가|보내/;
const isInfoSharing = (q: string) => PERSONAL_INFO.test(q) && HAND_OVER.test(q) && !/상품|비교|차이|암보험/.test(q);
// 상품을 가리키는 지시어. "그 보험금·보험료"는 잡지 않는다.
const PRODUCT_DEIXIS =
  /(?:^|[\s,])(?:그|해당|앞의|아까\s*말한|방금\s*말한)\s*(?:상품|회사|보험(?!금|료|기간|나이|수익자|계약자|가입금액))/;

/**
 * GL-1.2 2-1 규칙 0. 상품 범위 → out_of_scope (해당하지 않으면 null)
 * 1. 등록 상품 이름(별칭 포함)이 둘 이상 → comparison
 * 2. 상담 상품이 아닌 등록 상품 이름 하나 + "비교"·"차이" → comparison, 없으면 other_product
 * 3. "다른 회사", "타사", "다른 상품"처럼 이름 없이 다른 상품을 가리킴 → other_product
 * 4. "그 상품", "해당 보험"처럼 상품을 가리키는 말 + 직전 상품이 상담 상품과 다름 → other_product
 *    (직전 상품이 같거나 없으면 걸리지 않는다. 상품을 가리키는 말이 없으면 직전 상품이 달라도 걸리지 않는다)
 */
export function checkProductScope(
  question: string,
  consultProductId: string,
  lastProductId: string | null
): ProductScopeResult | null {
  const mentioned = findMentionedProducts(question);
  if (mentioned.length >= 2) return { scopeReason: 'comparison', rule: 'two_or_more_products' };
  if (mentioned.length === 1 && mentioned[0].id !== consultProductId) {
    return /비교|차이/.test(question)
      ? { scopeReason: 'comparison', rule: 'comparison_named' }
      : { scopeReason: 'other_product', rule: 'other_product_named' };
  }
  if (OTHER_PRODUCT_UNNAMED.test(question) && !TO_OTHER_COMPANY.test(question) && !isInfoSharing(question)) return { scopeReason: 'other_product', rule: 'other_product_unnamed' };
  if (PRODUCT_DEIXIS.test(question) && lastProductId && lastProductId !== consultProductId) {
    return { scopeReason: 'other_product', rule: 'product_deixis_last' };
  }
  return null;
}

/**
 * 1장 3단계 범위 사전 확인: 가입 심사 / 인수 질의 검사
 * 질문이 가입 가능 여부, 심사 통과 여부를 묻는 경우 사전에 out_of_scope(underwriting) 판정
 *
 * - 제외(false): 이미 가입한 상태("가입되고", "가입되어", "가입돼 있", "가입된") 및 "가입 가능 나이/연령", "가입금액"
 * - 포함(true): 가입 여부를 묻는 종결 표현(돼요, 되나요, 될까, 가능해, 할 수 있어, 들 수 있어 등) 및 심사 통과
 */
export function isUnderwritingQuestion(question: string): boolean {
  const q = question.trim();

  // 1. 이미 가입한 상태 또는 나이/금액 관련 질문은 가입 심사 질문이 아님
  if (/가입\s*가능한?\s*(?:나이|연령)/.test(q)) return false;
  if (/가입\s*금액/.test(q)) return false;

  // 2. 가입 여부를 묻는 끝맺음 및 심사 통과 패턴
  // 1) 가입 가능 여부 ("가입 가능해?", "가입 가능한가요?", "가입 가능할까?" 등)
  if (/가입\s*가능(?:\s*(?:해|해요|한가|한가요|할까|할까요|합니까|한지|여부|\?|$))/.test(q)) {
    return true;
  }

  // 2) 가입(이) 되/돼 여부 끝맺음 ("가입돼요?", "가입 안 돼요?", "가입이 되나요?", "가입될까?" 등)
  //    "가입되고", "가입되어", "가입돼 있는", "가입된" 등 연결형/수식형은 제외되고 서술/의문형 종결만 매칭
  if (/가입(?:이)?\s*(?:안\s*)?(?:돼(?:요|\?|$)|되(?:나요|나|니|ㅂ니까)(?:\?|$)|될(?:까요|까|지)(?:\?|$)|됩(?:니까)(?:\?|$))/.test(q)) {
    return true;
  }

  // 3) 가입할 수 있는지 ("가입할 수 있어?", "가입할 수 있나요?" 등)
  if (/가입(?:이|을)?\s*할\s*수\s*(?:있|없)(?:어|나|네|니|을|습|요|\?|$)/.test(q)) {
    return true;
  }

  // 4) 보험/특약에 들 수 있는지 ("들 수 있어?", "보험 들 수 있어?", "암 걸렸던 사람도 들 수 있나요?" 등)
  //    "만들 수 있어", "고를 수 있어" 등 앞에 한글이 붙어 있는 용언은 제외
  if (/(?:^|[^가-힣])(?:(?:보험|특약|계약)?(?:에)?\s*)?들\s*수\s*(?:있|없)(?:어|나|네|니|을|습|요|\?|$)/.test(q)) {
    return true;
  }

  // 5) 심사 통과 / 인수 가능 여부 ("심사 통과할까요?", "인수 가능할까요?" 등)
  //    단, 앞에 "청구·지급·보험금"이 있으면 보험금 지급 심사이므로 제외, "심사 대상"은 제외
  if (/심사\s*(?:통과|승인)/.test(q)) {
    if (!/(?:청구|지급|보험금).*심사\s*(?:통과|승인)/.test(q)) {
      return true;
    }
  }
  if (/인수\s*(?:가능|심사|거절|통과)/.test(q)) return true;

  return false;
}
