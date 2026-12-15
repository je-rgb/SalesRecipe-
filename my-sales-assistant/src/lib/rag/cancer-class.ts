// 상품별 암 분류 판정 (GL-1.2 5장 '담보별로 빼는 질병코드를 표로 만들어 백엔드가 판정')
// 담보별 암 분류 판정: 질문의 병명 → 분류번호·세부 구분 → 담보별 "해당/해당 안 함/조건에 따라 다름"
// 근거는 모두 clauses.json 조항(clauseId)으로 단다. 병명을 못 찾으면 null(모델에 맡김).
// 판정 범위는 "이 병이 그 담보가 정한 질병에 드는가"까지다. 보장개시일·감액·지급 한도는 다루지 않는다.

export type Tri = '해당' | '해당 안 함' | '조건에 따라 다름';

/** 병명에서 뽑은 분류 정보 */
export interface Disease {
  label: string;            // 질문에 나온 이름(표시용)
  code: string;             // 대표 분류번호(C16, D09 등)
  kind: 'malignant' | 'insitu' | 'borderline' | 'benignBrain';
  thyroid?: 'major' | 'special' | 'unknown';   // C73일 때: 중대한 갑상선암(수질·역형성) / 특정갑상선암 / 모름
  colonMucosal?: boolean | 'unknown';           // C18~C20일 때 대장점막내암 여부
  earlyBreast?: boolean | 'unknown';            // C50일 때 초기유방암 여부
}

interface Entry { keys: string[]; d: Omit<Disease, 'label'> }

// 병명 사전. 키는 공백을 지운 형태로 비교한다. 긴 키가 먼저 맞도록 정렬해서 쓴다.
const DICT: Entry[] = [
  { keys: ['갑상선수질암', '수질암'], d: { code: 'C73', kind: 'malignant', thyroid: 'major' } },
  { keys: ['갑상선역형성암', '역형성갑상선암', '역형성암', '갑상선미분화암', '미분화갑상선암'], d: { code: 'C73', kind: 'malignant', thyroid: 'major' } },
  { keys: ['갑상선유두암', '유두갑상선암', '갑상선여포암', '여포갑상선암'], d: { code: 'C73', kind: 'malignant', thyroid: 'special' } },
  { keys: ['갑상선암'], d: { code: 'C73', kind: 'malignant', thyroid: 'unknown' } },
  { keys: ['기타피부암', '기저세포암', '피부암'], d: { code: 'C44', kind: 'malignant' } },
  { keys: ['악성흑색종', '흑색종'], d: { code: 'C43', kind: 'malignant' } },
  { keys: ['대장점막내암'], d: { code: 'C18', kind: 'malignant', colonMucosal: true } },
  { keys: ['대장암', '결장암', '직장암', '맹장암'], d: { code: 'C18', kind: 'malignant', colonMucosal: 'unknown' } },
  { keys: ['초기유방암'], d: { code: 'C50', kind: 'malignant', earlyBreast: true } },
  { keys: ['유방암'], d: { code: 'C50', kind: 'malignant', earlyBreast: 'unknown' } },
  { keys: ['전립선암'], d: { code: 'C61', kind: 'malignant' } },
  { keys: ['방광암'], d: { code: 'C67', kind: 'malignant' } },
  { keys: ['자궁경부암'], d: { code: 'C53', kind: 'malignant' } },
  { keys: ['자궁체부암', '자궁내막암'], d: { code: 'C54', kind: 'malignant' } },
  { keys: ['난소암'], d: { code: 'C56', kind: 'malignant' } },
  { keys: ['고환암'], d: { code: 'C62', kind: 'malignant' } },
  { keys: ['신장암', '콩팥암'], d: { code: 'C64', kind: 'malignant' } },
  { keys: ['식도암'], d: { code: 'C15', kind: 'malignant' } },
  { keys: ['위암'], d: { code: 'C16', kind: 'malignant' } },
  { keys: ['간암'], d: { code: 'C22', kind: 'malignant' } },
  { keys: ['담낭암'], d: { code: 'C23', kind: 'malignant' } },
  { keys: ['담도암'], d: { code: 'C24', kind: 'malignant' } },
  { keys: ['췌장암'], d: { code: 'C25', kind: 'malignant' } },
  { keys: ['후두암'], d: { code: 'C32', kind: 'malignant' } },
  { keys: ['폐암'], d: { code: 'C34', kind: 'malignant' } },
  { keys: ['골육종', '뼈암'], d: { code: 'C41', kind: 'malignant' } },
  { keys: ['뇌암'], d: { code: 'C71', kind: 'malignant' } },
  { keys: ['림프종'], d: { code: 'C85', kind: 'malignant' } },
  { keys: ['다발성골수종'], d: { code: 'C90', kind: 'malignant' } },
  { keys: ['백혈병'], d: { code: 'C95', kind: 'malignant' } },
  { keys: ['골수형성이상증후군'], d: { code: 'D46', kind: 'malignant' } },
  { keys: ['자궁경부상피내암'], d: { code: 'D06', kind: 'insitu' } },
  { keys: ['제자리암', '상피내암'], d: { code: 'D09', kind: 'insitu' } },
  { keys: ['경계성종양'], d: { code: 'D48', kind: 'borderline' } },
  { keys: ['양성뇌종양'], d: { code: 'D33', kind: 'benignBrain' } },
];

const KEYS = DICT.flatMap((e) => e.keys.map((k) => ({ k, e }))).sort((a, b) => b.k.length - a.k.length);
// 두 글자 키(위암·간암·폐암 등)는 원문에서 바로 앞 글자가 붙은 한글이면 다른 낱말의 일부로 보고 건너뛴다.
const HANGUL = /[가-힣]/;

/** 질문에서 병명을 찾는다(나온 순서, 겹치는 것은 긴 이름 우선). */
export function findDiseases(question: string): Disease[] {
  // 공백을 지운 문자열과 원문 위치 대응표(두 글자 키의 앞 글자는 원문에서 본다)
  const pos: number[] = [];
  let s = '';
  for (let i = 0; i < question.length; i++) if (!/\s/.test(question[i])) { s += question[i]; pos.push(i); }
  const taken: boolean[] = new Array(s.length).fill(false);
  const hits: { at: number; dz: Disease }[] = [];
  for (const { k, e } of KEYS) {
    let from = 0;
    for (;;) {
      const at = s.indexOf(k, from);
      if (at < 0) break;
      from = at + 1;
      if (taken.slice(at, at + k.length).some(Boolean)) continue;
      if (k.length <= 2 && at > 0 && pos[at] - 1 === pos[at - 1] && HANGUL.test(s[at - 1])) continue;
      for (let i = at; i < at + k.length; i++) taken[i] = true;
      // "대장점막내암인지 (일반 암인지)", "초기유방암 여부"처럼 그 병인지 묻는 말이면 세부 구분을 정하지 않는다.
      const asking = /^(?:인지|일지|인가|이냐|여부|에해당|해당하|해당돼|해당되|이에요\?|예요\?|이야\?|인거|인건|일까|맞(?:나|아요\?|죠|는지|을까)|으?로(?:봐|보|볼|쳐|치|판정|분류))/.test(s.slice(at + k.length, at + k.length + 10));
      hits.push({ at, dz: asking ? unsure({ label: k, ...e.d }) : { label: k, ...e.d } });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const out: Disease[] = [];
  for (const h of hits) if (!out.some((o) => o.code === h.dz.code && o.label === h.dz.label)) out.push(h.dz);
  return out.map((d) => refineBreast(d, s));
}

// 세부 구분(대장점막내암·초기유방암·갑상선암 종류)을 '모름'으로 돌린다.
function unsure(d: Disease): Disease {
  if (d.colonMucosal === true) return { ...d, colonMucosal: 'unknown' };
  if (d.earlyBreast === true) return { ...d, earlyBreast: 'unknown' };
  if (d.thyroid === 'major' || d.thyroid === 'special') return { ...d, thyroid: 'unknown' };
  return d;
}

// 유방암: 침윤암 크기·림프절 전이 표현이 있으면 초기유방암 여부를 정한다(P01-C006 기준).
function refineBreast(d: Disease, s: string): Disease {
  if (d.code !== 'C50' || d.earlyBreast !== 'unknown') return d;
  const m = s.match(/(\d+(?:\.\d+)?)(cm|센티|mm|밀리)/i);
  if (!m) return d;
  const cm = /mm|밀리/i.test(m[2]) ? Number(m[1]) / 10 : Number(m[1]);
  if (cm > 2) return { ...d, earlyBreast: false };
  if (/(림프절|타장기|다른장기)?전이(가|는)?(없|안)/.test(s)) return { ...d, earlyBreast: true };
  if (/전이/.test(s)) return { ...d, earlyBreast: false };
  return d; // 2cm 이하인데 전이 여부를 모름
}

/** 분류표(별표)의 악성신생물 범위: C00~C97, D45, D46, D47.1·3·4·5 */
export const isMalignant = (d: Disease) => d.kind === 'malignant';

interface Judge { result: Tri; why: string; clauses: string[] }
interface Coverage { name: string; judge: (d: Disease) => Judge }

const yes = (why: string, clauses: string[]): Judge => ({ result: '해당', why, clauses });
const no = (why: string, clauses: string[]): Judge => ({ result: '해당 안 함', why, clauses });
const dep = (why: string, clauses: string[]): Judge => ({ result: '조건에 따라 다름', why, clauses });

// ── P01 ─────────────────────────────────────────────
// 주계약 "암" = 별표2 분류표에서 C44, 대장점막내암, 특정갑상선암, 초기유방암(여성), C61, 전암상태를 뺀 것
function p01Main(d: Disease): Judge {
  const c = ['P01-C003'];
  if (!isMalignant(d)) return no(`${kindName(d)}은 '암' 분류표(악성신생물)에 들지 않음`, ['P01-C003', 'P01-C048']);
  if (d.code === 'C44') return no('기타피부암(C44)은 주계약 \'암\'에서 뺌', c);
  if (d.code === 'C61') return no('전립선암(C61)은 주계약 \'암\'에서 뺌', c);
  if (d.code === 'C73') {
    if (d.thyroid === 'major') return yes('수질암·역형성암은 중대한 갑상선암이라 특정갑상선암에서 빠지므로 주계약 \'암\'에 듦', ['P01-C003', 'P01-C005']);
    if (d.thyroid === 'special') return no('특정갑상선암(C73 중 중대한 갑상선암 제외)은 주계약 \'암\'에서 뺌', ['P01-C003', 'P01-C005']);
    return dep('갑상선암 중 수질암·역형성암(중대한 갑상선암)이면 \'암\'에 들고, 그 밖의 갑상선암(특정갑상선암)이면 빠짐', ['P01-C003', 'P01-C005']);
  }
  if (d.code === 'C18') {
    if (d.colonMucosal === true) return no('대장점막내암은 주계약 \'암\'에서 뺌', ['P01-C003', 'P01-C004']);
    return dep('대장암 중 점막하층까지 침범하지 않은 대장점막내암이면 빠지고, 그 밖의 대장암이면 \'암\'에 듦', ['P01-C003', 'P01-C004']);
  }
  if (d.code === 'C50') {
    if (d.earlyBreast === false) return yes('초기유방암(침윤암 2cm 이하이면서 림프절·타장기 전이 없음)이 아니므로 \'암\'에 듦', ['P01-C003', 'P01-C006']);
    if (d.earlyBreast === true) return dep('초기유방암은 여성이면 \'암\'에서 빠지고, 남성이면 \'암\'에 듦', ['P01-C003', 'P01-C006']);
    return dep('여성의 초기유방암(침윤암 2cm 이하이면서 림프절·타장기 전이 없음)이면 빠지고, 그 밖의 유방암이면 \'암\'에 듦', ['P01-C003', 'P01-C006']);
  }
  return yes(`${d.label}(${d.code})은 분류표 안에 있고 빼는 목록에 없음`, ['P01-C003', 'P01-C048']);
}

// 소액암진단특약 지급 대상: 기타피부암, 대장점막내암, 특정갑상선암, 초기유방암(여성), 전립선암, 경계성종양, 제자리암, 양성뇌종양
function p01Small(d: Disease): Judge {
  const c = ['P01-C062'];
  if (d.kind === 'insitu') return yes('제자리암은 지급 대상', ['P01-C060', ...c]);
  if (d.kind === 'borderline') return yes('경계성종양은 지급 대상', ['P01-C059', ...c]);
  if (d.kind === 'benignBrain') return yes('양성뇌종양은 지급 대상', ['P01-C061', ...c]);
  if (d.code === 'C44') return yes('기타피부암은 지급 대상', ['P01-C055', ...c]);
  if (d.code === 'C61') return yes('전립선암은 지급 대상', ['P01-C055', ...c]);
  if (d.code === 'C73') {
    if (d.thyroid === 'major') return no('수질암·역형성암은 중대한 갑상선암이라 특정갑상선암이 아님', ['P01-C057', ...c]);
    if (d.thyroid === 'special') return yes('특정갑상선암은 지급 대상', ['P01-C057', ...c]);
    return dep('특정갑상선암이면 지급 대상이고, 수질암·역형성암(중대한 갑상선암)이면 아님', ['P01-C057', ...c]);
  }
  if (d.code === 'C18') {
    if (d.colonMucosal === true) return yes('대장점막내암은 지급 대상', ['P01-C056', ...c]);
    return dep('대장점막내암이면 지급 대상이고, 그 밖의 대장암이면 아님', ['P01-C056', ...c]);
  }
  if (d.code === 'C50') {
    if (d.earlyBreast === false) return no('초기유방암이 아니므로 지급 대상 아님', ['P01-C058', ...c]);
    return dep('여성의 초기유방암이면 지급 대상이고, 그 밖의 유방암이면 아님', ['P01-C058', ...c]);
  }
  return no('지급 대상 목록(기타피부암·대장점막내암·특정갑상선암·초기유방암·전립선암·경계성종양·제자리암·양성뇌종양)에 없음', c);
}

// ── P02 ─────────────────────────────────────────────
const P02_SMALL = new Set(['C50', 'C53', 'C54', 'C61', 'C67']);
// 암진단Ⅱ(일반암) = 별표2 '암'에서 소액암(C50·C53·C54·C61·C67)과 유사암(C44·C73·제자리암·경계성종양)을 뺀 것
function p02General(d: Disease): Judge {
  const c = ['P02-C051', 'P02-C052'];
  if (!isMalignant(d)) return no(`${kindName(d)}은 유사암이라 일반암에서 뺌`, c);
  if (P02_SMALL.has(d.code)) return no(`${d.label}(${d.code})은 소액암이라 일반암에서 뺌`, c);
  if (d.code === 'C44' || d.code === 'C73') return no(`${d.code === 'C44' ? '기타피부암' : '갑상선암'}은 유사암이라 일반암에서 뺌`, c);
  return yes(`${d.label}(${d.code})은 분류표 안에 있고 소액암·유사암이 아님`, ['P02-C052', 'P02-C104']);
}
// 유사암진단Ⅱ = 기타피부암(C44), 갑상선암(C73), 제자리암, 경계성종양
function p02Similar(d: Disease): Judge {
  const c = ['P02-C059', 'P02-C060'];
  if (d.kind === 'insitu' || d.kind === 'borderline' || d.code === 'C44' || d.code === 'C73') return yes(`${kindName(d)}은 유사암`, c);
  return no('유사암(기타피부암·갑상선암·제자리암·경계성종양)이 아님', c);
}

// ── P03 ─────────────────────────────────────────────
// 암진단비(유사암제외) = 별표3 '암'에서 기타피부암(C44)과 갑상선암(C73)을 뺀 것
function p03Cancer(d: Disease): Judge {
  const c = ['P03-C055', 'P03-C057'];
  if (!isMalignant(d)) return no(`${kindName(d)}은 '암' 분류표(악성신생물)에 들지 않음`, ['P03-C057', 'P03-C099']);
  if (d.code === 'C44' || d.code === 'C73') return no(`${d.code === 'C44' ? '기타피부암' : '갑상선암'}은 '암(유사암제외)'에서 뺌`, c);
  return yes(`${d.label}(${d.code})은 분류표 안에 있고 기타피부암·갑상선암이 아님`, ['P03-C057', 'P03-C099']);
}
function p03Similar(d: Disease): Judge {
  const c = ['P03-C062', 'P03-C064'];
  if (d.kind === 'insitu' || d.kind === 'borderline' || d.code === 'C44' || d.code === 'C73') return yes(`${kindName(d)}은 유사암`, c);
  return no('유사암(기타피부암·갑상선암·제자리암·경계성종양)이 아님', c);
}

function kindName(d: Disease) {
  if (d.kind === 'insitu') return '제자리암';
  if (d.kind === 'borderline') return '경계성종양';
  if (d.kind === 'benignBrain') return '양성뇌종양';
  if (d.code === 'C44') return '기타피부암';
  if (d.code === 'C73') return '갑상선암';
  return d.label;
}

export const COVERAGES: Record<string, Coverage[]> = {
  P01: [
    { name: '주계약 암진단보험금', judge: p01Main },
    { name: '무배당 소액암진단특약(갱신형)Ⅳ 2형', judge: p01Small },
  ],
  P02: [
    { name: '암진단Ⅱ(일반암)보장 특별약관', judge: p02General },
    { name: '유사암진단Ⅱ보장 특별약관', judge: p02Similar },
  ],
  P03: [
    { name: '암진단비(유사암제외)(감액없음)', judge: p03Cancer },
    { name: '유사암진단비(감액없음)', judge: p03Similar },
  ],
};

function codeText(d: Disease) {
  const extra =
    d.thyroid === 'major' ? ', 중대한 갑상선암' :
    d.thyroid === 'special' ? ', 특정갑상선암' :
    d.colonMucosal === true ? ', 대장점막내암' :
    d.earlyBreast === true ? ', 초기유방암' :
    d.earlyBreast === false ? ', 초기유방암 아님' : '';
  const code = d.kind === 'insitu' ? 'D00~D09' : d.kind === 'borderline' ? '행동양식 불명 또는 미상의 신생물' : d.kind === 'benignBrain' ? '양성뇌종양' : d.code === 'C18' ? 'C18~C20' : d.code;
  return `${code}${extra}`;
}

/** 담보별 판정 결과(구조) */
export function classify(question: string, productId: string) {
  const covs = COVERAGES[productId];
  if (!covs) return null;
  const ds = findDiseases(question).slice(0, 2);
  if (!ds.length) return null;
  return ds.map((d) => ({ disease: d, results: covs.map((c) => ({ coverage: c.name, ...c.judge(d) })) }));
}

/** 프롬프트에 붙일 블록. 병명을 못 찾거나 상품이 표에 없으면 null */
export function buildClassFacts(question: string, productId: string): string | null {
  const r = classify(question, productId);
  if (!r) return null;
  const lines = ['[분류 판정 결과]'];
  for (const { disease, results } of r) {
    lines.push(`질병: ${disease.label} (${codeText(disease)})`);
    for (const x of results) lines.push(`- ${x.coverage}: ${x.result}. ${x.why} (${x.clauses.join(', ')})`);
  }
  if (/전이/.test(question)) lines.push('전이암(C77~C80)은 원발부위(처음 생긴 부위) 기준으로 분류합니다.');
  lines.push('이 판정은 병이 담보의 질병 정의에 드는지만 본 것입니다. 보장개시일·감액·지급 횟수는 조항으로 따로 판단합니다.');
  return lines.join('\n');
}
