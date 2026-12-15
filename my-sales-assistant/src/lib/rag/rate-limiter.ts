export const DAILY_REQUEST_LIMIT = 500;

interface RateLimiterState {
  date: string;
  count: number;
}

const state: RateLimiterState = {
  date: '',
  count: 0,
};

function getTodayString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function checkAndIncrementRateLimit(): {
  allowed: boolean;
  count: number;
  limit: number;
} {
  const today = getTodayString();
  if (state.date !== today) {
    state.date = today;
    state.count = 0;
  }

  if (state.count >= DAILY_REQUEST_LIMIT) {
    return {
      allowed: false,
      count: state.count,
      limit: DAILY_REQUEST_LIMIT,
    };
  }

  state.count += 1;
  return {
    allowed: true,
    count: state.count,
    limit: DAILY_REQUEST_LIMIT,
  };
}
