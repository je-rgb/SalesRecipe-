// GL-1.2 2-1 규칙 1·2(상태 사전 판정) 시험. 실행: npx tsx --test tests/status-precheck.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precheckStatus, hasCoverageDeixis, noDataTopic, coverageNames } from '@/lib/rag/status-precheck';

test('담보 지시어 → need_info, 상담 상품의 후보 담보 포함', () => {
  const r = precheckStatus('그 진단비는 언제부터 보장돼요?', 'P03');
  assert.equal(r?.status, 'need_info');
  assert.match(r!.info, /암진단비\(유사암제외\)/);
  assert.ok(hasCoverageDeixis('아까 말한 특약은 갱신돼요?'));
  assert.ok(hasCoverageDeixis('그거 1년 안에 진단받으면 반만 나와요?'));
  assert.ok(hasCoverageDeixis('방금 말한 특약은 갱신돼요?'));
  assert.ok(hasCoverageDeixis('아까 물어본 거 다시 알려 줘요'));
});

test('약관식 "그 날"·"그 다음", 앞말이 있는 지시어는 걸리지 않음', () => {
  assert.equal(hasCoverageDeixis('계약일부터 그 날을 포함해 90일이면 언제예요?'), false);
  assert.equal(hasCoverageDeixis('그 다음 날부터 보장돼요?'), false);
  assert.equal(hasCoverageDeixis('그리고 유사암은요?'), false);
  assert.equal(hasCoverageDeixis('일반암 진단비를 받으면 그 특약은 어떻게 돼요?'), false);
  assert.equal(hasCoverageDeixis('위암 진단 후 그 암이 재발하면 어떻게 돼요?'), false);
  assert.equal(hasCoverageDeixis('방금 암 진단받았는데 보험금 나와요?'), false);
});

test('자료에 없는 정보 → no_data', () => {
  assert.equal(noDataTopic('이 상품 판매 순위는 어떻게 돼요?'), '판매 순위');
  assert.equal(noDataTopic('이 상품 가입자 평균 나이는 몇 살이에요?'), '가입자 수·가입자 통계');
  assert.equal(noDataTopic('설계사 판매 수수료는 얼마예요?'), '판매 수수료');
  assert.equal(noDataTopic('40세 남자 기준 월 보험료는 얼마예요?'), '보험료 금액');
  assert.equal(noDataTopic('보험료 얼마 내야 돼요?'), '보험료 금액');
  assert.equal(noDataTopic('10년 뒤 해지하면 해약환급금은 얼마예요?'), '해약환급금 금액');
  const r = precheckStatus('판매 순위?', 'P01');
  assert.equal(r?.status, 'no_data');
  // 지시어보다 자료 없음이 먼저
  assert.equal(precheckStatus('그 특약 수수료는?', 'P01')?.status, 'no_data');
});

test('약관으로 답할 질문은 통과', () => {
  for (const q of [
    '보험료 납입면제 받으면 갱신 때 보험료 내요?',
    '해약환급금은 언제 받을 수 있어요?',
    '전립선암 진단받으면 얼마 나와요?',
    '청구는 얼마 내에 해야 하나요?',
    '2종은 납입기간 중 해지하면 해약환급금이 있어요?',
  ])
    assert.equal(precheckStatus(q, 'P02'), null, q);
});

test('담보 이름 뽑기(일반 조항·요약서·별표 제외)', () => {
  const p03 = coverageNames('P03');
  assert.ok(p03.length >= 2);
  assert.ok(!p03.some((n) => /^(보통약관|상품요약서|약관 별표|제\d+절)/.test(n)));
  assert.ok(coverageNames('P02').some((n) => n.includes('암진단Ⅱ(일반암)')));
});
