// 빠진 인용 채우기(후보 20)
// 답이 약관 문장을 그대로 옮겨 말했는데 그 문장이 인용에 없으면 원문 문장을 인용에 더한다.
// 답의 문장·상태는 바꾸지 않는다. 더한 문장도 verifyQuotes로 원문과 대조한다.
import type { RawEvidenceInput } from './quote-verifier';

export interface SentenceRef { id: number; clauseId: string; text: string }

export const MIN_SHARED = 20; // 공백을 뺀 글자 수
export const MAX_ADDED = 2;
export const MAX_QUOTE_CHARS = 400;

const squeeze = (s: string) => s.replace(/\s+/g, '');

/** 두 글에 공통으로 이어지는 가장 긴 구간(공백 제외) */
export function longestShared(a: string, b: string): string {
  const x = squeeze(a), y = squeeze(b);
  let prev = new Array<number>(y.length + 1).fill(0);
  let len = 0, end = 0;
  for (let i = 0; i < x.length; i++) {
    const cur = new Array<number>(y.length + 1).fill(0);
    for (let j = 0; j < y.length; j++) {
      if (x[i] !== y[j]) continue;
      cur[j + 1] = prev[j] + 1;
      if (cur[j + 1] > len) { len = cur[j + 1]; end = i + 1; }
    }
    prev = cur;
  }
  return x.slice(end - len, end);
}

const AGE_RULE = /6개월미만의(?:끝)?수는버리고/;

/**
 * 코드가 계산한 보험나이를 답이 그대로 말하면 계산 규칙 문장을 인용에 더한다(원문 대조 전에 씀).
 * 계산값과 답이 다르거나 규칙 조항을 모델에 넘기지 않았으면 더하지 않는다.
 */
export function ageRuleQuote(
  info: string | null,
  evidence: RawEvidenceInput[],
  dateBlock: string | null,
  sentences: SentenceRef[]
): RawEvidenceInput | null {
  const age = dateBlock?.match(/보험나이\([^)]*\): (\d+)세/)?.[1];
  if (!age || !info || !new RegExp(`보험나이[^.]*?(?<!\\d)${age}세`).test(info)) return null;
  if (evidence.some((e) => e.quote && AGE_RULE.test(squeeze(e.quote)))) return null;
  const rule = sentences.find((s) => AGE_RULE.test(squeeze(s.text)) && /보험나이/.test(s.text));
  return rule ? { clauseId: rule.clauseId, quote: rule.text.trim() } : null;
}

const CLASS_NAMES = ['유사암', '소액암'] as const;
const DISEASES = ['갑상선암', '기타피부암', '제자리암', '경계성종양'] as const;

// 분류를 묻는 말(공백 제외). '유사암진단비가 나오는지'처럼 지급을 묻는 말은 해당하지 않는다
const ASKS_CLASS = '(?:으로(?:보|분류|치|쳐|봐|들어|인정)|에(?:들어|해당|속|포함)|인지|인가|이에요|예요|이야|이냐|이라고|맞)';

/** 문장이 '유사암(소액암)이라 함은 …'으로 시작하는 정의이고 그 병을 포함하는가 */
const definesClass = (text: string, name: string, disease: string) => {
  const t = squeeze(text);
  const m = t.match(new RegExp(`[‘'"“]${name}[’'"”]이라함은`));
  return !!m && new RegExp(`[‘'"“]${disease}[’'"”]`).test(t.slice(m.index! + m[0].length));
};

/**
 * 어떤 병이 유사암·소액암인지 묻는 질문에서, 답이 그렇다고 하는데 정의 문장이 인용에 없으면 더한다.
 * 이미 인용한 조항의 문장을 먼저 쓰고, 모델에 넘긴 문장 안에서만 찾는다.
 */
export function classRuleQuote(
  question: string,
  info: string | null,
  evidence: RawEvidenceInput[],
  sentences: SentenceRef[]
): RawEvidenceInput | null {
  if (!info || !evidence.length) return null;
  const q = squeeze(question), a = squeeze(info);
  const cited = new Set(evidence.map((e) => e.clauseId));
  for (const name of CLASS_NAMES) {
    if (!new RegExp(name + ASKS_CLASS).test(q) || !a.includes(name)) continue;
    for (const disease of DISEASES) {
      if (!q.includes(disease) || !a.includes(disease)) continue;
      if (evidence.some((e) => e.quote && definesClass(e.quote, name, disease))) continue;
      const rules = sentences.filter((s) => s.text.length <= MAX_QUOTE_CHARS && definesClass(s.text, name, disease));
      const rule = rules.find((s) => cited.has(s.clauseId)) ?? rules[0];
      if (rule) return { clauseId: rule.clauseId, quote: rule.text.trim() };
    }
  }
  return null;
}

/**
 * 모델이 '함께 확인할 문장'으로만 고른 문장 중, 답에 그대로 옮겨 쓴 것을 인용으로 올린다.
 * 이미 인용한 조항 안의 문장만 본다(다른 조항의 비슷한 문구를 잘못 붙이지 않도록).
 */
export function sharedSentenceQuotes(
  info: string | null,
  verified: RawEvidenceInput[],
  relatedSentenceIds: number[],
  sentences: SentenceRef[]
): RawEvidenceInput[] {
  if (!info || !verified.length) return [];
  const cited = new Set(verified.map((e) => e.clauseId));
  const quotes = verified.map((e) => squeeze(e.quote));
  const picked = new Set(relatedSentenceIds);
  const found: { shared: string; s: SentenceRef }[] = [];
  for (const s of sentences) {
    if (!picked.has(s.id) || !cited.has(s.clauseId) || s.text.length > MAX_QUOTE_CHARS) continue;
    const shared = longestShared(s.text, info);
    if (shared.length >= MIN_SHARED && !quotes.some((q) => q.includes(shared))) found.push({ shared, s });
  }
  found.sort((a, b) => b.shared.length - a.shared.length || a.s.id - b.s.id);
  const out: typeof found = [];
  for (const f of found) {
    if (out.length < MAX_ADDED && !out.some((o) => squeeze(o.s.text).includes(f.shared))) out.push(f);
  }
  return out.map(({ s }) => ({ clauseId: s.clauseId, quote: s.text.trim() }));
}
