import { findDiseases } from './cancer-class';

/**
 * 담보별 보장개시·감액 표
 * 같은 '암 진단비'라도 상품·담보마다 보장개시일과 1년 미만 감액(50%) 여부가 다르다.
 * 각 줄은 등록 약관·상품요약서 조항에서 옮겼고, quote는 그 조항 원문 그대로다(시험에서 원문과 대조).
 * 모델은 이 quote를 근거(evidence)로 그대로 인용할 수 있다.
 */

export interface CoverageTerm {
  coverage: string;
  kind: '보장개시' | '감액' | '감액 예외';
  summary: string;
  clauseId: string;
  quote: string;
}

export const COVERAGE_TERMS: Record<string, CoverageTerm[]> = {
  P01: [
    {
      coverage: '주계약 암진단보험금',
      kind: '보장개시',
      summary: '계약일부터 그 날을 포함해 90일이 되는 날의 다음 날',
      clauseId: 'P01-C047',
      quote: '암보장개시일은 보험계약일부터 그 날을 포함하여 90일이 되는 날의 다음 날로 합니다.',
    },
    {
      coverage: '주계약 암진단보험금',
      kind: '감액',
      summary: '계약일부터 1년 미만이면 50% 지급',
      clauseId: 'P01-C007',
      quote: '다만, 최초 1회의 진단확정에 한하며, 보험계약일부터 1년 미만인 경우에는 50% 감액 지급합니다.',
    },
    {
      coverage: '무배당 소액암진단특약(갱신형)Ⅳ 2형',
      kind: '감액',
      summary: '최초계약의 계약일부터 1년 미만이면 50% 지급',
      clauseId: 'P01-C063',
      quote:
        '피보험자가 보장개시일 이후 최초계약의 계약일부터 1년 미만에 제10조(보험금의 지급사유)에서 정한 진단보험금 지급사유가 발생한 경우 회사는 해당 진단보험금의 50%를 지급합니다.',
    },
    {
      coverage: '무배당 소액암진단특약(갱신형)Ⅳ 2형',
      kind: '감액 예외',
      summary: '갱신계약에는 1년 미만 감액을 적용하지 않음(상품요약서)',
      clauseId: 'P01-C209',
      quote: '보험금 감액 지급과 관련된 사항은 갱신계약의 경우 적용하지 않습니다.',
    },
  ],
  P02: [
    {
      coverage: '암진단Ⅱ(일반암)보장 특별약관',
      kind: '보장개시',
      summary: '계약일부터 그 날을 포함해 90일이 지난 날의 다음 날',
      clauseId: 'P02-C053',
      quote:
        '이 특약에서 ‘암’(‘유사암’,‘소액암’제외)’에 대한 보장개시일은 계약일부터 그 날을 포함하여 90일이 지난 날의 다음날로 합니다.',
    },
    {
      coverage: '암진단Ⅱ(일반암)보장 특별약관',
      kind: '감액',
      summary: '지급 조항에 1년 미만 감액 문구가 없음(보험가입금액 지급)',
      clauseId: 'P02-C051',
      quote:
        '‘암’(‘소액암’, ‘유사암’ 제외)으로 진단확정 된 경우에는 최초 1회에 한하여 아래의 금액을 보험수익자에게 보험금으로 지급합니다.',
    },
    {
      coverage: '암진단Ⅱ(소액암)보장 특별약관',
      kind: '보장개시',
      summary: '최초계약·부활계약에 90일 면책(상품요약서)',
      clauseId: 'P02-C126',
      quote:
        '암진단Ⅱ(소액암),전이암표적항암약물허가치 료(갱신형), 전이암표적항암약물허가치료, 전이암호르몬항암약물허가치료(갱신형), 전이암호르몬항암약물허가치료, 전이암항암방사선(양성자)치료(갱신형), 전이암항암방사선(양성자)치료, 전이암항암방사선(세기조절)치료(갱신형), 전이암항암방사선(세기조절)치료, 항암방사선(중입자)치료(갱신형) 90일 면책',
    },
    {
      coverage: '암진단Ⅱ(소액암)보장 특별약관',
      kind: '감액',
      summary: '최초계약일부터 1년 미만이면 50% 지급(상품요약서)',
      clauseId: 'P02-C112',
      quote: '보장개시일 이후 ‘소액암’ 으로 진단확정된 경우 전이암 진단 (최초 1회한) 특약 가입금액 (최초 1회한) (단, 최초계약일부터 1년미만 상기금액의 50%)',
    },
    {
      coverage: '유사암진단Ⅱ보장 특별약관',
      kind: '감액',
      summary: '최초계약일부터 1년 미만이면 50% 지급(기타피부암·갑상선암·제자리암·경계성종양 모두)',
      clauseId: 'P02-C112',
      quote:
        '기타피부암, 갑상선암, 제자리암 및 경계성종양으로 진단 확정된 경우 특약가입금액 (각각 최초 1회한) (단, 최초계약일부터 1년미만 상기금액의 50%)',
    },
  ],
  P03: [
    {
      coverage: '암진단비(유사암제외)(감액없음)',
      kind: '보장개시',
      summary: '계약일부터 그 날을 포함해 90일이 지난 날의 다음 날',
      clauseId: 'P03-C055',
      quote: '암보장개시일은 계약일로부터 그날을 포함하여 90일이 지난날의 다음날로 합니다.',
    },
    {
      coverage: '암진단비(유사암제외)(감액없음)',
      kind: '보장개시',
      summary: '계약일 현재 보험나이 15세 미만이면 계약일',
      clauseId: 'P03-C055',
      quote: '그럼에도 불구하고 계약일 현재 보험나이 15세미만 피보험자의 경우 암보장개시일은 계약일로 합니다.',
    },
    {
      coverage: '암진단비(유사암제외)(감액없음)',
      kind: '감액',
      summary: '감액 없음(보장 이름이 "감액없음", 보험가입금액 지급)',
      clauseId: 'P03-C055',
      quote: '최초 1회의 진단에 한하여 이 보장의 보험가입금액을 암진단비(유사암제외)로 보험수익자에게 지급합니다.',
    },
    {
      coverage: '유사암진단비(감액없음)',
      kind: '감액',
      summary: '감액 없음(보장 이름이 "감액없음", 보험가입금액 지급)',
      clauseId: 'P03-C062',
      quote: '각각 최초 1회의 진단에 한하여 이 보장의 보험가입금액을 유사암진단비로 보험수익자에게 지급합니다.',
    },
  ],
};

// 표를 붙일 질문: 감액·보장개시·기간을 묻거나, 병명이 나오거나(진단비 지급 질문), 날짜·기간 계산 블록이 붙는 경우
const TERMS_TOPIC = /감액|50\s*%|절반|반만|반액|1\s*년|일\s*년|보장\s*개시|면책|90\s*일|진단\s*(?:비|금|보험금)/;

export function needsCoverageTerms(question: string, hasDateBlock: boolean): boolean {
  return hasDateBlock || TERMS_TOPIC.test(question) || findDiseases(question).length > 0;
}

/** 프롬프트에 붙일 블록. 상품이 표에 없거나 붙일 질문이 아니면 null */
export function buildCoverageTerms(question: string, productId: string, hasDateBlock = false): string | null {
  const rows = COVERAGE_TERMS[productId];
  if (!rows || !needsCoverageTerms(question, hasDateBlock)) return null;
  return [
    '[담보별 보장개시·감액 표] 이 상품의 등록 약관·상품요약서 조항에서 옮긴 값이다. 원문은 조항 그대로이므로 근거로 인용할 수 있다. 보장개시일·감액은 일반 전제다. 질문에 그 사실이 없다는 이유로 결론을 "조건에 따라 다름"으로 하지 말고 conditions에 쓴다. 감액은 질문이 말한 시점이 1년 미만일 때 결론(감액 지급)이 된다.',
    ...rows.map((r) => `- ${r.coverage} | ${r.kind}: ${r.summary} (${r.clauseId}) 원문: "${r.quote}"`),
  ].join('\n');
}
