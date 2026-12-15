// GL-1.2 2-2 날짜 계산 시험. 실행: npx tsx --test tests/date-calc.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDates, factsFor, relation, iso, buildDateFacts, addYears, pickBase, insuranceAge, birthIndex } from '@/lib/rag/date-calc';

const one = (s: string) => parseDates(s)[0];

test('약관 예시: 2024-01-10 계약 → 2024-04-09 보장개시', () => {
  assert.equal(iso(factsFor(one('2024년 1월 10일')).start90), '2024-04-09');
});

test('90일 기준: 개발용 문항 기대값', () => {
  assert.equal(iso(factsFor(one('3월 1일')).day90), '2026-05-29');
  assert.equal(iso(factsFor(one('3월 1일')).start90), '2026-05-30');
  assert.equal(iso(factsFor(one('2026년 7월 15일')).start90), '2026-10-13');
  assert.equal(iso(factsFor(one('2026년 8월 20일')).start90), '2026-11-18');
});

test('1년 미만: 계약해당일 전일까지', () => {
  const [a, b] = parseDates('2026년 3월 10일에 계약했고 2027년 3월 5일에 진단');
  assert.equal(iso(factsFor(a).lastUnder1y), '2027-03-09');
  assert.equal(relation(a, b).under1y, true);
  assert.equal(relation(a, b).before90, false);
  const [c, d] = parseDates('2026-03-10 계약, 2027-03-10 진단');
  assert.equal(relation(c, d).under1y, false);
});

test('2년이 지난 날의 다음 날 / 소멸시효 예시', () => {
  assert.equal(iso(factsFor(one('2026년 3월 2일')).start2y), '2028-03-02');
  assert.equal(iso(factsFor(one('2025년 4월 1일')).plus3y), '2028-04-01');
});

test('윤일은 말일로', () => {
  assert.equal(iso(addYears(one('2028년 2월 29일'), 1)), '2029-02-28');
});

test('형식·겹침', () => {
  assert.equal(parseDates('2026.08.20 계약').length, 1);
  assert.equal(parseDates('2026년 8월 20일').length, 1); // "8월 20일"을 따로 다시 잡지 않음
  assert.equal(parseDates('2월 30일').length, 0);
});

test('경과 기간과 날짜 없음', () => {
  assert.match(buildDateFacts('계약하고 60일째에 위암 진단')!, /보장개시일 전인가: 예/);
  assert.match(buildDateFacts('한 달 만에 전립선암')!, /1년 미만인가: 예/);
  assert.equal(buildDateFacts('전립선암도 암진단비 나와요?'), null);
});

test('블록 날짜 표기는 2026-10-01 형식', () => {
  const b = buildDateFacts('2027년 2월 10일에 계약하고 2027년 11월 25일에 진단받으면요?')!;
  assert.match(b, /기준일: 날짜1 2027-02-10 \(계약·가입 옆의 날짜\)/);
  assert.match(b, /보장개시일\): 2027-05-11/);
  assert.match(b, /1일째로 세면 289일째/);
  assert.match(buildDateFacts('3월 1일 계약')!, /보장개시일\): 05-30/);
});

test('GL-1.2 1-4: 기준일은 계약·가입 옆 날짜 먼저, 없으면 가장 이른 날짜', () => {
  const q = '2027년 11월 25일에 진단받았고 계약은 2027년 2월 10일이에요';
  assert.deepEqual(pickBase(q), { index: 1, why: 'contract' });
  const b = buildDateFacts(q)!;
  assert.match(b, /기준일: 날짜2 2027-02-10 \(계약·가입 옆의 날짜\)/);
  assert.match(b, /날짜1: 2027-11-25\n  - 기준일을 1일째로 세면 289일째/);
  assert.match(b, /보장개시일\): 2027-05-11/);
  assert.deepEqual(pickBase('2026년 3월 10일에 계약했고 2027년 3월 5일에 암 진단'), { index: 0, why: 'contract' });
  assert.deepEqual(pickBase('2027-03-05에 진단, 2026-03-10에 가입'), { index: 1, why: 'contract' });
  // 계약·가입 말이 없으면 가장 이른 날짜
  const c = buildDateFacts('2027년 5월 1일에 재진단, 2026년 3월 2일에 처음 진단')!;
  assert.match(c, /기준일: 날짜2 2026-03-02 \(계약·가입 옆 날짜가 없어 가장 이른 날짜\)/);
  // 기준일보다 앞선 날짜
  assert.match(buildDateFacts('2026년 5월 1일 진단, 계약은 2026년 6월 1일')!, /기준일보다 앞선 날짜다/);
});

test('GL-1.2 1-5: 365일째는 1년 미만, 366일째는 아님', () => {
  // 계약 2027-02-10 → 365일째 2028-02-09 = 1년 미만의 마지막 날
  const [a, b] = parseDates('2027-02-10 계약, 2028-02-09 진단');
  assert.equal(relation(a, b).dayCount, 365);
  assert.equal(relation(a, b).under1y, true);
  assert.match(buildDateFacts('계약하고 365일째에 진단')!, /1년 미만인가: 예/);
  assert.match(buildDateFacts('계약하고 366일째에 진단')!, /1년 미만인가: 아니오/);
});

test('GL-1.2 보완 1: 연 단위 기간', () => {
  assert.match(buildDateFacts('가입 2년째에 암 진단받으면 얼마 나와요?')!, /"2년째": 1년 미만인가: 아니오 \/ 1년이 지났는가: 예 \/ 2년 기준 다음 날 전인가: 예/);
  assert.match(buildDateFacts('1년째에 진단')!, /1년 미만인가: 예/);
  assert.match(buildDateFacts('계약 1년 반 만에 진단')!, /"1년 반": 1년 미만인가: 아니오 \/ 1년이 지났는가: 예 \/ 2년 기준 다음 날 전인가: 예/);
  assert.match(buildDateFacts('3년 만에 진단')!, /2년 기준 다음 날 전인가: 아니오/);
  assert.match(buildDateFacts('18개월 뒤 진단')!, /1년이 지났는가: 예/);
});

test('GL-1.2 보완 5: 1년이 지난 날의 다음 날 = 기준일 + 1년(같은 날짜)', () => {
  assert.equal(iso(factsFor(one('2026년 3월 2일')).start1y), '2027-03-02');
  assert.match(buildDateFacts('2026년 3월 2일 계약')!, /1년이 지난 날의 다음 날: 2027-03-02/);
});

test('보험나이: 약관 예시 3개', () => {
  const age = (b: string, c: string) => insuranceAge(parseDates(b)[0], parseDates(c)[0]);
  assert.deepEqual(age('1988-10-02', '2014-04-13'), { years: 25, months: 6, days: 11, age: 26 });
  assert.deepEqual(age('1994-03-03', '2024-10-13'), { years: 30, months: 7, days: 10, age: 31 });
  assert.deepEqual(age('1994-10-02', '2024-04-13'), { years: 29, months: 6, days: 11, age: 30 });
  assert.equal(age('1991-07-15', '2026-12-08').age, 35);
});

test('생년월일은 기준일이 되지 않고 보험나이 줄이 붙음', () => {
  const q = '생년월일 1991-07-15인 피보험자가 2026-12-08 계약 시 보험나이는?';
  assert.equal(birthIndex(q), 0);
  assert.equal(pickBase(q)?.index, 1);
  const block = buildDateFacts(q)!;
  assert.match(block, /보험나이\(6개월 미만 끝수는 버리고 6개월 이상은 1년으로\): 35세/);
  assert.doesNotMatch(block, /날짜1: 1991-07-15\n  - 기준일을 1일째로/);
  // 날짜 뒤 '생' 표기, 계약 말이 없을 때도 생년월일은 기준일이 아님
  const q2 = '1990년 3월 1일생이 2026년 9월 1일에 가입하면 몇 살로 보나요?';
  assert.equal(birthIndex(q2), 0);
  assert.match(buildDateFacts(q2)!, /보험나이.*: 37세/);
});

test('생년월일이 없으면 지금과 같음', () => {
  assert.equal(birthIndex('2026년 3월 10일에 계약했고 2027년 3월 5일에 진단'), -1);
});

test('두 자리 연도 (후보 9b)', () => {
  assert.equal(iso(one('91년 7월 15일생')), '1991-07-15');
  assert.equal(iso(one('26년 12월 10일에 계약')), '2026-12-10');
  assert.equal(iso(one('91.07.15생')), '1991-07-15');
  assert.equal(one('91년 7월 15일생')!.hasYear, true);
  assert.equal(insuranceAge(one('91년 7월 15일생')!, one('2026년 12월 8일')!).age, 35);
});
