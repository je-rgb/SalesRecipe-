// 상품별 암 분류 판정 시험. 실행: npx tsx --test tests/cancer-class.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDiseases, classify, buildClassFacts } from '@/lib/rag/cancer-class';

const r = (q: string, p: string, i = 0) => classify(q, p)![0].results[i].result;

test('병명 찾기: 긴 이름 우선, 공백 무시, 다른 낱말 속 두 글자 무시', () => {
  assert.equal(findDiseases('갑상선 수질암 진단')[0].thyroid, 'major');
  assert.equal(findDiseases('갑상선암 진단')[0].thyroid, 'unknown');
  assert.equal(findDiseases('대장 점막내암이면')[0].colonMucosal, true);
  assert.equal(findDiseases('암 진단받으면 보험료는?').length, 0);
  assert.equal(findDiseases('유사암진단비는 몇 번').length, 0);
  assert.equal(findDiseases('소액암 특약').length, 0);
  assert.equal(findDiseases('60일째에 위암 진단')[0].code, 'C16');
  assert.equal(findDiseases('50일 만에 폐암')[0].code, 'C34');
  assert.equal(findDiseases('보험기간암 보장').length, 0);
});

test('P01 주계약: 빼는 목록과 예외의 예외', () => {
  assert.equal(r('전립선암이면?', 'P01'), '해당 안 함');
  assert.equal(r('갑상선 수질암이면?', 'P01'), '해당');
  assert.equal(r('역형성 갑상선암이면?', 'P01'), '해당');
  assert.equal(r('갑상선 유두암이면?', 'P01'), '해당 안 함');
  assert.equal(r('갑상선암이면?', 'P01'), '조건에 따라 다름');
  assert.equal(r('위암이면?', 'P01'), '해당');
  assert.equal(r('기저세포암이면?', 'P01'), '해당 안 함');
  assert.equal(r('제자리암이면?', 'P01'), '해당 안 함');
});

test('P01 유방암 크기·전이', () => {
  assert.equal(r('유방암 침윤암 크기가 3cm면?', 'P01'), '해당');
  assert.equal(r('유방암 침윤암 크기가 3cm면?', 'P01', 1), '해당 안 함');
  assert.equal(r('유방암 1.5cm에 림프절 전이 없음', 'P01'), '조건에 따라 다름'); // 여성이면 빠짐
  assert.equal(r('유방암 1.5cm인데 림프절 미세전이가 있어요', 'P01'), '해당');
  assert.equal(r('유방암이면?', 'P01'), '조건에 따라 다름');
});

test('P01 소액암특약', () => {
  assert.equal(r('전립선암이면?', 'P01', 1), '해당');
  assert.equal(r('갑상선 수질암이면?', 'P01', 1), '해당 안 함');
  assert.equal(r('경계성종양이면?', 'P01', 1), '해당');
  assert.equal(r('폐암이면?', 'P01', 1), '해당 안 함');
});

test('P02 일반암·유사암', () => {
  assert.equal(r('방광암이면?', 'P02'), '해당 안 함');
  assert.equal(r('방광암이면?', 'P02', 1), '해당 안 함');
  assert.equal(r('자궁내막암이면?', 'P02'), '해당 안 함');
  assert.equal(r('갑상선 수질암이면?', 'P02'), '해당 안 함'); // P02는 C73 전체가 유사암
  assert.equal(r('갑상선 수질암이면?', 'P02', 1), '해당');
  assert.equal(r('췌장암이면?', 'P02'), '해당');
  assert.equal(r('상피내암이면?', 'P02', 1), '해당');
});

test('P03 암(유사암제외)·유사암', () => {
  assert.equal(r('자궁경부암이면?', 'P03'), '해당');
  assert.equal(r('제자리암이면?', 'P03'), '해당 안 함');
  assert.equal(r('제자리암이면?', 'P03', 1), '해당');
  assert.equal(r('갑상선암이면?', 'P03'), '해당 안 함');
  assert.equal(r('갑상선암이면?', 'P03', 1), '해당');
  assert.equal(r('방광암이면?', 'P03'), '해당');
});

test('블록: 병명이 없거나 모르는 상품이면 null, 근거 조항 포함', () => {
  assert.equal(buildClassFacts('암 보장은 언제부터예요?', 'P01'), null);
  assert.equal(buildClassFacts('위암이면?', 'P09'), null);
  const b = buildClassFacts('갑상선 수질암이면 주계약 나와요?', 'P01')!;
  assert.match(b, /^\[분류 판정 결과\]/);
  assert.match(b, /주계약 암진단보험금: 해당\..*P01-C005/);
});

test('그 병인지 묻는 말이면 세부 구분을 정하지 않음', () => {
  const [d] = findDiseases('결과지에 침범 깊이가 분명하지 않을 때 대장점막내암인지 일반 암인지');
  assert.equal(d.colonMucosal, 'unknown');
  assert.equal(findDiseases('초기유방암 여부는 어떻게 정해요?')[0].earlyBreast, 'unknown');
  // 병명을 단정한 질문은 그대로
  assert.equal(findDiseases('대장점막내암 진단을 받았어요')[0].colonMucosal, true);
});

test('그 병인지 묻는 어미가 달라도 세부 구분을 정하지 않음 (후보 9d)', () => {
  assert.equal(findDiseases('결과지에 깊이가 안 나와 있으면 대장점막내암이에요? 아니면 그냥 암이에요?')[0].colonMucosal, 'unknown');
  assert.equal(findDiseases('이거 대장점막내암으로 봐야 해요?')[0].colonMucosal, 'unknown');
  assert.equal(findDiseases('대장점막내암 맞나요?')[0].colonMucosal, 'unknown');
  // 진단을 전하는 말은 그대로
  assert.equal(findDiseases('대장점막내암이래요. 진단비 나와요?')[0].colonMucosal, true);
  assert.equal(findDiseases('대장점막내암 진단받았어요')[0].colonMucosal, true);
});
