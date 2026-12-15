// 후보 16: 특약·보장이 '없다/확인되지 않는다'는 결론을 막는다.
// 모델이 받은 조항은 검색된 일부라서, 거기에 없다는 것이 상품에 없다는 뜻은 아니다.
// '지급하지 않는다', '해당하지 않는다'처럼 조항에 근거한 부정 결론은 건드리지 않는다.
const ABSENCE = /(특약|보장|담보|진단비)(은|는|이|가)?\s*(따로\s*)?(확인되지\s*않|없습니다|없어요|찾을\s*수\s*없|존재하지\s*않)/;

export const ABSENCE_NO_DATA_INFO =
  '이 상품의 등록 자료(약관·상품요약서)에서 질문하신 특약·보장에 관한 내용을 찾지 못했습니다. 등록 자료에서 찾지 못했다고 해서 상품에 없다는 뜻은 아니니, 상품 안내자료로 확인해 주세요.';

/** info 첫 문장이 특약·보장의 존재를 부정하는 success·partial이면 true */
export function isAbsenceClaim(status: string, info: string | null | undefined): boolean {
  if (status !== 'success' && status !== 'partial') return false;
  const first = (info ?? '').split(/(?<=다)\.\s|\n/)[0];
  return ABSENCE.test(first);
}
