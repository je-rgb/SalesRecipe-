/**
 * 인용문이 조항 원문의 어디에 있는지 찾는다.
 * 백엔드 인용 확인(lib/rag/quote-verifier.ts)과 같은 기준으로 공백·줄바꿈을 모두 무시하고 비교하고,
 * 찾으면 원문 기준 위치(start 이상 end 미만)를 돌려준다. 못 찾으면 null.
 */
export function findQuoteRange(
  text: string,
  quote: string
): { start: number; end: number } | null {
  if (!text || !quote) return null;

  // 1) 글자 그대로 있으면 그 위치를 그대로 쓴다.
  const exact = text.indexOf(quote);
  if (exact !== -1) return { start: exact, end: exact + quote.length };

  // 2) 공백을 뺀 원문과, 공백을 뺀 글자마다 원래 위치를 기록해 둔다.
  const normQuote = quote.replace(/\s+/g, '');
  if (!normQuote) return null;

  let normText = '';
  const origIndex: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/.test(ch)) continue;
    normText += ch;
    origIndex.push(i);
  }

  const pos = normText.indexOf(normQuote);
  if (pos === -1) return null;

  return {
    start: origIndex[pos],
    end: origIndex[pos + normQuote.length - 1] + 1,
  };
}
