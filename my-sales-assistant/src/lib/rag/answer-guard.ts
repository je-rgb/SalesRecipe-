// 위험한 답 재검사(후보 22)
// 답이 등록 약관의 감액 조건이나 코드가 계산한 날짜와 어긋나면 사유를 돌려준다.
// 어긋난 답은 한 번만 다시 묻고, 그래도 어긋나면 단정하지 않는 안내로 바꾼다.
import { parseDatesAt, pickBase, factsFor, diffDays, fmt } from './date-calc';
import type { CallLlmResult, ModelOutput } from './llm';

export type ConflictCode = 'reduction_denied' | 'paid_before_start' | 'address_reversed';
export interface Conflict { code: ConflictCode; reason: string }

// 1년 미만 50% 감액이 있는 담보를 가리키는 말(coverage-terms 표와 같은 범위)
const REDUCED: Record<string, RegExp> = {
  P01: /주계약|암\s*진단\s*보험금|소액암|기타피부암|대장점막내암|갑상선암|초기유방암|전립선암|경계성종양|제자리암|양성뇌종양/,
  P02: /소액암|유사암|기타피부암|갑상선암|제자리암|경계성종양/,
};
// 감액이 '없다·확인되지 않는다'. '감액 시 해약환급금이 없거나'(보험가입금액 감액)는 걸리지 않게 감액 바로 뒤만 본다
const DENIED = /(?:감액|50\s*%\s*지급)\s*(?:지급|기간|조건|규정|여부|적용)?\s*(?:은|는|이|가|도)?\s*(?:(?:등록된\s*|제공된\s*)?(?:조항|자료|약관)(?:만으로|에서|으로)?(?:는|은)?\s*)?(?:확인되지\s*않|확인할\s*수\s*없|찾을\s*수\s*없|없습니다|없으며|없고|없이)/;
// 1년이 지난 시점·갱신계약이면 감액이 없는 것이 맞다
const NOT_APPLICABLE = /지났|지나|경과|갱신|1\s*년\s*이상|이후/;
// 90일 보장개시일이 적용되지 않는 담보 이야기면 날짜 검사를 하지 않는다
const NO_WAITING: Record<string, RegExp> = {
  P01: /소액암|특약|기타피부암|대장점막내암|갑상선암|초기유방암|전립선암|경계성종양|제자리암|양성뇌종양/,
  P02: /유사암|기타피부암|갑상선암|제자리암|경계성종양/,
};

// 세 상품 모두 통지는 '계약자 또는 보험수익자가 회사에 알린 최종의 주소'로 보낸다(P01-C013, P02-C015, P03-C012).
// 알린 쪽을 회사로 뒤집은 말만 본다. '회사가 알린 사항은 … 도달'이나 '회사에 알린 주소'는 걸리지 않는다
const ADDRESS_REVERSED = /회사(?:가|에서|측이|측에서)\s*(?:(?:계약자|보험수익자|고객)[^.]{0,20}?에게\s*)?(?:(?:최종|마지막|가장\s*최근|최근)(?:으로|적으로|에)?\s*)?(?:알린|알려\s*준|통지한|안내한)\s*(?:(?:최종|마지막|최근)(?:의|\s*등록)?\s*)?(?:주소|연락처)/;

const sentences = (s: string) => s.split(/(?<=[다요])\.\s*|\n/).filter(Boolean);

export function findConflict(
  output: Pick<ModelOutput, 'status' | 'info' | 'conditions'>,
  question: string,
  productId: string
): Conflict | null {
  if (!['success', 'partial', 'unverified'].includes(output.status)) return null;
  const all = sentences([output.info, output.conditions].filter(Boolean).join('\n'));
  if (all.some((s) => ADDRESS_REVERSED.test(s))) {
    return {
      code: 'address_reversed',
      reason: '답에서 통지를 보내는 주소를 회사가 알린 주소라고 했지만, 조항은 계약자 또는 보험수익자가 회사에 알린 최종의 주소 또는 연락처다.',
    };
  }
  const reduced = REDUCED[productId];
  if (!reduced) return null;

  for (const s of all) {
    if (DENIED.test(s) && reduced.test(s) && !NOT_APPLICABLE.test(s)) {
      return {
        code: 'reduction_denied',
        reason: '답에서 감액이 없거나 확인되지 않는다고 했지만, [담보별 보장개시·감액 표]에는 이 담보의 1년 미만 50% 감액이 있다.',
      };
    }
  }

  const ds = parseDatesAt(question);
  const base = pickBase(question, ds);
  if (base?.why !== 'contract') return null;
  const b = ds[base.index].p;
  const { start90, lastUnder1y } = factsFor(b);
  for (const s of all) {
    if (!/50\s*%|감액/.test(s) || NO_WAITING[productId].test(s)) continue;
    for (const d of parseDatesAt(s)) {
      if (!/^\s*부터/.test(s.slice(d.end)) || !/까지/.test(s.slice(d.end))) continue;
      const p = { ...d.p, y: d.p.hasYear && b.hasYear ? d.p.y : b.y };
      if (diffDays(b, p) >= 0 && diffDays(p, start90) > 0) {
        return {
          code: 'paid_before_start',
          reason: `답에서 ${fmt(d.p)}부터 감액 지급한다고 했지만, 보장개시일 ${fmt(start90)} 전에는 지급하지 않는다. 감액 지급 기간은 ${fmt(start90)}부터 ${fmt(lastUnder1y)}까지다.`,
        };
      }
    }
  }
  return null;
}

export const recheckPrompt = (userPrompt: string, c: Conflict) =>
  `${userPrompt}\n\n[다시 확인] 앞서 만든 답에 아래 잘못이 있었다. 조항과 코드 계산 결과를 다시 보고 처음부터 바르게 답한다. 앞선 답이 있었다는 말은 쓰지 않는다.\n- ${c.reason}`;

const SAFE_INFO: Record<ConflictCode, string> = {
  reduction_denied:
    '이 상품에는 계약일부터 1년 미만이면 보험금의 50%만 지급하는 담보가 있습니다. 질문하신 담보의 감액 여부는 아래 약관 원문으로 확인한 뒤 안내해 주세요.',
  address_reversed:
    '주소·연락처 변경을 알리지 않으면, 회사는 계약자 또는 보험수익자가 회사에 알린 최종 주소·연락처로 통지합니다. 통지가 도달한 것으로 보는 조건은 아래 약관 원문으로 확인한 뒤 안내해 주세요.',
  paid_before_start:
    '보장개시일 전에는 보험금을 지급하지 않습니다. 감액 지급 기간과 전액 지급 시작일은 아래 약관 원문으로 확인한 뒤 안내해 주세요.',
};

/** 다시 물어도 어긋나면 쓰는 답. 어긋난 문장은 남기지 않고 근거 조항만 보여 준다 */
export function safeOutput(prev: ModelOutput, c: Conflict): ModelOutput {
  return {
    ...prev,
    status: 'unverified',
    scopeReason: null,
    info: SAFE_INFO[c.code],
    conditions: null,
    unverified: '답변을 약관 조건과 대조한 결과가 맞지 않아 단정하지 않았습니다.',
  };
}

export interface GuardResult {
  result: CallLlmResult;
  conflict: ConflictCode | null;
  action: 'none' | 'reasked' | 'held';
}

const MIN_RECHECK_MS = 3000;

/** 첫 답을 검사하고, 어긋나면 남은 시간 안에서 한 번 다시 묻는다 */
export async function guardAnswer(
  first: CallLlmResult,
  ctx: { question: string; productId: string; userPrompt: string; remainingMs: number },
  ask: (prompt: string, totalMs: number) => Promise<CallLlmResult>
): Promise<GuardResult> {
  const conflict = findConflict(first.output, ctx.question, ctx.productId);
  if (!conflict) return { result: first, conflict: null, action: 'none' };
  let second: CallLlmResult | null = null;
  if (ctx.remainingMs >= MIN_RECHECK_MS) {
    try {
      second = await ask(recheckPrompt(ctx.userPrompt, conflict), ctx.remainingMs);
    } catch {
      second = null; // 다시 묻기에 실패하면 단정하지 않는 안내로 간다
    }
  }
  const usage = (r: CallLlmResult): CallLlmResult =>
    second
      ? {
          ...r,
          latencyMs: first.latencyMs + second.latencyMs,
          attempts: first.attempts + second.attempts,
          inputTokens: first.inputTokens + second.inputTokens,
          cachedInputTokens: first.cachedInputTokens + second.cachedInputTokens,
          outputTokens: first.outputTokens + second.outputTokens,
          reasoningTokens: first.reasoningTokens + second.reasoningTokens,
        }
      : r;
  const answered = second && ['success', 'partial', 'unverified'].includes(second.output.status);
  if (second && answered && !findConflict(second.output, ctx.question, ctx.productId)) {
    return { result: usage(second), conflict: conflict.code, action: 'reasked' };
  }
  return { result: usage({ ...first, output: safeOutput(first.output, conflict) }), conflict: conflict.code, action: 'held' };
}
