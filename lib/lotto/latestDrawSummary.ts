/**
 * 최신 회차 당첨 요약(LatestDrawHero)의 순수 계산 로직. 화면과 분리해 단위 테스트할 수 있게 둔다.
 *
 * - 자동·수동·반자동 비율은 소수 첫째 자리까지 보여 주며, 반올림 뒤에도 합이 정확히 100.0% 가 되도록
 *   최대 잉여법(largest remainder)으로 나눈다.
 * - 세부 집계가 없으면(자동·수동 필드가 비어 있으면) 0%로 오표시하지 않고 hasWinTypeBreakdown=false 로 둔다.
 */

import type { Draw } from './types';
import { calculateLotteryNetPayout, type NetPayout } from './tax';

/** 1인당 당첨금 세후 계산에 쓰는 구입 금액(원) */
const TICKET_COST_KRW = 1000;

export type WinTypeKey = 'auto' | 'manual' | 'semi';

export const WIN_TYPE_LABEL: Record<WinTypeKey, string> = { auto: '자동', manual: '수동', semi: '반자동' };

export interface WinTypeShare {
  key: WinTypeKey;
  label: string;
  count: number;
  /** 0~100, 소수 첫째 자리까지. 모든 항목의 합은 정확히 100.0 이다. */
  percent: number;
}

export interface HistoricalWinTypeAverage {
  autoPercent: number;
  manualPercent: number;
  semiPercent: number;
  /** 평균에 쓴 회차 수 (세부 집계가 있는 회차만) */
  rounds: number;
}

export interface LatestDrawSummary {
  round: number;
  date: string | null;
  numbers: number[];
  bonus: number;
  /** 1등 1인당 세전 당첨금. 데이터가 없으면 null */
  firstPrizeGross: number | null;
  /** 1등 1인당 세후 추정 (참고용). 세전 금액이 없으면 null */
  firstPrizeNet: NetPayout | null;
  firstWinners: number | null;
  totalSales: number | null;
  /** 자동·수동 집계가 모두 있고 당첨자 합계가 1명 이상일 때만 true */
  hasWinTypeBreakdown: boolean;
  /** hasWinTypeBreakdown 이 false 이면 빈 배열 */
  winTypes: WinTypeShare[];
  /** 세부 집계가 있는 역대 회차의 가중 평균 비율. 집계 회차가 없으면 null */
  historicalAverage: HistoricalWinTypeAverage | null;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** 합이 1000(=100.0%)이 되도록 천분율을 나눈다. 최대 잉여법이라 반올림 오차가 한 자리에 몰리지 않는다. */
export function splitTenths(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((c) => (c * 1000) / total);
  const base = exact.map((e) => Math.floor(e));
  const rest = 1000 - base.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, remainder: e - base[i] }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (let k = 0; k < rest; k++) base[order[k].i] += 1;
  return base;
}

/** 자동·수동·반자동 건수. 반자동이 비어 있으면 0명으로 센다 (자동·수동 둘 다 있어야 세부 집계로 인정한다). */
function winTypeCounts(d: Draw): { auto: number; manual: number; semi: number; total: number } | null {
  if (!isCount(d.autoWinners) || !isCount(d.manualWinners)) return null;
  const semi = isCount(d.semiAutoWinners) ? d.semiAutoWinners : 0;
  const total = d.autoWinners + d.manualWinners + semi;
  if (total <= 0) return null;
  return { auto: d.autoWinners, manual: d.manualWinners, semi, total };
}

/** 1등 1인당 세전 당첨금 (원). 없거나 0 이하면 null. */
function firstPrizeOf(d: Draw): number | null {
  const v = d.winAmounts?.[0];
  return isCount(v) && v > 0 ? Math.floor(v) : null;
}

/** 역대 세부 집계 회차를 건수 기준으로 합산해 평균 비율을 낸다. 집계가 없으면 null. */
function historicalAverageOf(draws: Draw[]): HistoricalWinTypeAverage | null {
  let auto = 0;
  let manual = 0;
  let semi = 0;
  let rounds = 0;
  for (const d of draws) {
    const c = winTypeCounts(d);
    if (!c) continue;
    auto += c.auto;
    manual += c.manual;
    semi += c.semi;
    rounds += 1;
  }
  if (rounds === 0) return null;
  const [a, m, s] = splitTenths([auto, manual, semi]);
  return { autoPercent: a / 10, manualPercent: m / 10, semiPercent: s / 10, rounds };
}

/**
 * 최신 회차(round 가 가장 큰 회차) 요약을 만든다. 데이터가 없으면 null.
 * draws 는 회차 순서와 무관하게 받는다.
 */
export function buildLatestDrawSummary(draws: Draw[]): LatestDrawSummary | null {
  if (draws.length === 0) return null;
  const latest = draws.reduce((best, d) => (d.round > best.round ? d : best));

  const gross = firstPrizeOf(latest);
  const firstPrizeNet = gross !== null ? calculateLotteryNetPayout(gross, TICKET_COST_KRW) : null;

  const counts = winTypeCounts(latest);
  let winTypes: WinTypeShare[] = [];
  if (counts) {
    const tenths = splitTenths([counts.auto, counts.manual, counts.semi]);
    const keys: WinTypeKey[] = ['auto', 'manual', 'semi'];
    const values = [counts.auto, counts.manual, counts.semi];
    winTypes = keys.map((key, i) => ({
      key,
      label: WIN_TYPE_LABEL[key],
      count: values[i],
      percent: tenths[i] / 10,
    }));
  }

  return {
    round: latest.round,
    date: latest.date,
    numbers: [...latest.numbers].sort((a, b) => a - b),
    bonus: latest.bonus,
    firstPrizeGross: gross,
    firstPrizeNet,
    firstWinners: isCount(latest.winners?.[0]) ? latest.winners[0] : null,
    totalSales: isCount(latest.totalSales) && latest.totalSales > 0 ? latest.totalSales : null,
    hasWinTypeBreakdown: counts !== null,
    winTypes,
    historicalAverage: historicalAverageOf(draws),
  };
}

/** 큰 금액을 한국어 축약 표기로 바꾼다. 예: 1,640,000,000 → "16.4억 원", 20,000,000 → "2000만 원" */
export function formatKrwShort(won: number): string {
  if (won >= 100_000_000) return `${(won / 100_000_000).toFixed(1)}억 원`;
  if (won >= 10_000) return `${Math.round(won / 10_000).toLocaleString('ko-KR')}만 원`;
  return `${won.toLocaleString('ko-KR')}원`;
}
