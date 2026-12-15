// 날짜 계산 (GL-1.2 2-2)
// 질문 속 날짜를 코드로 계산해 프롬프트에 넣을 '날짜 계산 결과' 블록을 만든다.
// 외부 의존성 없음. 약관 기준(그 날 포함 N일·N년이 지난 날의 다음 날)은 아래 규칙으로 계산한다.
//   - 그 날을 포함해 90일째 = 기준일 + 89일, 그 다음 날(보장개시일) = 기준일 + 90일
//     (약관 예시: 2024-01-10 계약 → 2024-04-09 보장개시)
//   - "1년 미만" = 1년이 되는 계약해당일의 전일까지(기준일 + 1년 - 1일)
//   - 그 날을 포함해 2년이 지난 날의 다음 날 = 기준일 + 2년(같은 날짜)
//   - 소멸시효 3년: 약관 예시(2025-04-01 발생 → 2028-04-01까지 청구하지 않으면 완성) 방식으로 기준일 + 3년
//   - 그 날을 포함해 1년이 지난 날의 다음 날 = 기준일 + 1년(같은 날짜) (재진단암 보장개시 등)
//   - 해당 연도에 같은 날짜가 없으면(2월 29일) 그 달의 말일
// 기준일(GL-1.2): "계약·가입·청약" 옆 날짜를 먼저 쓰고, 없으면 가장 이른 날짜를 쓴다. 무엇을 기준으로 했는지 블록에 적는다.

export type Ymd = { y: number; m: number; d: number; hasYear: boolean };

const DEFAULT_YEAR = 2026; // 연도 없는 날짜("3월 1일")의 계산용 연도. 윤년이 아닌 해

const pad = (n: number) => String(n).padStart(2, '0');
const toUtc = (p: Ymd) => Date.UTC(p.y, p.m - 1, p.d);
const fromUtc = (t: number, hasYear: boolean): Ymd => {
  const dt = new Date(t);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), hasYear };
};
const isValid = (p: Ymd) => {
  const dt = new Date(toUtc(p));
  return dt.getUTCFullYear() === p.y && dt.getUTCMonth() + 1 === p.m && dt.getUTCDate() === p.d;
};

export const addDays = (p: Ymd, n: number): Ymd => fromUtc(toUtc(p) + n * 86_400_000, p.hasYear);

export const addYears = (p: Ymd, n: number): Ymd => {
  const y = p.y + n;
  const last = new Date(Date.UTC(y, p.m, 0)).getUTCDate();
  return { y, m: p.m, d: Math.min(p.d, last), hasYear: p.hasYear };
};

export const diffDays = (a: Ymd, b: Ymd) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);

// 블록의 날짜 표기는 출력 규칙과 같은 2026-10-01 형식. 연도 없는 날짜는 05-30
export const fmt = (p: Ymd) => (p.hasYear ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : `${pad(p.m)}-${pad(p.d)}`);
export const iso = (p: Ymd) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

// 질문에서 날짜를 나온 순서대로 뽑는다(위치 포함).
export function parseDatesAt(text: string): { at: number; end: number; p: Ymd }[] {
  const found: { at: number; end: number; p: Ymd }[] = [];
  const taken: [number, number][] = [];
  const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);
  const push = (at: number, len: number, p: Ymd) => {
    if (overlaps(at, at + len) || !isValid(p)) return;
    taken.push([at, at + len]);
    found.push({ at, end: at + len, p });
  };
  for (const r of text.matchAll(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g))
    push(r.index!, r[0].length, { y: +r[1], m: +r[2], d: +r[3], hasYear: true });
  for (const r of text.matchAll(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/g))
    push(r.index!, r[0].length, { y: +r[1], m: +r[2], d: +r[3], hasYear: true });
  // 두 자리 연도("91년 7월 15일", "91.07.15"): 기준 연도 끝 두 자리 이하면 20xx, 넘으면 19xx
  const yy = (n: number) => (n <= DEFAULT_YEAR % 100 ? 2000 + n : 1900 + n);
  for (const r of text.matchAll(/(?<!\d)(\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g))
    push(r.index!, r[0].length, { y: yy(+r[1]), m: +r[2], d: +r[3], hasYear: true });
  for (const r of text.matchAll(/(?<![\d.])(\d{2})[-.](\d{2})[-.](\d{2})(?![\d.])/g))
    push(r.index!, r[0].length, { y: yy(+r[1]), m: +r[2], d: +r[3], hasYear: true });
  for (const r of text.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g))
    push(r.index!, r[0].length, { y: DEFAULT_YEAR, m: +r[1], d: +r[2], hasYear: false });
  return found.sort((a, b) => a.at - b.at);
}

export const parseDates = (text: string): Ymd[] => parseDatesAt(text).map((f) => f.p);

const CONTRACT = /계약|가입|청약/g;

// 생년월일 표시: 날짜 바로 앞 10글자 안에 "생년월일·생일·출생·태어"가 있거나, 날짜 바로 뒤가 "생"이다.
const BIRTH_BEFORE = /(생년월일|생일|출생|태어)[^\d]{0,10}$/;
export function birthIndex(text: string, ds = parseDatesAt(text)): number {
  return ds.findIndex((d) => BIRTH_BEFORE.test(text.slice(Math.max(0, d.at - 12), d.at)) || /^\s*생(?!명|활|존|기)/.test(text.slice(d.end, d.end + 3)));
}

// 보험나이(약관 공통): 계약일 현재 실제 만 나이에서 6개월 미만 끝수는 버리고 6개월 이상은 1년으로 올린다.
// 약관 예시: 1988-10-02생, 2014-04-13 계약 → 25년 6월 11일 → 26세
export function insuranceAge(birth: Ymd, at: Ymd) {
  let y = at.y - birth.y, m = at.m - birth.m, d = at.d - birth.d;
  if (d < 0) { m -= 1; d += new Date(Date.UTC(at.y, at.m - 1, 0)).getUTCDate(); }
  if (m < 0) { y -= 1; m += 12; }
  return { years: y, months: m, days: d, age: y + (m >= 6 ? 1 : 0) };
}

/**
 * 기준일 고르기. "계약·가입·청약"이 나오면 그 말과 가장 가까운 날짜(글자 거리)가 기준일이다.
 * 그런 말이 없거나 날짜 옆이 아니면 가장 이른 날짜. index는 질문에 나온 순서(0부터).
 */
export function pickBase(text: string, ds = parseDatesAt(text)): { index: number; why: 'contract' | 'earliest' } | null {
  if (!ds.length) return null;
  const birth = ds.length > 1 ? birthIndex(text, ds) : -1; // 생년월일은 기준일이 되지 않는다(날짜가 그것뿐이면 예외)
  let best: { index: number; dist: number } | null = null;
  for (const k of text.matchAll(CONTRACT)) {
    const ks = k.index!, ke = ks + k[0].length;
    ds.forEach((d, i) => {
      if (i === birth) return;
      const dist = ke <= d.at ? d.at - ke : ks >= d.end ? ks - d.end : 0;
      if (dist <= 12 && (!best || dist < best.dist)) best = { index: i, dist };
    });
  }
  if (best) return { index: (best as { index: number }).index, why: 'contract' };
  let e = birth === 0 ? 1 : 0;
  ds.forEach((d, i) => { if (i !== birth && toUtc(d.p) < toUtc(ds[e].p)) e = i; });
  return { index: e, why: 'earliest' };
}

// 날짜 하나에 대한 기준별 계산값
export function factsFor(p: Ymd) {
  return {
    day90: addDays(p, 89),
    start90: addDays(p, 90),
    lastUnder1y: addDays(addYears(p, 1), -1),
    start1y: addYears(p, 1),
    start2y: addYears(p, 2),
    plus3y: addYears(p, 3),
  };
}

// 두 날짜(앞 = 계약일·최초 진단일 등, 뒤 = 진단일 등)의 관계
export function relation(a: Ymd, b: Ymd) {
  const f = factsFor(a);
  return {
    dayCount: diffDays(a, b) + 1, // 앞 날짜를 1일째로 셈
    before90: diffDays(b, f.start90) > 0,
    under1y: diffDays(b, f.lastUnder1y) >= 0,
    before2y: diffDays(b, f.start2y) > 0,
  };
}

// "60일째", "50일 만에", "한 달 만에", "3개월" 같은 경과 기간(날짜가 없을 때만 씀)
// "2년째"(2년차 = 1년이 지남), "1년 반", "3년 만에" 같은 연 단위도 개월 수로 바꿔 판정한다.
export function parseElapsed(text: string): { days?: number; months?: number; nth?: boolean; raw: string }[] {
  const out: { days?: number; months?: number; nth?: boolean; raw: string }[] = [];
  for (const r of text.matchAll(/(\d{1,2})\s*년\s*반/g)) out.push({ months: +r[1] * 12 + 6, raw: r[0] });
  for (const r of text.matchAll(/(\d{1,2})\s*년\s*(째|차)/g)) out.push({ months: (+r[1] - 1) * 12, nth: true, raw: r[0] });
  for (const r of text.matchAll(/(\d{1,2})\s*년\s*(만에|만(?!\s*기)|후|뒤|이\s*지나|지나)/g)) out.push({ months: +r[1] * 12, raw: r[0] });
  for (const r of text.matchAll(/(\d+)\s*일\s*(째|만에|만(?!\s*기)|후|뒤)/g)) out.push({ days: +r[1], raw: r[0] });
  for (const r of text.matchAll(/(\d+)\s*(개월|달)\s*(째|만에|만|후|뒤)?/g)) out.push({ months: +r[1], raw: r[0] });
  for (const r of text.matchAll(/한\s*달\s*(째|만에|만|후|뒤)?/g)) out.push({ months: 1, raw: r[0] });
  return out;
}

const yesNo = (b: boolean) => (b ? '예' : '아니오');

// 경과 기간 판정 문장
function elapsedLine(e: { days?: number; months?: number; nth?: boolean; raw: string }): string {
  if (e.days !== undefined)
    return `- "${e.raw.trim()}": 90일 기준 보장개시일 전인가: ${yesNo(e.days <= 90)} / 1년 미만인가: ${yesNo(e.days <= 365)} (계약일을 1일째로 셈. 평년 기준 365일째가 1년 미만의 마지막 날이며, 윤일이 끼면 하루 달라짐)`;
  // N년째는 (N-1)년이 지난 개월 수로 바꿔 두었으므로 개월 판정과 같다
  const m = e.months!;
  return `- "${e.raw.trim()}": 1년 미만인가: ${yesNo(m < 12)} / 1년이 지났는가: ${yesNo(m >= 12)} / 2년 기준 다음 날 전인가: ${yesNo(m < 24)}`;
}

// 프롬프트에 붙일 블록. 계산할 것이 없으면 null
export function buildDateFacts(question: string): string | null {
  const ds = parseDatesAt(question);
  const dates = ds.map((d) => d.p);
  const lines: string[] = [];
  const base = pickBase(question, ds);
  if (base) {
    const b = dates[base.index];
    const f = factsFor(b);
    const bn = base.index + 1;
    lines.push(
      `- 기준일: 날짜${bn} ${fmt(b)} (${base.why === 'contract' ? '계약·가입 옆의 날짜' : '계약·가입 옆 날짜가 없어 가장 이른 날짜'})`,
      `  - 그 날을 포함해 90일째: ${fmt(f.day90)} / 그 다음 날(90일 기준 보장개시일): ${fmt(f.start90)}`,
      `  - "1년 미만"의 마지막 날(1년이 되는 해당일의 전일): ${fmt(f.lastUnder1y)}`,
      `  - 90일 기준 보장개시일과 "1년 미만" 감액이 둘 다 있는 담보의 감액 지급 기간: ${fmt(f.start90)}부터 ${fmt(f.lastUnder1y)}까지 (${fmt(f.start90)} 전에는 지급하지 않음. 90일 보장개시일이 없는 담보에는 쓰지 않는다)`,
      `  - 그 날을 포함해 1년이 지난 날의 다음 날: ${fmt(f.start1y)}`,
      `  - 그 날을 포함해 2년이 지난 날의 다음 날: ${fmt(f.start2y)}`,
      `  - 3년 뒤 같은 날(소멸시효 약관 예시 방식): ${fmt(f.plus3y)}`,
    );
    const bi = birthIndex(question, ds);
    dates.forEach((p, i) => {
      if (i === base.index) return;
      if (i === bi && p.hasYear && b.hasYear && diffDays(p, b) >= 0) {
        const a = insuranceAge(p, b);
        lines.push(
          `- 날짜${i + 1}: ${fmt(p)} (생년월일)`,
          `  - 기준일 현재 실제 만 나이: ${a.years}년 ${a.months}개월 ${a.days}일`,
          `  - 보험나이(6개월 미만 끝수는 버리고 6개월 이상은 1년으로): ${a.age}세`,
        );
        return;
      }
      lines.push(`- 날짜${i + 1}: ${fmt(p)}`);
      if (diffDays(b, p) < 0) {
        lines.push(`  - 기준일보다 앞선 날짜다`);
        return;
      }
      const r = relation(b, p);
      lines.push(
        `  - 기준일을 1일째로 세면 ${r.dayCount}일째`,
        `  - 90일 기준 보장개시일 전인가: ${yesNo(r.before90)}`,
        `  - 기준일부터 1년 미만인가: ${yesNo(r.under1y)}`,
        `  - 기준일부터 2년 기준 다음 날 전인가: ${yesNo(r.before2y)}`,
      );
    });
  } else {
    for (const e of parseElapsed(question)) lines.push(elapsedLine(e));
  }
  if (!lines.length) return null;
  const noYear = dates.some((p) => !p.hasYear);
  return [
    '[날짜 계산 결과] 아래 값은 코드가 계산했다. 날짜·기간은 직접 계산하지 말고 이 값을 그대로 쓴다. 어느 기준을 쓸지는 근거 조항의 문구로 정하고, 조항에 없는 기준은 쓰지 않는다.',
    ...lines,
    ...(noYear ? ['- 연도가 없는 날짜는 윤년이 아닌 해로 계산했다(2월 29일을 지나면 하루 달라질 수 있음).'] : []),
  ].join('\n');
}
