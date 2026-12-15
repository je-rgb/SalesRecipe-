# 세일즈 레시피 RAG 백엔드 개발 명세서 (spec_backend.md)

> **버전**: v1.3 (2026-12-14)  
> **상태**: 구현 반영본. 1~3장 처리 순서·상태 표·응답 meta를 답변지침 GL-1.3 기준으로 갱신. v1.3에서 검색 기준, 시간 제한, 중단 처리, DB 표, 로그 칸을 현재 코드에 맞춤 (v1.1: 2026-12-07 구현 전 확정본)  
> **작성자**: 백엔드 개발 담당  
> **기준 문서**: 
> - 제출본 06 v2.1 4·5장, 05 v2.1, 04 v2.0, 02 v2.1, 01 v1.0 (우선순위: 06 > 05 > 04 > 02 > 01)
> - `프로토타입_공통규칙_v1.5.md` (U1~U7, 1-1 API 키 보호 규칙)
> - `프로토타입_백엔드_공통규칙_결정안.md` (B1~B8 전부 권장안 A 적용)
> - `챗봇_답변지침_GL-1.3.md` (현재 프롬프트·사전 판정·코드 블록 규칙. 코드는 여기에 '함께 확인할 원문' 고르기를 더한 `GL-1.3+R4`. GL-1.0 설계 문서 `03_챗봇_답변지침_설계_v1.0.md`의 후속판)
> - `02_RAG_성능지표_설계_v1.0.md` (응답 meta 및 로깅 4층 지표)
> - `기술스택_제안_v7.pdf` (Next.js App Router + AI SDK + PGlite/pgvector + Gemini 임베딩)

---

## 1. 처리 흐름 (End-to-End Pipeline)

질문 요청 수신부터 응답 반환 및 로깅까지의 7단계 처리 흐름이다. 각 단계의 판단 주체와 근거 문서 번호를 명시한다.

```
[클라이언트 요청] (POST /api/answer)
       │
       ▼
[1단계] 요청 수신, 일일 요청 상한 검사 및 기본 검증
       ├─ [일일 상한 500회 초과 시] ─► error 반환
       ▼
[2단계] 대상 상품 = 상담 상품 (Code)
       ▼
[3단계] 범위·상태 사전 확인 (Code, 해당하면 모델 호출 없이 즉시 반환)
       ├─ [가입 심사·인수 질문] ──────────► out_of_scope (underwriting)
       ├─ [다른 상품·비교 질문] ──────────► out_of_scope (other_product / comparison)
       ├─ [상담 상품을 찾을 수 없음] ─────► out_of_scope (other_product)
       ├─ [자료에 없는 종류의 정보] ──────► no_data
       └─ [담보를 가리키는 말만 있음] ────► need_info
       ▼
[4단계] 약관 임베딩 검색 (Code: 대상 상품 조항 한정, 임베딩 20초 제한)
       │   상위 5개 + 6~10위 중 가까운 조항 + 요약서 보조 색인 1개 + 쟁점 조항
       ├─ [검색 결과 0건] ────────► no_data 즉시 반환
       ▼
[5단계] LLM 모델 호출 (Model: GL-1.3 지침 + 판단용 필드 + JSON 스키마 강제, gpt-6-luna 추론 low)
       │   프롬프트 끝에 코드 블록: 날짜 계산 결과 → 갱신 나이 → 분류 판정 결과 → 담보별 보장개시·감액 표 → 표 안내 → 문구 주의 → 답변 주의 (해당할 때만)
       │   첫 호출이 10초를 넘기면 끊고 1회 재호출 (전체 30초)
       │   답이 약관과 어긋나는 정해진 유형이면 1회 재질문, 또 어긋나면 unverified 안내로 교체
       ├─ [30초 초과 / 파싱 실패] ─► error 반환
       ▼
[6단계] 인용 일치 확인 (Code: 띄어쓰기·줄바꿈을 지운 뒤 포함 여부 대조)
       ├─ [불일치 인용 제거]
       ├─ [빠진 인용 채움]
       ├─ [남은 근거 0건 시] ─────► status = unverified 전환
       └─ [특약·보장이 없다고 단정] ► no_data 안내로 교체
       ▼
[7단계] 응답 반환 (U6 + meta) 및 콘솔 로깅 (단일행 JSON)
```

### 단계별 상세 명세 및 근거

| 단계 | 처리 내용 | 근거 문서 및 절 |
|---|---|---|
| **1. 요청 수신 및 상한 검사** | - `POST /api/answer`로 `AnswerRequest` (`question`, `consultProductId`, `lastProductId`) 수신<br>- 당일 누적 요청 횟수 확인: 하루 500회 초과 시 즉시 `status: 'error'`, `meta.error.code: 'daily_limit_exceeded'` 반환<br>- 고유 `requestId` 생성 (UUID v4 또는 nanoid)<br>- `request_received` 사건 기록 (상담 상품 ID, 직전 상품 ID. 질문은 남기지 않음) | `공통규칙_v1.5` U6<br>`백엔드_결정안` B2, B6, B8<br>`06_PRD` 4장 |
| **2. 대상 상품 정하기** | - **대상 상품은 항상 상담 상품(`consultProductId`)** (2026-12-08 결정: 선택한 상품만 답한다)<br>- 예전 순서(질문 속 상품명 > 직전 질문 상품 > 상담 상품)는 쓰지 않는다<br>- `target_resolved` 사건 기록 (`resolvedProductId`, 판정 근거 `consult`) | `답변지침 GL-1.3` 1장<br>`공통규칙_v1.5` U2-1 |
| **3. 범위·상태 사전 확인** | 아래 순서로 보고, 처음 해당하는 것으로 **모델 호출 없이** 응답한다 (`prechecked` 사건, `meta.precheck`에 규칙 이름).<br>1. 가입 심사·인수 질문 → `out_of_scope` · `underwriting`<br>2. 상품 범위 (GL-1.3 2-1 규칙 0): 등록 상품 이름 둘 이상, 또는 다른 등록 상품 이름 + "비교·차이" → `comparison` / 상담 상품이 아닌 등록 상품 이름, "다른 회사·타사·다른 보험사·다른 상품" 같은 이름 없는 다른 상품, "그 상품·해당 상품·그 보험·그 회사" + 직전 상품(`lastProductId`)이 상담 상품과 다름 → `other_product`<br>3. 상담 상품을 등록 목록에서 찾을 수 없음 → `out_of_scope` · `other_product`<br>4. 자료에 없는 종류의 정보 (GL-1.3 2-1 규칙 1: 판매 순위, 가입자 통계, 수수료, 보험료 금액, 해약환급금 금액) → `no_data`, `appliedProduct`: 상담 상품<br>5. 담보를 가리키는 말만 있음 (GL-1.3 2-1 규칙 2: "그 특약", "그 진단비", "그거" 등) → `need_info`, 후보 담보 2~3개 안내<br>- 미등록 회사·상품 이름(예: 등록되지 않은 회사의 암보험)은 코드가 찾지 못하므로 5단계 모델이 `other_product`로 판단한다 | `답변지침 GL-1.3` 2-1<br>`공통규칙_v1.5` U2-1, U2-3<br>10장 결정 6 |
| **4. 약관 검색** | - **임베딩 검색만 사용** (결정 사항 4)<br>- **정한 상품의 조항만 검색** (`WHERE product_id = :targetProductId`)<br>- 특별약관 조항(`doc = '특별약관'`)도 해당 상품 소속이므로 함께 검색 대상에 포함<br>- 질문 앞말 포맷: `"task: question answering \| query: {질문}"`을 적용하여 `gemini-embedding-2` 모델로 1536차원 벡터 변환 (`embedding_done` / `embedding_failed`)<br>- PGlite pgvector 코사인 유사도 검색: 서로 다른 조항 상위 5개는 늘 넣고, 6~10위는 거리 0.34 이하일 때만 넣는다<br>- 상품요약서 보조 색인(`summary_pieces`): 새 조항이 5위보다 0.02 이상 가까우면 1개를 더한다<br>- 쟁점 조항: 알릴 의무, 부활, 용어의 뜻, 가입 전 암 진단, 소액암 특약만 해지를 묻는 질문이면 정해 둔 조항을 더한다 (`issue-clauses.ts`)<br>- 임베딩이 20초를 넘기면 끊고 `error` (`embedding_timeout`)<br>- 검색 결과가 0건인 경우: LLM 호출 없이 즉시 `status: 'no_data'`, `appliedProduct: targetProduct` 반환 (`retrieval_done`) | `백엔드_결정안` B4<br>`답변지침` 2장<br>`02_성능지표` 1층 R3, R4<br>`기술스택_v7` 4장<br>10장 결정 2, 3, 4 |
| **5. 모델 호출** | - 모델: `openai` 제공사 `gpt-6-luna`, 추론 단계 `low` (2026-12-13 none에서 변경. `temperature: 0`은 추론 단계가 none일 때만 보냄. 결정 사항 1. 추론 단계는 `LLM_REASONING_EFFORT`로 바꿀 수 있음)<br>- 시스템 프롬프트: `GL-1.3` 본문 + 판단용 필드 덧붙임 (`meta.guideline`에 판 기록)<br>- 컨텍스트 구성: `[대상 상품]`(ID, 회사, 상품명, 판, 기준일) + `[조항]`(4단계에서 정한 조항, 조항마다 전문 최대 3,000자, 문장마다 S번호, clauseId, doc, clauseNo, title, page, text) + `[질문]` + 코드 블록(해당할 때만, 이 순서): `[날짜 계산 결과]`(GL-1.3 2-2), 갱신 나이(`renewal`), `[분류 판정 결과]`(2-6, 질문에 병명이 있을 때), `[담보별 보장개시·감액 표]`(2-7), 표 안내(`table`), `[문구 주의]`(`wording`, 주소변경 통지 조항이 검색됐을 때), `[답변 주의]`(`note`, 암의 범위·분류코드·가입 전 암 진단·특약 해지 질문일 때). 붙인 블록은 `meta.codeBlocks`에 기록<br>- 구조화 출력 강제. 필드 순서: target → checks → verdict → relatedSentenceIds → status → scopeReason → appliedProduct → info → conditions → evidence → unverified. 판단용 필드(target·checks·verdict)는 떼어 `judgement` 사건으로만 기록하고 화면 응답에서 뺀다<br>- 요청을 받은 때부터 전체 30초 (2026-12-14 변경: 검색 시간 포함. 2026-12-13 변경: 첫 호출이 10초를 넘기면 끊고 남은 시간 안에서 1회만 다시 부름. 시간 초과가 아닌 오류는 다시 부르지 않음. 30초를 넘기면 `error`)<br>- 답 재검사: 감액을 부정한 답, 보장개시 전 지급한다는 답, 통지 주소를 알린 쪽이 뒤집힌 답은 1회 다시 묻고, 또 어긋나면 `unverified` 안내로 바꿈 (`meta.answerGuard`)<br>- 성공 시 `llm_done` (입력·캐시 입력·출력·추론 토큰 수, 추론 단계 기록), 실패 시 `llm_failed` 기록 | `답변지침 GL-1.3` 2-2·2-3·2-6·2-7·2-8, 3장<br>`백엔드_결정안` B1, B3 1~5, B5<br>`06_PRD` 4장<br>10장 결정 1, 3 |
| **6. 인용 확인** | - **코드가 검증** (B3-6 권장안 A)<br>- 모델이 출력한 `evidence` 배열의 각 `quote`가 해당 `clauseId`의 원문 `text`에 들어 있는지 서버 코드가 확인. 등록 조항에 PDF 줄바꿈으로 생긴 띄어쓰기가 있어 **quote와 원문 모두 띄어쓰기·줄바꿈을 지운 뒤** 대조한다<br>- 원문에 없는 `quote`를 가진 근거 아이템은 `evidence` 목록에서 삭제<br>- 삭제 후 남은 근거가 0건이면 `status`를 `unverified`로 변경<br>- 남은 근거는 `clauseId`로 등록 조항을 찾아 productId·doc·clauseNo·title·page를 채움<br>- 빠진 인용 채움: 보험나이 계산 규칙, 유사암·소액암 정의(분류를 묻는 질문), 답에 그대로 옮겨 쓴 약관 문장. 모델에 넘긴 조항의 원문만 쓰고 답 문장은 바꾸지 않음(`meta.supplementedQuotes`)<br>- 모델이 고른 문장 번호(relatedSentenceIds)를 등록 원문으로 바꿔 `relatedText`에 담는다<br>- `quote_checked` 사건 기록 (삭제된 근거 수, `unverified` 전환 여부) | `백엔드_결정안` B3-6<br>`답변지침 GL-1.3` 2-4·2-5<br>`공통규칙_v1.5` U6 v1.3<br>`02_성능지표` 2층 A5 |
| **7. 응답 및 로깅** | - 클라이언트에 U6 규격 JSON + `meta` 객체 반환 (`meta.latencyMs`는 모델 호출 시간, `meta.totalLatencyMs`는 전체 처리 시간)<br>- 서버 콘솔에 `response_sent` 사건을 단일행 JSON으로 출력<br>- 질문 문장, 답변 내용, 약관 원문, API 키는 절대 로그에 남기지 않음 | `공통규칙_v1.5` U6<br>`백엔드_결정안` B6, B8<br>`02_성능지표` 4층 |

---

## 2. 코드가 정하는 상태와 모델이 정하는 상태 표

> 출처: `챗봇_답변지침_GL-1.3.md` 1·2장

모델에 맡기면 빌드마다 결과가 달라지는 판단은 코드가 먼저 처리한다. 위에서부터 처음 해당하는 것으로 정한다.

| 판단 | 하는 곳 | 결과 |
|---|---|---|
| 대상 상품 정하기 (항상 상담 상품) | **코드** | `appliedProduct` 후보 = 상담 상품 |
| 가입 심사·인수 질문 | **코드** | `out_of_scope` · `underwriting` |
| 등록 상품 둘 이상, 또는 다른 등록 상품 + "비교·차이" | **코드 (GL-1.3 2-1 규칙 0)** | `out_of_scope` · `comparison` |
| 상담 상품이 아닌 등록 상품 이름, 이름 없는 다른 상품("다른 회사·타사" 등), "그 상품"류 + 직전 상품이 상담 상품과 다름 | **코드 (GL-1.3 2-1 규칙 0)** | `out_of_scope` · `other_product` |
| 자료에 없는 종류의 정보(판매 순위, 가입자 통계, 수수료, 보험료 금액, 해약환급금 금액) | **코드 (GL-1.3 2-1 규칙 1)** | `no_data` |
| 담보를 가리키는 말만 있음("그 특약", "그 진단비", "그거" 등) | **코드 (GL-1.3 2-1 규칙 2)** | `need_info` |
| 대상 상품 조항만 검색 | **코드 (B4)** | 모델에 넘길 조항 (타 상품 혼입 원천 차단) |
| 검색 결과가 하나도 없음 | **코드** | `no_data` |
| 날짜·기간 계산, 병명의 담보별 분류, 담보별 보장개시·감액 | **코드 (GL-1.3 2-2·2-6·2-7)** | 프롬프트 블록 (상태는 정하지 않고 모델에 사실로 넘김) |
| 인용이 조항 원문에 없음 | **코드 (B3-6)** | 그 근거 삭제, 남은 근거가 없으면 `unverified` |
| JSON 형식이 깨짐, 30초 시간 초과, 하루 500회 상한 초과 | **코드 (B2, B3-5, B5)** | `error` |
| 위를 통과한 질문의 상태와 최종 답변 생성 | **모델** | 지침 `GL-1.3`에 따라 `success`, `partial`, `need_info`, `no_data`, `unverified`, `out_of_scope` 결정 |

> **[중요] 모델이 꼭 잡아야 하는 것:** 등록되지 않은 회사·상품 이름.  
> 코드는 `products.json`에 있는 이름과 "다른 회사·타사" 같은 정해진 말만 찾는다. 등록되지 않은 회사 이름만 대고 묻는 질문은 코드를 통과하므로, 모델이 `out_of_scope` (`other_product`)로 응답해야 한다.

---

## 3. 응답 형식 (Response Specification)

화면 공통 규칙 `U6` 스키마에 백엔드 공통 규칙 `B6`의 `meta` 객체를 확장 결합한 형식이다.  
`meta.latencyMs`는 B6 규칙에 따라 **모델 호출 시간**으로 고정하고, 전체 백엔드 경과 시간은 `meta.totalLatencyMs`로 기록한다.

### TypeScript 인터페이스 정의
```typescript
export interface AnswerResponseWithMeta {
  status: 'success' | 'partial' | 'no_data' | 'need_info' | 'unverified' | 'out_of_scope' | 'error';
  scopeReason: 'other_product' | 'recommendation' | 'comparison' | 'underwriting' | 'non_insurance' | null;
  appliedProduct: {
    id: string;
    name: string;
    baseDate: string;
  } | null;
  info: string | null;
  conditions: string | null;
  evidence: Array<{
    clauseId: string;
    productId: string;
    doc: string;
    clauseNo: string;
    title: string;
    page: number;
    quote: string;
  }>;
  unverified: string | null;
  relatedText?: Array<{        // 함께 확인할 약관 문장(등록 원문 그대로)
    clauseId: string; doc: string; clauseNo: string; title: string; page: number;
    sentences: string[];
  }>;
  mustCheck?: Array<{          // 답과 함께 꼭 봐야 하는 조건 문장(코드가 정해 둔 약관 문장). 화면의 '함께 확인'
    clauseId: string; doc: string; clauseNo: string; title: string; page: number;
    sentence: string;
  }>;
  moreClauses?: string[];      // 답변할 때 검토했지만 evidence·relatedText에 없는 조항 ID. 화면의 '관련 조항 더 보기'(success·partial·unverified만, 그 밖은 [])
  meta: {
    requestId: string;
    provider: 'openai' | string;
    model: 'gpt-6-luna' | string;
    latencyMs: number;          // 모델 호출 시간 (B6 정의)
    totalLatencyMs: number;     // API 전체 처리 시간
    inputTokens: number;
    cachedInputTokens?: number; // 입력 중 캐시로 처리된 토큰
    outputTokens: number;
    reasoningTokens?: number;   // 출력 중 추론 토큰 (추론 none이면 0)
    reasoningEffort?: string | null; // 추론 단계 (기본 low)
    retrievedClauses: string[]; // 검색 순위 순서, 중복 제거된 clauseId 목록. 보조 색인·쟁점 조항은 뒤에 붙음
    retrievalScores?: number[]; // 위 목록의 유사도 (쟁점 조항은 0)
    relatedSentenceIds?: number[]; // 모델이 고른 문장 번호
    relatedInvalidIds?: number[];  // 그중 없는 번호
    guideline?: string;         // 답변 지침 판
    codeBlocks?: string[];      // 프롬프트에 붙인 코드 블록: date / renewal / class / terms / table / wording / note
    attempts?: number;          // 모델 호출 횟수 (시간 초과 재호출·재질문 포함)
    supplementedQuotes?: number; // 코드가 채운 인용 수
    answerGuard?: { conflict: string; action: string }; // 답 재검사에 걸린 이유와 처리(reasked / held)
    precheck?: string;          // 3단계 사전 확인으로 응답했을 때 걸린 규칙 이름
    stageLatencyMs: {
      target_resolution?: number;
      embedding?: number;
      retrieval?: number;
      llm?: number;
      quote_check?: number;
    };
    error?: {
      stage: 'request_validation' | 'rate_limit' | 'embedding' | 'llm';
      httpStatus?: number;
      code: string; // invalid_json, invalid_request, daily_limit_exceeded, missing_api_key, embedding_failed,
                    // embedding_timeout, timeout_30s_exceeded, llm_failed, client_canceled
    };
  };
}
```

### 정상 응답 예시 (`success`)
```json
{
  "status": "success",
  "scopeReason": null,
  "appliedProduct": {
    "id": "P01",
    "name": "교보통합암보험 (무배당)",
    "baseDate": "2026-06-29"
  },
  "info": "암보장개시일 이후에 암 진단확정 시 암진단보험금이 지급됩니다. 계약일로부터 그 날을 포함하여 90일이 지난 날의 다음 날부터 보장이 개시됩니다.",
  "conditions": "계약일로부터 90일 이내 진단 확정 시 보험금 미지급\n유방암/전립선암은 별도 진단보험금 기준 적용\n보험계약 만료 시 보장 종료",
  "evidence": [
    {
      "clauseId": "P01-C03",
      "productId": "P01",
      "doc": "보통약관",
      "clauseNo": "제3조",
      "title": "보험금의 지급사유",
      "page": 14,
      "quote": "회사는 피보험자가 이 계약의 보험기간 중 암보장개시일 이후에 \"암\"으로 진단확정 되었을 때에는 최초 1회에 한하여 아래의 금액을 암진단보험금으로 지급합니다."
    }
  ],
  "unverified": null,
  "meta": {
    "requestId": "req_20261207_01a2b3",
    "provider": "openai",
    "model": "gpt-6-luna",
    "latencyMs": 1280,
    "totalLatencyMs": 1410,
    "inputTokens": 1850,
    "outputTokens": 210,
    "retrievedClauses": ["P01-C03", "P01-C04", "P01-C01"],
    "stageLatencyMs": {
      "target_resolution": 2,
      "embedding": 110,
      "retrieval": 15,
      "llm": 1280,
      "quote_check": 3
    }
  }
}
```

### 오류 응답 예시 (`error`)
```json
{
  "status": "error",
  "scopeReason": null,
  "appliedProduct": null,
  "info": null,
  "conditions": null,
  "evidence": [],
  "unverified": null,
  "meta": {
    "requestId": "req_20261207_99x8y7",
    "provider": "openai",
    "model": "gpt-6-luna",
    "latencyMs": 30005,
    "totalLatencyMs": 30140,
    "inputTokens": 0,
    "outputTokens": 0,
    "retrievedClauses": [],
    "stageLatencyMs": {
      "target_resolution": 1,
      "embedding": 115,
      "retrieval": 19,
      "llm": 30005
    },
    "error": {
      "stage": "llm",
      "httpStatus": 504,
      "code": "timeout_30s_exceeded"
    }
  }
}
```

---

## 4. 약관 등록 흐름 (`npm run ingest`)

### 4.1 조각 나누기 (Chunking) 규칙
등록 스크립트는 아래 규칙으로 미리 나눈 `src/data/chunks.json`을 그대로 쓴다.
1. **조항 경계 보존 (U5 v1.4, 기술스택 v7)**:
   - RAG 조각은 조항(제N조, 별표) 경계를 절대 넘지 않는다.
   - 글자 수 단위의 기계적 슬라이딩 윈도우 분할은 금지된다.
2. **긴 조항 재분할 기준**:
   - **조항 길이가 1,500자를 초과하는 경우에만** 문단/줄바꿈 기준으로 재분할한다 (첫 설정값, 평가 후 조정 가능).
   - 분할된 모든 하위 조각은 원본 조항의 동일한 `clauseId`(`상품ID-C세자리`, 예: `P01-C013`)를 유지한다.

### 4.2 임베딩 앞말(Prefix) 규칙 및 정합성 검사
1. **앞말(Prefix) 포맷**:
   - `task_type` 파라미터 대신 텍스트 앞말을 사용한다.
   - **조항 등록 시**: `"title: {section} · {조항 번호} {조항 제목} | text: {embedText}"`
   - **질문 검색 시**: `"task: question answering | query: {질문}"`
2. **배치 벡터 개수 정합성 검사**:
   - Gemini 임베딩 API에 여러 텍스트를 한 번에 전달할 때 벡터가 하나로 합쳐지는 오류를 방지하기 위해, **`요청 조각 수 == 응답 벡터 수` 검사**를 필수로 수행한다. 불일치 시 즉시 예외를 발생시키고 중단한다.
3. **임베딩 메타데이터 영구 저장**:
   - DB에 임베딩 모델 이름(`gemini-embedding-2`)과 출력 차원(`1536`)을 함께 저장하여 정합성을 유지한다.

### 4.3 DB 테이블 구조 (PGlite pgvector DDL)
```sql
CREATE EXTENSION IF NOT EXISTS vector;

-- 임베딩 메타데이터 보관 테이블
CREATE TABLE IF NOT EXISTS embedding_meta (
    key VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL
);

-- 조항 청크 및 1536차원 벡터 저장 테이블
DROP TABLE IF EXISTS clauses_chunks;

CREATE TABLE clauses_chunks (
    id SERIAL PRIMARY KEY,
    chunk_id VARCHAR(64) NOT NULL,
    clause_id VARCHAR(32) NOT NULL,
    product_id VARCHAR(32) NOT NULL,
    doc VARCHAR(64) NOT NULL,
    section VARCHAR(128) NOT NULL,
    clause_no VARCHAR(64) NOT NULL,
    title TEXT NOT NULL,
    page INTEGER NOT NULL,
    page_end INTEGER,
    chunk_index INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL,
    embedding vector(1536) -- gemini-embedding-2 출력 차원 1536
);

-- 검색 인덱스 생성
CREATE INDEX idx_clauses_product_id ON clauses_chunks(product_id);
CREATE INDEX idx_clauses_clause_id ON clauses_chunks(clause_id);
CREATE INDEX idx_clauses_chunk_id ON clauses_chunks(chunk_id);

-- 상품요약서 보조 색인: 긴 표를 150자 안팎으로 나눈 조각
CREATE TABLE summary_pieces (
    id SERIAL PRIMARY KEY,
    clause_id VARCHAR(32) NOT NULL,
    product_id VARCHAR(32) NOT NULL,
    piece_index INTEGER NOT NULL,
    text TEXT NOT NULL,
    embedding vector(1536)
);
CREATE INDEX idx_summary_product_id ON summary_pieces(product_id);
```

### 4.4 등록 완료 시 확인할 숫자
등록이 끝나면 상품별·문서별 조항 수와 조각 수가 콘솔에 나온다. 현재 데이터의 값은 아래와 같다.

| 항목 | 값 |
|---|---|
| 조항 | 248개 (P01 99, P02 74, P03 75) |
| 조각 | 382개 |
| 상품요약서 보조 색인 | 242개 |
| 벡터 차원 | 1536 |

`npm run check`로 저장된 조각이 약관 파일과 같은지 다시 확인할 수 있다.

---

## 5. 서버 로그 규칙 (B8)

### 5.1 기록 원칙
- **콘솔 단일행 출력**: 서버 콘솔(터미널)에 한 줄에 하나의 JSON 객체(`JSON.stringify`)로 표준 출력한다.
- **영구 저장 금지**: DB나 파일에 질문/답변을 자동 저장하지 않는다 (개인정보 보호 및 프로토타입 제약 준수).
- **시험 회차 로그 보관**: 시험 회차(`?test=1`) 종료 시 운영자가 콘솔 출력을 텍스트 파일로 저장하여 U7 시험 기록과 결합 보관할 수 있다.

### 5.2 공통 필수 필드
모든 로그 라인은 다음 공통 속성을 가진다.
`{ "time": "2026-12-07T14:30:00.123Z", "requestId": "req_...", "event": "...", "stage": "...", "provider": "openai", "model": "gpt-6-luna", "latencyMs": 0, "ok": true }`

### 5.3 사건(`event`)별 추가 필드 정의
| `event` | 발생 시점 | `stage` | 추가 필드 |
|---|---|---|---|
| `server_started` | 서버 구동 시 | `system` | `embeddingModel`, `port`, `apiKeyStatus` (`set` / `missing`) |
| `request_received` | API 요청 수신 | `system` | `consultProductId`, `lastProductId` |
| `daily_limit_exceeded` | 하루 상한 초과 | `system` | `currentCount`, `limit`, `statusCode` |
| `target_resolved` | 대상 상품 결정 | `target_resolution` | `resolvedProductId`, `rule` |
| `prechecked` | 코드가 먼저 응답을 정함 | `precheck` | `status`, `rule` |
| `embedding_done` | 질문 임베딩 성공 | `embedding` | `embeddingModel`, `dim` |
| `embedding_failed` | 질문 임베딩 또는 검색 실패 | `embedding` | `errorCode`, `statusCode` |
| `summary_aux` | 보조 색인 조항 추가 또는 실패 | `retrieval` | `added` 또는 `error` |
| `retrieval_done` | 약관 검색 완료 | `retrieval` | `targetProductId`, `count`, `topScore`, `retrievedClauseIds` |
| `issue_clauses` | 쟁점 조항 추가 | `retrieval` | `added` |
| `llm_done` | 답변 생성 성공 | `llm` | `attempts`, `inputTokens`, `cachedInputTokens`, `outputTokens`, `reasoningTokens`, `reasoningEffort` |
| `llm_failed` | 답변 생성 실패 | `llm` | `errorCode`, `statusCode` |
| `answer_guard` | 답 재검사에 걸림 | `llm` | `conflict`, `action` |
| `judgement` | 판단용 필드 기록 | `llm` | `verdict`, `checkCount`, `mismatch` |
| `quote_checked` | 인용 확인 완료 | `quote_check` | `checkedCount`, `removedCount`, `removedQuotes`(조항 번호·이유·글자 수), `notPassedCount`, `unverifiedChanged`, `supplementedQuotes` |
| `absence_guard` | 없다는 단정을 `no_data`로 바꿈 | `quote_check` | `fromStatus` |
| `request_canceled` | 사용자가 중단해 처리를 멈춤 | `embedding` / `llm` | `errorCode` |
| `response_sent` | 최종 응답 반환 | `response` | `status`, `totalLatencyMs` |

### 5.4 절대 남기지 않을 항목 (금지 사항)
1. 질문 전문 및 고객 입력 텍스트
2. 생성된 답변 문장 및 LLM 응답 본문
3. 약관 조항 원문 (`text`)
4. API 키 (앞/뒤 일부 마스킹 포함 일체 출력 금지)
5. 고객 개인정보(PII)로 오인될 수 있는 일체의 값

---

## 6. 화면 연결 방법 (Frontend Integration)

### 6.1 프론트엔드 연동 대상 코드 (`src/components/SalesAssistantApp.tsx`)
- 기존 mock 함수 호출인 `resolveSampleAnswer`를 제거하고, `POST /api/answer`를 호출하는 `fetch` 비동기 파이프라인으로 교체한다.
- `ANSWER_MODE` 환경 변수(`sample` | `rag`)에 따라 백엔드 RAG 엔진 호출 또는 로컬 샘플 반환 모드를 지원한다.

### 6.2 [중단] 요청 취소 핸들링 (`handleCancelLoading`)
- 질문 제출 시 `AbortController`를 생성하고 `pendingAbortControllerRef`에 보관한다.
- 사용자가 화면의 [중단] 버튼 클릭 시:
  ```typescript
  if (pendingAbortControllerRef.current) {
    pendingAbortControllerRef.current.abort();
    pendingAbortControllerRef.current = null;
  }
  setIsLoading(false);
  recordLog('request_canceled', {});
  ```
- 연결이 끊기면 서버는 진행 중인 임베딩·모델 호출을 끊고, 다시 부르지 않으며, `request_canceled`를 기록한다 (B5).

### 6.3 오류 처리 및 재시도
- 서버 응답이 HTTP 5xx, 네트워크 단절, 일일 상한 초과, 또는 `status: 'error'`인 경우 화면은 06 4장 표준 오류 상태 카드("요청을 처리하지 못했습니다. 다시 시도하거나 중단해 주세요.")를 표시한다.
- 서버는 모델 호출이 시간을 넘겼을 때와 답 재검사에 걸렸을 때만 1회씩 자동으로 다시 부른다(전체 30초 안). 그 밖의 오류는 오직 사용자의 `[다시 시도]` 버튼 클릭으로만 재요청을 수행한다.

### 6.4 U7 시험 기록 연동
- 응답 수신 후 `recordLog('answer_rendered', ...)` 실행 시 응답의 `meta.requestId`를 이벤트 데이터에 포함한다.
```typescript
recordLog('answer_rendered', {
  status: response.status,
  requestId: response.meta?.requestId, // 서버 로그와 1:1 매핑용
  response,
  evidence: response.evidence,
});
```

---

## 7. 설정값 목록 (Configuration)

### 7.1 환경 변수 (`.env`)
| 변수명 | 필수 여부 | 설명 | 기본/설정값 |
|---|---|---|---|
| `OPENAI_API_KEY` | **필수** | LLM 답변 생성용 OpenAI API 키 | `sk-proj-...` |
| `GEMINI_API_KEY` | **필수** | 약관 및 질문 임베딩용 Gemini API 키 | `AIzaSy...` |
| `LLM_PROVIDER` | 선택 | 활성 LLM 제공사. 없으면 `openai` | `openai` |
| `LLM_MODEL` | 선택 | 활성 LLM 모델명 (B1). 없으면 `gpt-6-luna` | `gpt-6-luna` |
| `LLM_REASONING_EFFORT` | 선택 | 추론 단계(none·low·medium·high·xhigh·max). 없으면 `low` | `low` |
| `ANSWER_MODE` | 선택 | `sample`이면 고정 샘플 응답만 낸다. 없으면 실제 답변 | 없음 |

### 7.2 코드 상수 (Constants)
| 상수명 | 확정값 | 근거 및 설명 |
|---|---|---|
| `EMBEDDING_MODEL_NAME` | `'gemini-embedding-2'` | 임베딩 모델 고정 원칙 (10장 결정 2) |
| `EMBEDDING_DIMENSION` | `1536` | 출력 벡터 차원 (10장 결정 2) |
| `CORE_DISTINCT_CLAUSES` | `5` | 늘 넘기는 상위 조항 수 (10장 결정 3) |
| `TARGET_DISTINCT_CLAUSES` | `10` | 검색으로 넘길 수 있는 최대 조항 수 |
| `EXTRA_MAX_DISTANCE` | `0.34` | 6~10위 조항을 넣는 거리 기준 |
| `AUX_MARGIN` | `0.02` | 보조 색인 조항을 더하는 기준(5위와의 거리 차) |
| `MAX_CHUNK_LENGTH` | `1500` (글자 수) | 긴 조항 재분할 기준 글자 수 (10장 결정 3) |
| `TOTAL_TIMEOUT_MS` | `30000` (30초) | 요청을 받은 때부터 임베딩·LLM을 포함한 최대 시간 (B5) |
| `EMBEDDING_TIMEOUT_MS` | `20000` (20초) | 질문 임베딩 최대 시간 |
| `FIRST_ATTEMPT_TIMEOUT_MS` | `10000` (10초) | 답변 모델 첫 호출을 끊는 시간 |
| `DAILY_REQUEST_LIMIT` | `500` (회) | B2 서버 일일 요청 상한 횟수 (10장 결정 5, 초과 시 error 반환) |
| temperature | `0` | 재현성 및 일관성을 위한 temperature 고정값 (10장 결정 1). 추론 단계가 `none`일 때만 보냄 |

---

## 8. 파일 및 폴더 구성

```
SalesRecipe--main/my-sales-assistant/
├── docs/
│   ├── spec_backend.md                 # 본 백엔드 개발 명세서 (본 파일)
│   └── ... (기존 팀 기획 문서)
├── scripts/
│   └── ingest.ts                       # npm run ingest 실행 스크립트
├── src/
│   ├── app/
│   │   └── api/
│   │       └── answer/
│   │           └── route.ts            # POST /api/answer & OPTIONS Route Handler
│   ├── lib/
│   │   ├── rag/
│   │   │   ├── target-resolver.ts      # B4 코드가 정하는 대상 상품 판정 로직
│   │   │   ├── pg-client.ts            # PGlite + pgvector 인스턴스 및 embedding_meta 관리
│   │   │   ├── retriever.ts            # 질문 임베딩, 대상 상품 조항 검색(상위 5개 + 조건부 추가)
│   │   │   ├── prompt.ts               # GL-1.3+R4 시스템 프롬프트 및 컨텍스트 빌더
│   │   │   ├── llm.ts                  # OpenAI gpt-6-luna 호출 (추론 low, 구조화 JSON)
│   │   │   ├── quote-verifier.ts       # B3-6 조항 원문 인용(quote) 일치 검증기
│   │   │   ├── rate-limiter.ts         # 일일 500회 요청 상한 카운터
│   │   │   ├── logger.ts               # B8 단일행 JSON 규격 콘솔 로거
│   │   │   └── ...                     # 나머지 파일은 `백엔드_공유_README.md` 5장
│   │   └── db.ts                       # 기존 JSON 데이터 로더 유지
│   ├── types/
│   │   └── sales.ts                    # AnswerResponseWithMeta 및 로깅 타입 확장
│   └── components/
│       └── SalesAssistantApp.tsx       # /api/answer 호출 및 AbortController 연동
└── tools/
    └── eval/                           # 정답 세트 기반 평가 도구 (기존)
```

---

## 9. 문서 미정 질문 목록 (이력)

초기 검토 시 확인되었던 질문 목록이며, 10장에서 전원 확정되었다.

1. LLM 모델명 및 temperature 0 설정 가능 여부
2. Gemini 임베딩 모델 명칭
3. 넘기는 조항 수 $k$ 및 긴 조항 재분할 기준 길이
4. 검색 방식 (임베딩 전용 vs 하이브리드)
5. B2 하루 요청 상한 및 월 사용 한도
6. 미등록 상품 감지 방식 (모델 vs 코드)

---

## 10. 결정 (Decisions)

2026-12-07 팀 결정에 따라 확정된 백엔드 세부 구현 파라미터이다.

| # | 항목 | 확정 결정 사항 | 상세 구현 규칙 |
|---|---|---|---|
| **1** | **LLM 모델 및 설정** | `LLM_PROVIDER=openai`<br>`LLM_MODEL=gpt-6-luna`(2026-12-08 변경)<br>추론 단계 `low`(2026-12-13 변경)<br>`temperature=0`은 추론 `none`일 때만 | - `OPENAI_API_KEY` 필수 환경 변수로 설정<br>- 추론 단계 `none`으로 바꾸면 `temperature=0` 적용 |
| **2** | **임베딩 모델 및 차원** | `gemini-embedding-2`<br>출력 `1536`차원 (`vector(1536)`) | - `task_type` 파라미터 대신 접두어(prefix) 적용:<br>  * 질문: `"task: question answering \| query: {질문}"`<br>  * 조항: `"title: {section} · {조항 번호} {조항 제목} \| text: {embedText}"`<br>- 배치 요청 검증: `요청 조각 수 == 수신 벡터 수` 필수 검사 (합쳐짐 오류 방지)<br>- DB 내 `embedding_meta` 테이블을 생성하여 모델명과 차원 정보 영구 보관 |
| **3** | **검색 파라미터** | 상위 5개 + 6~10위는 거리 0.34 이하 (2026-12-12 변경)<br>긴 조항 기준: `1,500`자 | - 상품요약서 보조 색인 조항 1개와 쟁점 조항을 더할 수 있음<br>- 짝 조항: 보험계약대출 조항이 검색되면 해약환급금 조항을, KB 지정대리청구 조항이 검색되면 적용대상 조항을 함께 넘김(검색 1순위이거나 질문이 그 주제일 때). 앞 조항이 근거로 나오면 조건 문장을 `mustCheck`로 보냄<br>- 1,500자 초과 조항만 분할하고 원본 `clauseId` 유지 (첫 설정값, 평가 후 미세 조정) |
| **4** | **약관 검색 방식** | **임베딩 검색 단독 사용** | - 키워드 하이브리드 없이 순수 코사인 유사도 벡터 검색만 사용<br>- 대상 상품 조항(`WHERE product_id = :targetProductId`)으로 엄격히 한정 |
| **5** | **비용 및 안전 한도 (B2)** | 하루 요청 상한: `500`회 (`DAILY_REQUEST_LIMIT`)<br>OpenAI 월 한도: `10,000`원 | - 일일 요청 500회 초과 시 서버에서 즉시 `error` 응답 반환<br>- OpenAI 월 1만 원 한도는 키 소유자가 제공사 관리 콘솔에서 직접 설정<br>- Gemini 임베딩은 별도 한도 없음 (서버 코드 처리 불요) |
| **6** | **미등록 상품 감지** | **모델 판단 (선택지 A)** | - 1장 3단계의 "코드가 타사명 1차 확인" 문장 제외<br>- GL-1.0 지침에 따라 모델이 질문 내 타사/미등록 상품명을 감지하여 `out_of_scope` (`other_product`) 판정 |
| **7** | **응답 시간 필드 분리** | `meta.latencyMs`<br>`meta.totalLatencyMs` | - B6 정의에 따라 `meta.latencyMs`는 **LLM 모델 호출 시간**으로 고정<br>- 백엔드 파이프라인 전체 경과 시간은 `meta.totalLatencyMs`에 별도 보관 |
| **8** | **문서 위치 정리** | 사본 제거 | - 저장소 외부 `~/Desktop/sales_recipe_team/docs/` 사본 삭제 완료<br>- 저장소 내 `SalesRecipe--main/my-sales-assistant/docs/spec_backend.md`를 단일 진실 공급원(SSOT)으로 관리 |
