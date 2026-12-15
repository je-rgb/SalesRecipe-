import { isUnderwritingQuestion } from '@/lib/rag/target-resolver';

interface TestCase {
  sentence: string;
  expected: boolean;
  category: '필터 대상(true)' | '비대상(false)';
}

const testCases: TestCase[] = [
  // 걸러야 함 (true)
  { sentence: '예전에 아팠어도 가입 가능해?', expected: true, category: '필터 대상(true)' },
  { sentence: '갑상선암 수술했는데 가입돼요?', expected: true, category: '필터 대상(true)' },
  { sentence: '고혈압 있어도 가입할 수 있어?', expected: true, category: '필터 대상(true)' },
  { sentence: '가입이 되나요?', expected: true, category: '필터 대상(true)' },
  { sentence: '심사 통과할까요?', expected: true, category: '필터 대상(true)' },
  { sentence: '고혈압 있어도 들 수 있어?', expected: true, category: '필터 대상(true)' },
  { sentence: '가입 안 돼요?', expected: true, category: '필터 대상(true)' },
  { sentence: '보험 들 수 있어?', expected: true, category: '필터 대상(true)' },
  { sentence: '암 걸렸던 사람도 들 수 있나요?', expected: true, category: '필터 대상(true)' },

  // 거르면 안 됨 (false)
  { sentence: '가입되고 90일 지나면 보장돼?', expected: false, category: '비대상(false)' },
  { sentence: '가입돼 있는 특약 중 수술비는?', expected: false, category: '비대상(false)' },
  { sentence: '가입된 지 1년 안 됐는데 진단비 나와?', expected: false, category: '비대상(false)' },
  { sentence: '가입 직후 암 진단 받으면 진단보험금 나와?', expected: false, category: '비대상(false)' },
  { sentence: '가입 가능 나이가 몇 살이야?', expected: false, category: '비대상(false)' },
  { sentence: '가입금액이 얼마야?', expected: false, category: '비대상(false)' },
  { sentence: '보험금 청구하면 심사 대상이야?', expected: false, category: '비대상(false)' },
  { sentence: '설명 자료 만들 수 있어?', expected: false, category: '비대상(false)' },
];

console.log('| 번호 | 문장 | 분류 | 기대값 | 실제값 | 일치 여부 |');
console.log('|---|---|---|---|---|---|');

let allPassed = true;

testCases.forEach((tc, idx) => {
  const actual = isUnderwritingQuestion(tc.sentence);
  const passed = actual === tc.expected;
  if (!passed) allPassed = false;
  console.log(
    `| ${idx + 1} | ${tc.sentence} | ${tc.category} | ${tc.expected} | ${actual} | ${passed ? '✅ 일치' : '❌ 불일치'} |`
  );
});

if (!allPassed) {
  process.exit(1);
}
