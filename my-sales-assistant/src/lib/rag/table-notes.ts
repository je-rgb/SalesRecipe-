// 글자로 옮기며 칸 순서가 섞인 표의 바른 구분(후보 24)
// 원본 PDF 표를 보고 적는다. 그 조항이 모델에 넘어갈 때만 붙인다.
export const TABLE_NOTES: Record<string, string> = {
  // 상품요약서 11~12쪽 '상품의 구성' 표
  'P01-C192':
    '의무부가특약은 무배당 소액암진단특약(갱신형)Ⅳ 2형과 무배당 소액암진단특약Ⅲ이다. 그 아래 New 무배당암진단특약(갱신형)Ⅱ부터는 모두 선택특약이다(무배당 통합암(전이포함)진단특약은 혈액암을 포함해 모두 선택특약).',
};

// 모델이 되풀이해 뒤집어 쓰는 문구(후보 25). 세 상품의 주소변경 통지 조항 제2항
const NOTICE = "제2항에서 통지를 보내는 곳은 '계약자 또는 보험수익자가 회사에 알린 최종의 주소 또는 연락처'다. 주소를 알린 쪽은 계약자·보험수익자이므로 '회사가 알린 주소'라고 쓰지 않는다.";
export const WORDING_NOTES: Record<string, string> = { 'P01-C013': NOTICE, 'P02-C015': NOTICE, 'P03-C012': NOTICE };

export function buildWordingNotes(clauseIds: string[]): string | null {
  const lines = clauseIds.filter((id) => WORDING_NOTES[id]).map((id) => `- ${id}: ${WORDING_NOTES[id]}`);
  return lines.length ? ['[문구 주의]', ...lines].join('\n') : null;
}

export function buildTableNotes(clauseIds: string[]): string | null {
  const lines = clauseIds.filter((id) => TABLE_NOTES[id]).map((id) => `- ${id}: ${TABLE_NOTES[id]}`);
  return lines.length
    ? ['[표 구분] 아래 조항은 표를 글자로 옮기며 칸 순서가 섞였다. 구분은 이 설명을 따르고, 근거는 조항 원문에서 특약 이름만 인용한다.', ...lines].join('\n')
    : null;
}
