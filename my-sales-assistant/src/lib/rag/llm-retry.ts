// 응답이 멈춘 모델 호출을 끊고 한 번 더 부른다(후보 19)
// 전체 한도는 그대로 두고, 첫 시도만 짧게 끊는다. 시간 초과일 때만 다시 부르고 다른 오류는 바로 던진다.
// 첫 시도 10초: 저장된 응답 2,313건 중 10초를 넘긴 것은 3건(모두 멈춤·지연), 99.5%는 7.1초 안에 끝났다.

export const TOTAL_TIMEOUT_MS = 30000;
export const FIRST_ATTEMPT_TIMEOUT_MS = 10000;
/** 질문 임베딩 한도. 서버를 켠 뒤 첫 질문은 검색 단계에 14초가 걸린 적이 있어 그보다 길게 둔다 */
export const EMBEDDING_TIMEOUT_MS = 20000;

export async function callWithRetryOnTimeout<T>(
  call: (signal: AbortSignal) => Promise<T>,
  firstMs = FIRST_ATTEMPT_TIMEOUT_MS,
  totalMs = TOTAL_TIMEOUT_MS,
  /** 사용자가 중단하면 바로 끊고 다시 부르지 않는다 */
  outer?: AbortSignal
): Promise<{ result: T; attempts: number }> {
  const limits = totalMs > firstMs ? [firstMs, totalMs - firstMs] : [totalMs];
  for (let i = 0; ; i++) {
    outer?.throwIfAborted();
    const controller = new AbortController();
    const signal = outer ? AbortSignal.any([controller.signal, outer]) : controller.signal;
    const timer = setTimeout(() => controller.abort(), limits[i]);
    try {
      return { result: await call(signal), attempts: i + 1 };
    } catch (err) {
      if (outer?.aborted || !controller.signal.aborted || i === limits.length - 1) throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}
