// GL-1.2 3장 프롬프트·출력 형식·2-3 판단용 필드 시험(모델 호출 없음). 실행: npx tsx --test tests/answer-format.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_SYSTEM_PROMPT, formatPromptContext } from '@/lib/rag/prompt';
import { modelOutputSchema, splitModelOutput } from '@/lib/rag/llm';
import { checkConclusion } from '@/lib/rag/judgement';
import { buildDateFacts } from '@/lib/rag/date-calc';
import { getProductById } from '@/lib/rag/target-resolver';

test('시스템 프롬프트는 GL-1.2 + 판단용 필드 덧붙임', () => {
  assert.match(ACTIVE_SYSTEM_PROMPT, /## 결론을 정하는 순서/);
  assert.match(ACTIVE_SYSTEM_PROMPT, /3\. 날짜는 직접 계산하지 않는다/);
  assert.match(ACTIVE_SYSTEM_PROMPT, /## 판단용 필드/);
});

test('판단용 필드가 출력 스키마 맨 앞', () => {
  assert.deepEqual(Object.keys(modelOutputSchema.shape).slice(0, 3), ['target', 'checks', 'verdict']);
});

test('판단용 필드는 떼어 내고 빈 문자열은 null', () => {
  const { output, judgement } = splitModelOutput({
    target: '주계약',
    checks: [],
    verdict: '지급',
    status: 'success',
    scopeReason: null,
    appliedProduct: null,
    info: '지급합니다.',
    conditions: '',
    evidence: [],
    unverified: ' ',
  });
  assert.equal(judgement.verdict, '지급');
  assert.equal(output.conditions, null);
  assert.equal(output.unverified, null);
  assert.ok(!('verdict' in output));
});

test('결론 대조', () => {
  assert.equal(checkConclusion('지급 안 함', '주계약 암진단보험금이 지급되지 않습니다.', 'success'), null);
  assert.match(checkConclusion('지급 안 함', '주계약 암진단보험금을 지급합니다.', 'success') ?? '', /부정 표현이 없음/);
  assert.match(checkConclusion('지급', '받을 수 없습니다.', 'partial') ?? '', /미지급/);
  assert.equal(checkConclusion('지급', '받을 수 없습니다.', 'need_info'), null);
});

test('날짜 블록은 [질문] 뒤에 붙음', () => {
  const p = getProductById('P01')!;
  const q = '2027년 2월 10일 계약했는데 2027년 4월 1일 진단이면요?';
  const text = formatPromptContext(p, [], q, [buildDateFacts(q), null]);
  assert.ok(text.indexOf('[날짜 계산 결과]') > text.indexOf('[질문]'));
  assert.equal(formatPromptContext(p, [], '보장개시일은요?', [buildDateFacts('보장개시일은요?')]).includes('[날짜 계산 결과]'), false);
});

// 인용 검사 보완(끼어든 짧은 글자 건너뛰기) 시험
import { locateQuote } from '@/lib/rag/quote-verifier';
test('인용: 원문에 끼어든 여백 글자를 건너뛰고 원문 구간을 돌려줌', () => {
  const text = '보험가입금액 한도 제한, 일 중요한 사항 부 보장 제외, 보험금 삭감';
  assert.equal(locateQuote('보험가입금액 한도 제한, 일부 보장 제외, 보험금 삭감', text), text);
});
test('인용: 부정·숫자가 빠지면 통과 안 함', () => {
  assert.equal(locateQuote('해약환급금을 지급합니다.', '해약환급금을 지급하지 않습니다.'), null);
  assert.equal(locateQuote('1년 미만이면 감액', '1년 이상 3년 미만이면 감액'), null);
});
