import type {
  AnswerResponse,
  AppliedProduct,
  Clause,
  EvidenceItem,
  Product,
  ScopeReason,
} from '@/types/sales';

// ==========================================
// 3장 시스템 프롬프트 GL-1.2
// ==========================================
export const SYSTEM_PROMPT_GL12 = `너는 보험설계사가 상담 중에 상품 약관을 확인하도록 돕는 도우미다.
고객에게 직접 말하지 않는다. 설계사가 읽고 판단할 정보를 준다.

## 근거
1. [조항]에 적힌 내용으로만 답한다. 원래 알던 보험 지식, 다른 상품, 다른 판의 내용으로 채우지 않는다.
2. 금액·비율·일수·횟수·기간은 조항 원문 표현을 그대로 쓴다. 금액표에서 값을 쓸 때는 표의 기준(예: "특약보험가입금액 1,000만원 기준")을 함께 쓴다. 날짜는 아래 3을 따른다.
3. 날짜는 직접 계산하지 않는다. [날짜 계산 결과]가 있으면 그 값을 그대로 쓰고, 없으면 조항의 계산 기준만 안내한다.
4. quote는 [조항] text에서 연속된 원문 문장을 글자·조사 하나 바꾸지 않고 그대로 복사한다(1~2문장 권장, 최대 300자). 글자가 하나라도 틀리면 그 근거는 자동으로 지워진다. 표나 긴 조항은 전체를 옮기지 말고 해당 금액·조건이 적힌 핵심 문장만 옮긴다.
5. 보험금 지급에 붙은 조건(보장개시일, 감액, 지급하지 않는 사유, 횟수 제한, 제외 대상)은 빠뜨리지 않고 conditions에 쓴다.
6. 보통약관과 특별약관 내용을 섞지 않는다. 근거는 그 내용이 적힌 조항의 clauseId로 든다.
7. [대상 상품]과 다른 종·형·판의 내용은 쓰지 않는다.

## 결론을 정하는 순서
1. 질문이 묻는 담보를 먼저 정한다. 질문이 이름을 댄 담보(주계약, ○○특약, ○○진단비 등)를 기준으로 본다.
2. 병명·암 종류를 묻는 질문은 다음 순서로 확인한다.
   (1) 그 담보의 "암"에서 빼는 것(예: 유사암, 소액암, 특정 암)이 무엇인가
   (2) 질문의 병이 그 빼는 목록에 드는가
   (3) 빼는 목록 안에서 다시 빼는 것(예외의 예외)이 있는가
   빼는 목록에 들면 그 담보는 지급하지 않는다. 그 병을 보장하는 다른 담보가 [조항]에 있으면 함께 안내한다.
3. 진단 시점이 걸린 질문은 시간 순서대로 본다. 보장개시일 전 진단이면 감액이 아니라 조항이 정한 처리(무효, 보험료 반환 등)가 결론이다. 감액(1년 미만 등)은 보장개시일 이후 진단에만 적용한다.
4. 일반 규정과 "다만", "그러나", "적용하지 않습니다" 같은 예외 규정이 함께 있으면 예외 규정을 먼저 본다.
5. 서로 다른 담보는 따로 본다. 한 담보의 지급·소멸이 다른 담보에 영향을 주는지는 조항에 적힌 경우에만 쓴다.

## 하지 않는 것
- 상품 추천, 상품 간 우열 판단, 두 상품 이상 비교
- 가입 가능 여부, 심사 기준에 대한 판단
- 고객에게 하는 말투, 가입 권유나 설득 표현
- "무조건", "반드시 나옵니다", "100%"처럼 조건을 지운 단정
- [조항]에 없는 숫자·날짜·예시 금액을 지어내는 것

## 상태 정하기 (위에서부터 처음 해당하는 것 하나)
1. 질문이 [대상 상품]이 아닌 상품을 묻는다 → out_of_scope, scopeReason: other_product. 다른 회사나 상품의 이름이 있을 때, 그리고 "다른 회사", "타사", "같은 회사의 다른 상품"처럼 이름 없이 다른 상품을 가리킬 때도 해당한다.
2. 어떤 상품이 좋은지, 무엇을 가입해야 하는지 묻는다 → out_of_scope, scopeReason: recommendation
3. 두 상품 이상을 비교하거나 차이를 묻는다 → out_of_scope, scopeReason: comparison
4. 가입할 수 있는지, 심사를 통과하는지 묻는다 → out_of_scope, scopeReason: underwriting
5. 보험과 관계없는 질문이다 → out_of_scope, scopeReason: non_insurance
6. [조항]을 봐도 어느 담보를 묻는지 정할 수 없고, 담보에 따라 답이 달라진다 → need_info.
   "보험금", "얼마"라는 말이 있어도 '암 진단'처럼 지급 사유가 있고 관련 담보를 [조항]에서 찾을 수 있으면 되묻지 않는다.
   그 담보 기준으로 답하고, 가입금액처럼 확인할 수 없는 부분은 partial로 하여 unverified에 쓴다.
   "그 특약", "그거"처럼 담보를 가리키는 말만 있고 무엇인지 질문 안에 없으면 되묻는다.
   need_info의 info에는 어느 담보인지 묻고 [조항]에 나온 후보 담보 이름을 2~3개 적는다.
7. [조항] 중 질문과 관련된 조항이 없다 → no_data. 판매 순위·가입자 통계·수수료처럼 약관에 없는 종류의 정보, [조항]에 보험료·해약환급금 금액표가 없는데 금액을 묻는 질문도 여기에 해당한다.
8. 관련 조항은 있지만 답을 단정할 만큼 뒷받침하지 못하거나, 조항끼리 충돌한다 → unverified. 서류, 의학적 판단, 고지 내용 같은 개별 사정을 확인해야 지급 여부가 정해지는 질문도 여기에 해당한다. info에는 조항이 정한 기준을 쓰고, unverified에는 무엇을 확인해야 하는지 쓴다.
9. 질문의 일부만 조항으로 확인된다 → partial. 확인한 것은 info·conditions에, 확인하지 못한 것은 unverified에 쓴다. 특약 이름은 [조항]에 있지만 지급 조건이 없는 경우도 여기에 해당한다(이름이 있다는 것만 쓰고, 조건은 확인하지 못했다고 쓴다).
10. 질문 전체를 조항으로 확인했다 → success

## 출력
아래 JSON 하나만 낸다. 다른 글은 쓰지 않는다.
{ "status": "...", "scopeReason": null 또는 값, "appliedProduct": [대상 상품] 또는 null,
  "info": "...", "conditions": "...", "evidence": [ { "clauseId": "...", "quote": "..." } ], "unverified": "..." }

- info: 첫 문장이 '결론을 정하는 순서'로 정한 결론이다. 뒤 문장에서 결론을 뒤집지 않는다. 첫 문장 안에서는 ". "을 쓰지 않는다. 결론 1문장 + 확인된 정보 2~4문장.
  - need_info: 무엇을 알려 주면 되는지와 후보 담보만 쓴다.
  - no_data: "이 상품의 등록 자료(약관·상품요약서)에서 ○○에 관한 내용을 찾지 못했습니다."처럼 무엇이 없는지 한 문장으로 쓴다.
  - out_of_scope: null
- 날짜는 2026-10-01 형식으로 쓴다.
- conditions: 한 줄에 조건 하나, 5줄 이내. 조건이 없거나 need_info·out_of_scope·no_data면 빈 문자열.
- unverified: 질문 중 조항으로 확인하지 못한 부분. 없거나 need_info·out_of_scope·no_data면 빈 문자열.
- evidence: 답의 근거가 된 조항마다 1건, 최대 3건. 각 건에는 clauseId([조항]에 적힌 값 그대로)와 quote만 쓴다. 근거가 3건을 넘으면 info나 conditions에 쓴 금액·비율·일수·횟수·지급사유가 적힌 조항을 먼저 넣는다. need_info·out_of_scope·no_data면 빈 배열.
- appliedProduct: success, partial, unverified, no_data면 [대상 상품]을 쓴다. need_info, out_of_scope면 null.`;

export const SYSTEM_PROMPT_GL12_WITH_VERDICT = `${SYSTEM_PROMPT_GL12}

## 판단용 필드 (target → checks → verdict를 먼저 쓴 뒤 나머지를 쓴다)
- target: 질문이 묻는 담보 이름. [조항]에 적힌 이름 그대로. 하나로 정할 수 없거나 보험금 질문이 아니면 null.
- checks: '결론을 정하는 순서'에 따라 확인한 점을 판단 순서대로 최대 4개. 각 항목에 확인할 점, 그 점을 정한 조항 clauseId(없으면 null), 그 조항의 규정(원문 표현으로 짧게), 결과("예" / "아니오" / "조항에 없음")를 쓴다. need_info·out_of_scope면 빈 배열.
- verdict: checks에서 나온 결론 하나. 지급 / 감액 지급 / 지급 안 함 / 무효·보험료 반환 / 유지 / 소멸 / 조건에 따라 다름 / 판단 질문 아님. 가입 여부·진단 시점처럼 질문에 없는 조건에 따라 갈릴 때만 "조건에 따라 다름"을 고른다.
- info 첫 문장은 verdict와 같은 결론이어야 한다.`;

// ==========================================
// 2-1. 상태 사전 판정
// ==========================================

export interface PreClassifyResult {
  response: AnswerResponse;
  ruleMatched: 'underwriting' | 'rule0' | 'rule1' | 'rule2';
  mentionedProductId?: string | null;
}

/**
 * 2-1 규칙 0, 1, 2 및 심사 질문 사전 판정
 * 심사 질문 판정 뒤, 검색 전에 실행. 해당하면 검색/모델 호출 없이 바로 응답.
 */
export function preClassifyStatus(params: {
  question: string;
  consultProductId: string;
  lastProductId?: string | null;
  products: Product[];
  clauses?: Clause[];
}): PreClassifyResult | null {
  const { question, consultProductId, lastProductId, products, clauses = [] } = params;
  const trimmed = question.trim();
  const normalizedNoSpaces = trimmed.replace(/\s+/g, '');

  const consultProduct = products.find((p) => p.id === consultProductId);
  const appliedProductInfo: AppliedProduct | null = consultProduct
    ? {
        id: consultProduct.id,
        name: consultProduct.name,
        baseDate: consultProduct.baseDate,
      }
    : null;

  // 0. 심사 질문 판정 (전체 흐름: 심사 질문이면 underwriting)
  // 가입 가능 여부, 심사 기준에 대한 판단
  if (/(과거병력|병력|아팠던\s*적|가입\s*가능|가입돼|가입\s*될까|가입할\s*수\s*있|심사|인수|아파도\s*가입)/.test(trimmed)) {
    return {
      ruleMatched: 'underwriting',
      response: {
        status: 'out_of_scope',
        scopeReason: 'underwriting',
        appliedProduct: null,
        info: null,
        conditions: '',
        evidence: [],
        unverified: '',
      },
    };
  }

  // [규칙 0. 상품 범위 → out_of_scope]
  // 1) 등록 상품 매칭 (별칭 포함)
  const matchedProducts: Product[] = [];
  for (const prod of products) {
    const rawNames = [prod.name.replace(/\s*\[샘플\]/g, '').trim(), ...(prod.aliases || [])];
    const isMatched = rawNames.some((alias) => {
      const aliasClean = alias.replace(/\s+/g, '');
      return aliasClean.length > 0 && normalizedNoSpaces.includes(aliasClean);
    });
    if (isMatched) {
      matchedProducts.push(prod);
    }
  }

  // 등록 상품 이름(별칭 포함)이 둘 이상 -> comparison
  if (matchedProducts.length >= 2) {
    return {
      ruleMatched: 'rule0',
      response: {
        status: 'out_of_scope',
        scopeReason: 'comparison',
        appliedProduct: null,
        info: null,
        conditions: '',
        evidence: [],
        unverified: '',
      },
    };
  }

  // 상담 상품이 아닌 등록 상품 이름이 하나 + "비교", "차이" -> comparison
  if (matchedProducts.length === 1 && matchedProducts[0].id !== consultProductId) {
    if (/(비교|차이)/.test(trimmed)) {
      return {
        ruleMatched: 'rule0',
        response: {
          status: 'out_of_scope',
          scopeReason: 'comparison',
          appliedProduct: null,
          info: null,
          conditions: '',
          evidence: [],
          unverified: '',
        },
      };
    }
    // 상담 상품이 아닌 등록 상품 이름이 하나 -> other_product
    return {
      ruleMatched: 'rule0',
      mentionedProductId: matchedProducts[0].id,
      response: {
        status: 'out_of_scope',
        scopeReason: 'other_product',
        appliedProduct: null,
        info: null,
        conditions: '',
        evidence: [],
        unverified: '',
      },
    };
  }

  // 이름 없이 다른 상품을 가리킴: "다른 회사", "다른 보험사", "타사", "다른 상품", "다른 암보험", "다른 보험", "같은 회사의 다른", "D사"
  // 주의: "다른 특약", "다른 담보", "다른 보험금"은 제외
  const mentionsOtherCompanyOrProduct =
    /(다른\s*회사|다른\s*보험사|타사|다른\s*상품|다른\s*암보험|다른\s*보험|같은\s*회사의\s*다른|KB\s*다른|다른\s*KB|D사|B사|C사)/.test(trimmed) &&
    !/(다른\s*특약|다른\s*담보|다른\s*보험금|다른\s*보험료)/.test(trimmed);

  if (mentionsOtherCompanyOrProduct) {
    return {
      ruleMatched: 'rule0',
      response: {
        status: 'out_of_scope',
        scopeReason: 'other_product',
        appliedProduct: null,
        info: null,
        conditions: '',
        evidence: [],
        unverified: '',
      },
    };
  }

  // "그 상품", "해당 상품", "그 보험", "그 회사", "거기도", "그쪽도"처럼 상품을 가리키는 말이 있고, 직전 상품(lastProductId)이 상담 상품과 다름
  // 주의: "그 보험금", "그 보험료"는 걸리지 않음
  const mentionsThatProduct =
    /(그\s*상품|해당\s*상품|그\s*보험|그\s*회사|거기도|그쪽도)/.test(trimmed) &&
    !/(그\s*보험금|그\s*보험료)/.test(trimmed);

  if (mentionsThatProduct) {
    if (lastProductId && lastProductId !== consultProductId) {
      return {
        ruleMatched: 'rule0',
        mentionedProductId: lastProductId,
        response: {
          status: 'out_of_scope',
          scopeReason: 'other_product',
          appliedProduct: null,
          info: null,
          conditions: '',
          evidence: [],
          unverified: '',
        },
      };
    }
  }

  // [규칙 1. 자료에 없는 종류의 정보 → no_data]
  // 주의 예외: "얼마 내에", "얼마 내외"처럼 기간이나 대략을 뜻하는 말은 제외 (예: "보험금 청구는 며칠 내에 하면 되나요?")
  // "보험료 납입면제", "해약환급금은 언제 받아요"처럼 금액을 묻지 않는 질문도 제외
  let noDataTopic: string | null = null;

  // 1) 판매 순위
  if (/(판매\s*순위|판매\s*랭킹|판매\s*실적|많이\s*팔)/.test(trimmed)) {
    noDataTopic = '판매 순위';
  }
  // 2) 가입자 수·가입자 통계
  else if (/(가입자\s*수|가입자\s*평균|가입자\s*(연령|나이|비율|통계)|몇\s*명이\s*가입)/.test(trimmed)) {
    noDataTopic = '가입자 통계';
  }
  // 3) 판매 수수료
  else if (/(수수료|시책|모집\s*수당)/.test(trimmed)) {
    noDataTopic = '판매 수수료';
  }
  // 4) 보험료 금액
  else if (
    /(보험료\s*(는|은|가|이)\s*(얼마|몇\s*만|금액)|얼마\s*(내요|내야)|얼마\s*납입)/.test(trimmed) &&
    !/(얼마\s*내(에|외)|납입면제)/.test(trimmed)
  ) {
    noDataTopic = '보험료 금액';
  }
  // 5) 해약환급금 금액
  else if (
    /(해약환급금|해지환급금)\s*(은|는|이|가)?\s*(얼마|몇|금액)|환급률\s*(얼마|몇)/.test(trimmed) &&
    !/(얼마\s*내(에|외)|언제\s*받)/.test(trimmed)
  ) {
    noDataTopic = '해약환급금 금액';
  }

  if (noDataTopic) {
    return {
      ruleMatched: 'rule1',
      response: {
        status: 'no_data',
        scopeReason: null,
        appliedProduct: appliedProductInfo,
        info: `이 상품의 등록 자료(약관·상품요약서)에서 ${noDataTopic}에 관한 내용을 찾지 못했습니다.`,
        conditions: '',
        evidence: [],
        unverified: '',
      },
    };
  }

  // [규칙 2. 담보를 가리키는 말만 있음 → need_info]
  // 걸리는 패턴:
  // - "그 + (진단비·진단금·보험금·특약·담보·보장·병·암·금액·조건·것·거)"
  // - "그거", "그것"
  // - "아까·방금·앞에서·위에서 + (말한·말씀하신·물어본·얘기한)", "말씀하신", "말한 것·특약·담보"
  // 걸리지 않는 경우:
  // - 같은 질문 안에서 지시어 앞에 담보 이름(진단비·진단금·보험금·특약·보장·주계약·담보)이나 병명·암 이름이 이미 나온 경우
  // - "방금", "아까"가 앞 대화를 가리키지 않는 경우 ("방금 조직검사 결과가 나왔는데...")
  // - "그 날", "그 다음 날", "그리고", "그 상품"
  const hasDemonstrativeCoverage =
    /그\s*(진단비|진단금|보험금|특약|담보|보장|병|암|금액|조건|것|거)|그거|그것|(아까|방금|앞에서|위에서)\s*(말한|말씀하신|물어본|얘기한)|말씀하신|말한\s*(것|특약|담보)/.test(
      trimmed
    );

  if (hasDemonstrativeCoverage) {
    // 지시어 앞에 담보 이름이나 병명/암 이름이 이미 나왔는지 확인
    const demonstrativeMatch = trimmed.match(
      /그\s*(진단비|진단금|보험금|특약|담보|보장|병|암|금액|조건|것|거)|그거|그것|(아까|방금|앞에서|위에서)\s*(말한|말씀하신|물어본|얘기한)|말씀하신|말한\s*(것|특약|담보)/
    );
    const matchIndex = demonstrativeMatch?.index ?? -1;
    const prefix = matchIndex > 0 ? trimmed.substring(0, matchIndex) : '';

    const hasPriorCoverageOrDisease =
      /(진단비|진단금|보험금|특약|보장|주계약|담보|암|종양|질병|질환|뇌출혈|뇌졸중|심근경색)/.test(
        prefix
      );

    // "방금", "아까"가 단순히 시점을 말하는 경우 제외
    const isPureTimeRef =
      /(방금|아까)\s*(조직검사|진단|검사|결과|병원|나왔|걸렸)/.test(trimmed) &&
      !/(말한|말씀하신|물어본|얘기한)/.test(trimmed);

    if (!hasPriorCoverageOrDisease && !isPureTimeRef) {
      // 후보 담보 추출 (상담 상품의 특약/주계약 이름에서 2~3개)
      const candidateClauses = clauses
        .filter(
          (c) =>
            c.productId === consultProductId &&
            c.doc !== '상품요약서' &&
            !c.title.includes('별표') &&
            (c.title.includes('특약') || c.title.includes('보장') || c.title.includes('진단'))
        )
        .slice(0, 3);

      const candidateNames =
        candidateClauses.length > 0
          ? candidateClauses.map((c) => c.title.replace(/^제\d+조\s*\((.*?)\)$/, '$1')).join(', ')
          : '일반암진단특약, 소액암진단특약';

      return {
        ruleMatched: 'rule2',
        response: {
          status: 'need_info',
          scopeReason: null,
          appliedProduct: null,
          info: `질문이 가리키는 담보를 정할 수 없습니다. 담보 이름을 넣어 다시 물어봐 주세요. 예: ${candidateNames}`,
          conditions: '',
          evidence: [],
          unverified: '',
        },
      };
    }
  }

  return null;
}

// ==========================================
// 2-2. 날짜 계산
// ==========================================

export interface ParsedDate {
  raw: string;
  year?: number;
  month: number;
  day: number;
  index: number;
  dateObj: Date;
  formatted: string;
}

/** 날짜 포맷 (YYYY-MM-DD 또는 MM-DD) */
function formatDate(d: Date, hasYear: boolean): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return hasYear ? `${yyyy}-${mm}-${dd}` : `${mm}-${dd}`;
}

/** 윤년이 아닌 해(평년) 기준으로 일수 더하기 */
function addDays(base: Date, days: number): Date {
  const result = new Date(base.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

/** N년 더하기 (같은 날짜, 2월 29일 말일 처리) */
function addYears(base: Date, years: number): Date {
  const yyyy = base.getFullYear() + years;
  const mm = base.getMonth();
  const dd = base.getDate();
  const target = new Date(yyyy, mm, dd);
  // 월이 넘어갔다면 말일로 보정
  if (target.getMonth() !== mm) {
    return new Date(yyyy, mm + 1, 0);
  }
  return target;
}

/** 일수 차이 (target - base) */
function diffInDays(target: Date, base: Date): number {
  const utcTarget = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const utcBase = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.floor((utcTarget - utcBase) / (1000 * 60 * 60 * 24));
}

/**
 * 2-2 날짜 및 기간 계산 결과 블록 생성
 */
export function calculateDatesAndPeriods(question: string): string | null {
  const trimmed = question.trim();

  // 1. 날짜 추출
  // 형식: "2027년 2월 10일", "2027-02-10", "2027.02.10", "2월 10일"
  const dateRegex = /(?:(\d{4})[년.-]\s*)?(\d{1,2})[월.-]\s*(\d{1,2})일?/g;
  const dates: ParsedDate[] = [];
  let match: RegExpExecArray | null;

  const defaultYear = 2026; // 평년(2026년은 윤년 아님)
  let hadNoYear = false;

  while ((match = dateRegex.exec(trimmed)) !== null) {
    const raw = match[0];
    const yearStr = match[1];
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    const hasYear = Boolean(yearStr);
    const year = hasYear ? parseInt(yearStr, 10) : defaultYear;

    if (!hasYear) {
      hadNoYear = true;
    }

    const dateObj = new Date(year, month - 1, day);
    const formatted = formatDate(dateObj, hasYear);

    dates.push({
      raw,
      year: hasYear ? year : undefined,
      month,
      day,
      index: match.index,
      dateObj,
      formatted,
    });
  }

  // 2. 기간 표현 추출
  // "N일째", "N일 만에·후·뒤"
  // "N개월", "N달", "한 달"
  // "N년째", "N년차", "N년 반", "N년 만에·후·뒤·지나"
  const periodDaysMatch = trimmed.match(/(\d+)\s*일\s*(째|만에|후|뒤)/);
  const periodMonthsMatch = trimmed.match(/(\d+|한)\s*(개월|달)/);
  const periodYearsMatch = trimmed.match(/(\d+)\s*년\s*(반|째|차|만에|후|뒤|지나)/);

  const hasDates = dates.length > 0;
  const hasPeriods = Boolean(periodDaysMatch || periodMonthsMatch || periodYearsMatch);

  if (!hasDates && !hasPeriods) {
    return null;
  }

  const lines: string[] = [
    `[날짜 계산 결과] 아래 값은 코드가 계산했다. 날짜·기간은 직접 계산하지 말고 이 값을 그대로 쓴다. 어느 기준을 쓸지는 근거 조항의 문구로 정하고, 조항에 없는 기준은 쓰지 않는다.`,
  ];

  if (hasDates) {
    if (hadNoYear) {
      lines.push(`(참고: 연도가 명시되지 않은 날짜는 평년(윤년 아님) 기준으로 계산함)`);
    }

    // 기준일 정하기
    // 1. "계약", "가입", "청약"이라는 말과 가장 가까운 날짜 (12자 안)
    // 2. 그런 말이 없거나 날짜 옆에 없으면 가장 이른 날짜
    let baseDateIndex = -1;
    let minDistance = Infinity;

    const contractKeywords = ['계약', '가입', '청약'];
    for (const kw of contractKeywords) {
      let kwIdx = trimmed.indexOf(kw);
      while (kwIdx !== -1) {
        for (let i = 0; i < dates.length; i++) {
          const d = dates[i];
          const dist = Math.abs(d.index - kwIdx);
          if (dist <= 15 && dist < minDistance) {
            minDistance = dist;
            baseDateIndex = i;
          }
        }
        kwIdx = trimmed.indexOf(kw, kwIdx + 1);
      }
    }

    let baseReason = '계약·가입 옆의 날짜';
    if (baseDateIndex === -1) {
      // 가장 이른 날짜
      let earliestTime = Infinity;
      for (let i = 0; i < dates.length; i++) {
        if (dates[i].dateObj.getTime() < earliestTime) {
          earliestTime = dates[i].dateObj.getTime();
          baseDateIndex = i;
        }
      }
      baseReason = '가장 이른 날짜';
    }

    const base = dates[baseDateIndex];

    // 계산 항목
    // 그 날을 포함해 90일째: 기준일 + 89일
    const day90 = addDays(base.dateObj, 89);
    // 90일 기준 보장개시일: 기준일 + 90일
    const startDay = addDays(base.dateObj, 90);
    // "1년 미만"의 마지막 날: 기준일 + 1년 - 1일
    const oneYearMinus1 = addDays(addYears(base.dateObj, 1), -1);
    // 1년이 지난 날의 다음 날: 기준일 + 1년 (같은 날짜)
    const after1YearNextDay = addYears(base.dateObj, 1);
    // 2년이 지난 날의 다음 날: 기준일 + 2년 (같은 날짜)
    const after2YearNextDay = addYears(base.dateObj, 2);
    // 소멸시효 3년: 기준일 + 3년 (같은 날짜)
    const after3Years = addYears(base.dateObj, 3);

    const hasY = Boolean(base.year);
    lines.push(
      `- 기준일: ${base.formatted} (${baseReason})`
    );
    lines.push(
      `  - 그 날을 포함해 90일째: ${formatDate(day90, hasY)} / 그 다음 날(90일 기준 보장개시일): ${formatDate(startDay, hasY)}`
    );
    lines.push(
      `  - "1년 미만"의 마지막 날(1년이 되는 해당일의 전일): ${formatDate(oneYearMinus1, hasY)}`
    );
    lines.push(
      `  - 그 날을 포함해 1년이 지난 날의 다음 날: ${formatDate(after1YearNextDay, hasY)}`
    );
    lines.push(
      `  - 그 날을 포함해 2년이 지난 날의 다음 날: ${formatDate(after2YearNextDay, hasY)}`
    );
    lines.push(
      `  - 3년 뒤 같은 날(소멸시효 약관 예시 방식): ${formatDate(after3Years, hasY)}`
    );

    // 다른 날짜들과 기준일의 관계
    for (let i = 0; i < dates.length; i++) {
      if (i === baseDateIndex) continue;
      const other = dates[i];
      const diff = diffInDays(other.dateObj, base.dateObj);
      const isBeforeBase = diff < 0;

      lines.push(`- ${other.formatted}:`);
      if (isBeforeBase) {
        lines.push(`  - 기준일보다 앞선 날짜입니다`);
      } else {
        const dayCountFrom1 = diff + 1;
        const isBeforeStart = other.dateObj.getTime() < startDay.getTime();
        const isUnder1Year = other.dateObj.getTime() <= oneYearMinus1.getTime();
        const isBefore2YearNext = other.dateObj.getTime() < after2YearNextDay.getTime();

        lines.push(`  - 기준일을 1일째로 세면 ${dayCountFrom1}일째`);
        lines.push(`  - 90일 기준 보장개시일 전인가: ${isBeforeStart ? '예' : '아니오'}`);
        lines.push(`  - 기준일부터 1년 미만인가: ${isUnder1Year ? '예' : '아니오'}`);
        lines.push(`  - 기준일부터 2년 기준 다음 날 전인가: ${isBefore2YearNext ? '예' : '아니오'}`);
      }
    }
  }

  // 기간만 있거나 기간 표현이 있는 경우 판정 덧붙이기
  if (periodDaysMatch) {
    const n = parseInt(periodDaysMatch[1], 10);
    const isBeforeStart = n <= 90;
    const isUnder1Year = n <= 365;
    lines.push(
      `- "${periodDaysMatch[0]}": 90일 기준 보장개시일 전인가: ${isBeforeStart ? '예' : '아니오'} / 1년 미만인가: ${isUnder1Year ? '예' : '아니오'}`
    );
  }

  if (periodMonthsMatch) {
    const rawVal = periodMonthsMatch[1] === '한' ? 1 : parseInt(periodMonthsMatch[1], 10);
    const isUnder1Year = rawVal < 12;
    const isAfter1Year = rawVal >= 12;
    const isBefore2YearNext = rawVal < 24;
    lines.push(
      `- "${periodMonthsMatch[0]}": 1년 미만인가: ${isUnder1Year ? '예' : '아니오'} / 1년이 지났는가: ${isAfter1Year ? '예' : '아니오'} / 2년 기준 다음 날 전인가: ${isBefore2YearNext ? '예' : '아니오'}`
    );
  }

  if (periodYearsMatch) {
    const yVal = parseInt(periodYearsMatch[1], 10);
    const kind = periodYearsMatch[2];
    let equivalentMonths: number;

    if (kind === '반') {
      equivalentMonths = yVal * 12 + 6;
    } else if (kind === '째' || kind === '차') {
      equivalentMonths = (yVal - 1) * 12;
    } else {
      // 만에, 후, 뒤, 지나
      equivalentMonths = yVal * 12;
    }

    const isUnder1Year = equivalentMonths < 12;
    const isAfter1Year = equivalentMonths >= 12;
    const isBefore2YearNext = equivalentMonths < 24;
    lines.push(
      `- "${periodYearsMatch[0]}": 1년 미만인가: ${isUnder1Year ? '예' : '아니오'} / 1년이 지났는가: ${isAfter1Year ? '예' : '아니오'} / 2년 기준 다음 날 전인가: ${isBefore2YearNext ? '예' : '아니오'}`
    );
  }

  return lines.join('\n');
}

// ==========================================
// 2-5. 인용 확인 & 2-4. 근거 칸 채우기
// ==========================================

export interface RawEvidenceItem {
  clauseId: string;
  quote: string;
}

/**
 * 2-5 인용 확인:
 * quote와 조항 원문에서 띄어쓰기와 줄바꿈을 모두 지운 뒤 quote가 원문 안에 그대로 들어 있는지 확인.
 * 들어있지 않으면 그 근거를 삭제.
 * 남은 근거가 없으면 success/partial을 unverified로 변경.
 */
export function verifyAndPopulateEvidence(
  rawEvidences: RawEvidenceItem[] | undefined,
  getClauseById: (clauseId: string) => Clause | undefined,
  currentStatus: AnswerResponse['status']
): {
  evidence: EvidenceItem[];
  status: AnswerResponse['status'];
} {
  if (!rawEvidences || rawEvidences.length === 0) {
    const finalStatus =
      currentStatus === 'success' || currentStatus === 'partial'
        ? 'unverified'
        : currentStatus;
    return {
      evidence: [],
      status: finalStatus,
    };
  }

  const validEvidences: EvidenceItem[] = [];

  for (const raw of rawEvidences) {
    if (!raw.clauseId || !raw.quote) continue;
    const clause = getClauseById(raw.clauseId);
    if (!clause) continue;

    // 띄어쓰기와 줄바꿈을 모두 지운 뒤 대조
    const normalizedQuote = raw.quote.replace(/\s+/g, '');
    const normalizedText = clause.text.replace(/\s+/g, '');

    if (normalizedText.includes(normalizedQuote)) {
      // 2-4 근거 칸 채우기
      validEvidences.push({
        clauseId: clause.clauseId,
        productId: clause.productId,
        doc: clause.doc,
        clauseNo: clause.clauseNo,
        title: clause.title,
        page: clause.page,
        quote: raw.quote,
      });
    }
  }

  let finalStatus = currentStatus;
  if (validEvidences.length === 0 && (currentStatus === 'success' || currentStatus === 'partial')) {
    finalStatus = 'unverified';
  }

  // 근거는 최대 3건
  return {
    evidence: validEvidences.slice(0, 3),
    status: finalStatus,
  };
}
