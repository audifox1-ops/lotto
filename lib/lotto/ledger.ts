import { gradeNumbers, prizeFor } from './grading';
import type { Draw, PurchaseTicket } from './types';

/**
 * 누적 로또 가계부 계산 (순수 함수).
 *
 * 규칙
 * - 총 구매액(totalSpent)은 추첨 대기 티켓까지 포함한다. 정산 전 비용이 순손익에 반영되도록 보수적으로 잡는다.
 * - 당첨금(totalWon)은 추첨이 끝난 회차의 티켓만 합산한다.
 * - 월별 집계는 티켓 생성 시각을 한국 시간(KST, UTC+9)으로 환산한 월(YYYY-MM)에 귀속한다.
 *   당첨금도 해당 구매 월에 함께 귀속한다.
 */

export type RankNumber = 1 | 2 | 3 | 4 | 5;

export interface MonthlyLedgerRow {
  /** YYYY-MM (KST) */
  month: string;
  tickets: number;
  spent: number;
  won: number;
  /** 추첨 결과가 아직 없는 구매액 (spent 에 포함됨) */
  pendingSpent: number;
  /** 추첨 결과가 있는 티켓 수 */
  gradedTickets: number;
  /** won − spent (추첨 대기 구매액도 spent 에 포함된다) */
  net: number;
}

export interface LottoLedger {
  ticketCount: number;
  /** 추첨 결과가 있는 티켓 수 */
  gradedTicketCount: number;
  /** 추첨 대기 티켓 수 */
  pendingTicketCount: number;
  gamesTotal: number;
  gamesGraded: number;
  gamesPending: number;
  /** 누적 구매액 (추첨 대기 포함) */
  totalSpent: number;
  /** 추첨 대기 티켓의 구매액 (totalSpent 에 포함됨) */
  pendingSpent: number;
  /** 추첨 완료 티켓에서 받은 당첨금 합계 */
  totalWon: number;
  /** totalWon − totalSpent */
  netProfit: number;
  /** netProfit ÷ totalSpent × 100. 구매액이 없으면 0 */
  roiPercent: number;
  /** 티켓이 등록된 서로 다른 회차 수 */
  roundsParticipated: number;
  /** 등수별 당첨 게임 수 (1~5등) */
  wins: Record<RankNumber, number>;
  /** 월별 집계. 오래된 달부터 정렬한다. */
  monthly: MonthlyLedgerRow[];
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 시각(밀리초, ISO 문자열, Date)을 한국 시간 기준 YYYY-MM 으로 바꾼다. 해석할 수 없으면 null. */
export function kstMonthKey(input: number | string | Date): string | null {
  const time = input instanceof Date ? input.getTime() : typeof input === 'number' ? input : Date.parse(input);
  if (!Number.isFinite(time)) return null;
  const kst = new Date(time + KST_OFFSET_MS);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 지금 시각의 KST 월 (YYYY-MM). */
export function currentKstMonth(now: number = Date.now()): string {
  return kstMonthKey(now) ?? '';
}

function emptyWins(): Record<RankNumber, number> {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

export function calculateLottoLedger(tickets: PurchaseTicket[], draws: Draw[]): LottoLedger {
  const drawsByRound = new Map<number, Draw>(draws.map((d) => [d.round, d]));
  const monthlyMap = new Map<string, Omit<MonthlyLedgerRow, 'net'>>();
  const wins = emptyWins();
  const rounds = new Set<number>();

  let gradedTicketCount = 0;
  let pendingTicketCount = 0;
  let gamesTotal = 0;
  let gamesGraded = 0;
  let gamesPending = 0;
  let totalSpent = 0;
  let pendingSpent = 0;
  let totalWon = 0;

  for (const ticket of tickets) {
    const cost = Number.isFinite(ticket.cost) ? ticket.cost : 0;
    const month = kstMonthKey(ticket.createdAt);
    const row = month
      ? (monthlyMap.get(month) ?? { month, tickets: 0, spent: 0, won: 0, pendingSpent: 0, gradedTickets: 0 })
      : null;
    if (row && month) monthlyMap.set(month, row);

    rounds.add(ticket.round);
    gamesTotal += ticket.games.length;
    totalSpent += cost;
    if (row) {
      row.tickets += 1;
      row.spent += cost;
    }

    const draw = drawsByRound.get(ticket.round);
    if (!draw) {
      pendingTicketCount += 1;
      gamesPending += ticket.games.length;
      pendingSpent += cost;
      if (row) row.pendingSpent += cost;
      continue;
    }

    gradedTicketCount += 1;
    if (row) row.gradedTickets += 1;
    gamesGraded += ticket.games.length;
    let ticketWon = 0;
    for (const game of ticket.games) {
      const rank = gradeNumbers(game, draw).rank;
      if (rank !== 0) {
        wins[rank] += 1;
        ticketWon += prizeFor(rank, draw);
      }
    }
    totalWon += ticketWon;
    if (row) row.won += ticketWon;
  }

  const monthly: MonthlyLedgerRow[] = [...monthlyMap.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((r) => ({ ...r, net: r.won - r.spent }));

  const netProfit = totalWon - totalSpent;
  return {
    ticketCount: tickets.length,
    gradedTicketCount,
    pendingTicketCount,
    gamesTotal,
    gamesGraded,
    gamesPending,
    totalSpent,
    pendingSpent,
    totalWon,
    netProfit,
    roiPercent: totalSpent > 0 ? (netProfit / totalSpent) * 100 : 0,
    roundsParticipated: rounds.size,
    wins,
    monthly,
  };
}

/** 월간 건전 예산 상한 대비 현황. */
export interface MonthlyBudgetStatus {
  month: string;
  spent: number;
  limit: number;
  /** spent ÷ limit × 100 */
  usagePercent: number;
  /** 상한을 넘었는지 (spent > limit) */
  isExceeded: boolean;
  /** 상한의 80% 이상 사용했는지 (초과 포함) */
  isWarning: boolean;
  /** 남은 금액 (0 이상) */
  remaining: number;
}

export const BUDGET_WARNING_PERCENT = 80;

/**
 * 해당 월의 구매액을 월간 상한과 비교한다.
 * 상한이 0 이하이거나 숫자가 아니면 제한 없음으로 보고 경고를 내지 않는다.
 */
export function evaluateMonthlyBudget(ledger: LottoLedger, currentMonth: string, monthlyLimitKrw: number): MonthlyBudgetStatus {
  const spent = ledger.monthly.find((r) => r.month === currentMonth)?.spent ?? 0;
  if (!Number.isFinite(monthlyLimitKrw) || monthlyLimitKrw <= 0) {
    return { month: currentMonth, spent, limit: 0, usagePercent: 0, isExceeded: false, isWarning: false, remaining: 0 };
  }
  // 경고 판별은 정수 곱셈으로 해서 부동소수 오차가 80% 경계를 흐리지 않게 한다.
  return {
    month: currentMonth,
    spent,
    limit: monthlyLimitKrw,
    usagePercent: (spent / monthlyLimitKrw) * 100,
    isExceeded: spent > monthlyLimitKrw,
    isWarning: spent * 100 >= monthlyLimitKrw * BUDGET_WARNING_PERCENT,
    remaining: Math.max(0, monthlyLimitKrw - spent),
  };
}

/* ------------------------------------------------------------ 월간 상한 저장값 */

export const DEFAULT_MONTHLY_BUDGET_KRW = 100_000;
export const MONTHLY_BUDGET_MIN_KRW = 10_000;
export const MONTHLY_BUDGET_STORAGE_KEY = 'lotto.v2.monthlyBudget';
export const MONTHLY_BUDGET_CHANGED_EVENT = 'lotto:monthly-budget-changed';

/** 입력·백업에서 온 월간 상한 값을 검사한다. null(해제) 또는 최소 금액 이상의 숫자만 통과하고, 그 밖이면 undefined. */
export function normalizeMonthlyBudget(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value >= MONTHLY_BUDGET_MIN_KRW) return Math.round(value);
  return undefined;
}

/** 저장된 월간 상한을 읽는다. 저장값이 없거나 잘못되었으면 undefined (호출 측이 기본값을 쓴다). */
export function readMonthlyBudget(): number | null | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return parseStoredBudget(window.localStorage.getItem(MONTHLY_BUDGET_STORAGE_KEY));
  } catch {
    return undefined;
  }
}

/** 월간 상한을 저장하고 구독자에게 알린다. null 은 상한 해제. 호출 전에 normalizeMonthlyBudget 으로 검사한다. */
export function saveMonthlyBudget(limit: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MONTHLY_BUDGET_STORAGE_KEY, JSON.stringify({ limit }));
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 유지된다.
  }
  window.dispatchEvent(new Event(MONTHLY_BUDGET_CHANGED_EVENT));
}

/** 월간 상한이 바뀔 때마다 호출된다. 구독을 끊는 함수를 돌려준다. */
export function subscribeMonthlyBudget(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(MONTHLY_BUDGET_CHANGED_EVENT, listener);
  return () => window.removeEventListener(MONTHLY_BUDGET_CHANGED_EVENT, listener);
}

/**
 * 저장된 월간 상한을 해석한다.
 * - undefined: 저장값 없음 또는 잘못된 값 → 기본값 사용
 * - null: 사용자가 상한을 해제함
 * - number: 저장된 상한 (원)
 */
export function parseStoredBudget(raw: string | null): number | null | undefined {
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as { limit?: unknown } | null;
    const limit = parsed?.limit;
    if (limit === null) return null;
    if (typeof limit === 'number' && Number.isFinite(limit) && limit >= MONTHLY_BUDGET_MIN_KRW) return Math.round(limit);
    return undefined;
  } catch {
    return undefined;
  }
}
