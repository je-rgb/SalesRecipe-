// 쟁점 조항 붙이기: 질문의 병명·담보 단어에 검색이 쏠려 쟁점 조항(알릴 의무 위반의 효과, 부활 후 보장개시)을 놓치는 일을 막는다.
// 쟁점이 보이면 상품별로 정해 둔 보통약관 조항을 검색 결과 뒤에 더한다. 이미 검색된 조항은 다시 넣지 않는다.
import chunksData from '@/data/chunks.json';
import clausesData from '@/data/clauses.json';
import type { Clause } from '@/types/sales';
import type { RetrievedClauseItem } from './retriever';
import { noteClauseIds } from './question-notes';

const firstText = (id: string) => ((clausesData as Clause[]).find((c) => c.clauseId === id)?.text ?? '').replace(/\s+/g, '');

// 계약 전 알릴 의무: '가입 전·청약·검진·병력' 같은 말과 '알리지 않음·숨김'이 함께 있거나, '알릴 의무·고지의무'를 직접 말할 때
// (주소 변경을 알리지 않는 경우처럼 계약 전 이야기가 아니면 걸리지 않는다)
const BEFORE = /가입\s*(?:전|하기\s*전|당시)|청약|계약\s*(?:전|당시|할\s*때)|검진|병력|진찰|진단\s*이력|치료\s*이력|소견|예전|과거|이전에/;
const HIDE = /알리지\s*않|안\s*알리|알리지\s*못|숨기|숨긴|숨겼|말\s*안\s*하|말하지\s*않|고지하지\s*않|고지\s*안|(?:체크|표시|기재)\s*(?:안|하지\s*않|를?\s*안\s*하)|안\s*적|적지\s*않|빠뜨|누락/;
const DUTY = /(?:계약\s*전\s*)?알릴\s*의무|고지\s*의무/;
// 계약 전 맥락(BEFORE)과 함께일 때만: '알려야 하는', '고지할 때', '중요한 사항'
const DUTY_SOFT = /알려야\s*(?:하는|할|되는|돼|하나)|고지\s*(?:사항|할|하는|해야)|중요한\s*사항/;
const REVIVAL = /부활|효력\s*회복/;
// '되살리다·다시 살리다·살아나다'는 해지·실효·연체 맥락이 있을 때만
const REVIVE_SOFT = /되살|다시\s*살|살아나|살리면|살려/;
const LAPSED = /해지|실효|연체|밀려|못\s*내|끊기|끊겼|효력\s*(?:없|잃|상실)/;

// 후보 23: 약관 '용어의 정의' 조항에 있는 말의 뜻을 물으면 그 조항을 붙인다.
// 상품마다 정의된 말이 다르므로 조항 글자에 있는 말만 본다.
const DEFINED_TERMS = /중요한\s*사항|보험수익자|보험증권|진단계약|피보험자|계약자|재해|상해|후유장해|장해|보험기간|영업일|계약해당일|연단위\s*복리|평균공시이율|보험계약대출이율|해약환급금/g;
const ASKS_MEANING = /(?:뜻|정의|의미)(?:이|가|은|는|을|를|예요|인가|해|$|[\s?.])|무슨\s*(?:말|뜻)|(?:어떤|무엇|무얼|뭘)\s*(?:걸|것을|거를|을|를)?\s*(?:말하|말해|뜻하|의미)|이란\s|이?란\?|(?:뭐예요|뭔가요|무엇인가요|뭐야|뭔지)/;
const DEFINITION_CLAUSE: Record<string, string> = { P01: 'P01-C002', P02: 'P02-C002', P03: 'P03-C002' };

/** 뜻을 묻는 말이 용어 바로 뒤(15자 안)나 '용어의 정의' 꼴일 때만 정의 조항 ID */
export function definitionClause(question: string, productId: string): string | null {
  const id = DEFINITION_CLAUSE[productId];
  const text = id ? firstText(id) : '';
  if (!text) return null;
  for (const m of question.matchAll(DEFINED_TERMS)) {
    if (!text.includes(m[0].replace(/\s+/g, ''))) continue;
    if (ASKS_MEANING.test(question.slice(m.index! + m[0].length, m.index! + m[0].length + 20))) return id;
  }
  return null;
}

export const ISSUE_CLAUSES: Record<string, { disclosure: string[]; revival: string[] }> = {
  P01: { disclosure: ['P01-C016', 'P01-C017'], revival: ['P01-C030', 'P01-C026'] },
  P02: { disclosure: ['P02-C018', 'P02-C020'], revival: ['P02-C034', 'P02-C030'] },
  P03: { disclosure: ['P03-C015', 'P03-C016'], revival: ['P03-C032', 'P03-C027'] },
};

// 짝 조항: 앞 조항만 보고 답하면 조건이 빠지는 경우, 그 조건이 적힌 조항을 함께 넘긴다.
// 보험계약대출은 '해약환급금 범위 내'라서 해약환급금 조항이, 지정대리청구는 적용대상 조항이 있어야 조건을 알 수 있다.
// 검색 1순위가 앞 조항이거나, 앞 조항이 검색됐고 질문이 그 주제를 말할 때만 붙인다(곁다리로 검색된 질문에는 붙이지 않음).
// sentence: 조건이 적힌 약관 문장. 글자는 원문 그대로이고 PDF 줄바꿈으로 생긴 띄어쓰기만 바로잡았다(시험에서 원문과 대조)
interface Companion { from: string[]; add: string; topic: RegExp; sentence: string }
const LOAN = /대출|빌리|빌릴|빌려|빌린/;
export const COMPANIONS: Companion[] = [
  { from: ['P01-C036'], add: 'P01-C035', topic: LOAN, sentence: '저해약환급금형의 경우 보험료 납입기간 중 계약이 해지되는 경우 해약환급금은 「일반형 계약의 해약환급금 X 해지지급률(50%)」에 해당하는 금액으로 합니다.' },
  { from: ['P02-C040'], add: 'P02-C039', topic: LOAN, sentence: '2종(해약환급금 미지급형Ⅰ)은 보험료 납입기간 중 계약이 해지될 경우 해약환급금을 지급하지 않으며, 보험료 납입이 완료된 이후 계약이 해지되는 경우 1종(표준형) 해약환급금의 50%에 해당하는 금액을 지급하는 상품입니다.' },
  { from: ['P03-C038'], add: 'P03-C037', topic: LOAN, sentence: '2종(표준형해약환급금의 50%지급형(납입기간이후))은 보험료 납입기간 중 이 계약이 해지될 경우 해약환급금을 지급하지 않습니다.' },
  { from: ['P03-C042', 'P03-C043', 'P03-C044', 'P03-C045'], add: 'P03-C041', topic: /대리\s*청구|대신\s*(?:\S+\s+){0,3}?(?:청구|신청|수령|받)/, sentence: '이 계약의 계약자, 피보험자 및 보험수익자가 모두 동일한 경우에 한하여 적용됩니다.' },
];

const matchCompanions = (question: string, retrieved: string[]) =>
  COMPANIONS.filter(({ from, topic }) => from.includes(retrieved[0]) || (topic.test(question) && from.some((id) => retrieved.includes(id))));

/** 검색된 조항(순위 순)에 딸린 짝 조항 ID */
export function companionClauses(question: string, retrieved: string[]): string[] {
  return matchCompanions(question, retrieved).map((c) => c.add);
}

/**
 * '관련 근거'에 '함께 확인'으로 항상 보여 줄 짝 조항. 모델이 답에 조건을 빠뜨려도 보이게 한다.
 * 앞 조항이 근거로 화면에 나올 때만. clauseIds는 모델에 넘긴 조항(순위 순), shown은 화면 근거에 나오는 조항
 */
export function companionsToShow(question: string, clauseIds: string[], shown: Iterable<string>): { clauseId: string; sentence: string }[] {
  const onScreen = new Set(shown);
  return matchCompanions(question, clauseIds)
    .filter((c) => clauseIds.includes(c.add) && c.from.some((id) => onScreen.has(id)))
    .map((c) => ({ clauseId: c.add, sentence: c.sentence }));
}

export function findIssues(question: string): ('disclosure' | 'revival')[] {
  const out: ('disclosure' | 'revival')[] = [];
  if ((BEFORE.test(question) && (HIDE.test(question) || DUTY_SOFT.test(question))) || DUTY.test(question)) out.push('disclosure');
  if (REVIVAL.test(question) || (REVIVE_SOFT.test(question) && LAPSED.test(question))) out.push('revival');
  return out;
}

type Chunk = Omit<RetrievedClauseItem, 'distance' | 'score'>;
const firstChunk = new Map<string, Chunk>();
for (const c of chunksData as unknown as Chunk[]) if (!firstChunk.has(c.clauseId)) firstChunk.set(c.clauseId, c);

/** 붙일 조항(검색에 없던 것만). 프롬프트에서는 조항 전문으로 펼쳐진다. */
export function issueClauses(question: string, productId: string, retrieved: string[]): RetrievedClauseItem[] {
  const map = ISSUE_CLAUSES[productId];
  if (!map) return [];
  const def = definitionClause(question, productId);
  const ids = [...findIssues(question).flatMap((k) => map[k]), ...(def ? [def] : []), ...noteClauseIds(question, productId), ...companionClauses(question, retrieved)].filter((id, i, a) => a.indexOf(id) === i && !retrieved.includes(id));
  return ids.flatMap((id) => {
    const c = firstChunk.get(id);
    return c ? [{ ...c, distance: 1, score: 0 }] : [];
  });
}
