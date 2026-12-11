import { describe, expect, it } from 'vitest';
import { buildLatestDrawSummary, formatKrwShort, splitTenths } from '../lib/lotto/latestDrawSummary';
import { calculateLotteryNetPayout } from '../lib/lotto/tax';
import type { Draw } from '../lib/lotto/types';

function draw(round: number, overrides: Partial<Draw> = {}): Draw {
  return {
    round,
    date: `2026-01-${String(round % 28 || 28).padStart(2, '0')}`,
    numbers: [3, 11, 19, 27, 35, 42],
    bonus: 7,
    winAmounts: [1_640_000_000, 50_000, 1_500_000, 50_000, 5_000],
    winners: [14, 80, 1_600, 90_000, 1_500_000],
    totalSales: 111_364_000_000,
    ...overrides,
  };
}

describe('buildLatestDrawSummary: 최신 회차 선택', () => {
  it('데이터가 없으면 null', () => {
    expect(buildLatestDrawSummary([])).toBeNull();
  });

  it('회차 순서와 상관없이 round 가 가장 큰 회차를 고른다', () => {
    const s = buildLatestDrawSummary([draw(1254), draw(1256, { numbers: [1, 2, 3, 4, 5, 6] }), draw(1255)]);
    expect(s?.round).toBe(1256);
    expect(s?.numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(s?.bonus).toBe(7);
  });
});

describe('자동 · 수동 · 반자동 비율', () => {
  it('세 항목이 모두 있으면 비율 합계가 정확히 100.0% 이다 (9:4:1 → 64.3 · 28.6 · 7.1)', () => {
    const s = buildLatestDrawSummary([draw(1255, { autoWinners: 9, manualWinners: 4, semiAutoWinners: 1 })]);
    expect(s?.hasWinTypeBreakdown).toBe(true);
    expect(s?.winTypes.map((t) => t.percent)).toEqual([64.3, 28.6, 7.1]);
    expect(s?.winTypes.map((t) => t.count)).toEqual([9, 4, 1]);
    const total = s!.winTypes.reduce((sum, t) => sum + Math.round(t.percent * 10), 0);
    expect(total).toBe(1000);
  });

  it('여러 입력에서도 반올림 뒤 합이 항상 1000(100.0%)이다', () => {
    const cases: number[][] = [
      [1, 1, 1],
      [2, 2, 2],
      [7, 6, 0],
      [1, 0, 0],
      [13, 1, 1],
      [33, 33, 34],
      [100, 3, 7],
      [5, 9, 11],
    ];
    for (const c of cases) {
      const tenths = splitTenths(c);
      expect(tenths.reduce((a, b) => a + b, 0)).toBe(1000);
      tenths.forEach((t) => expect(t).toBeGreaterThanOrEqual(0));
    }
  });

  it('자동·수동 필드가 비어 있으면 0%로 오표시하지 않고 세부 집계 없음으로 둔다', () => {
    const s = buildLatestDrawSummary([draw(1255, { autoWinners: null, manualWinners: undefined })]);
    expect(s?.hasWinTypeBreakdown).toBe(false);
    expect(s?.winTypes).toEqual([]);
  });

  it('합계가 0명이면 세부 집계로 인정하지 않는다', () => {
    const s = buildLatestDrawSummary([draw(1255, { autoWinners: 0, manualWinners: 0, semiAutoWinners: 0 })]);
    expect(s?.hasWinTypeBreakdown).toBe(false);
  });

  it('반자동 필드가 없으면 0명으로 센다 (자동·수동이 있을 때)', () => {
    const s = buildLatestDrawSummary([draw(1255, { autoWinners: 3, manualWinners: 1 })]);
    expect(s?.hasWinTypeBreakdown).toBe(true);
    expect(s?.winTypes.find((t) => t.key === 'semi')?.count).toBe(0);
    expect(s?.winTypes.map((t) => t.percent)).toEqual([75, 25, 0]);
  });

  it('미집계 회차에서는 역대 집계 회차의 가중 평균을 참고치로 준다', () => {
    const history = [
      draw(1250, { autoWinners: 6, manualWinners: 4, semiAutoWinners: 0 }),
      draw(1251, { autoWinners: 2, manualWinners: 2, semiAutoWinners: 0 }),
      draw(1255, { autoWinners: null, manualWinners: null }),
    ];
    const s = buildLatestDrawSummary(history);
    expect(s?.hasWinTypeBreakdown).toBe(false);
    // 건수 기준 가중 평균: 자동 (6+2)/14 = 57.1%, 수동 (4+2)/14 = 42.9%, 반자동 0%
    expect(s?.historicalAverage).toEqual({ autoPercent: 57.1, manualPercent: 42.9, semiPercent: 0, rounds: 2 });
  });

  it('세부 집계가 전혀 없으면 역대 평균도 null', () => {
    const s = buildLatestDrawSummary([draw(1254), draw(1255)]);
    expect(s?.historicalAverage).toBeNull();
    expect(s?.hasWinTypeBreakdown).toBe(false);
  });
});

describe('1등 당첨금 · 세후 실수령액', () => {
  it('1등 1인당 세전 금액을 세후 계산 모듈과 같은 값으로 연동한다', () => {
    const s = buildLatestDrawSummary([draw(1255)]);
    expect(s?.firstPrizeGross).toBe(1_640_000_000);
    expect(s?.firstPrizeNet).toEqual(calculateLotteryNetPayout(1_640_000_000, 1000));
  });

  it('16.4억 원 당첨은 세후 1,131,800,330원이다 (3억 이하 22%, 초과분 33%, 구입금 1,000원 차감)', () => {
    const s = buildLatestDrawSummary([draw(1255)]);
    expect(s?.firstPrizeNet?.tax).toBe(508_199_670);
    expect(s?.firstPrizeNet?.net).toBe(1_131_800_330);
    expect(s?.firstPrizeNet?.taxable).toBe(true);
  });

  it('200만 원 이하 당첨은 비과세로 세후 금액이 세전과 같다', () => {
    const s = buildLatestDrawSummary([draw(1255, { winAmounts: [2_000_000] })]);
    expect(s?.firstPrizeNet?.taxable).toBe(false);
    expect(s?.firstPrizeNet?.net).toBe(2_000_000);
  });

  it('1등 당첨금이 비어 있으면 세전·세후 모두 null', () => {
    const s = buildLatestDrawSummary([draw(1255, { winAmounts: [null, 50_000] })]);
    expect(s?.firstPrizeGross).toBeNull();
    expect(s?.firstPrizeNet).toBeNull();
  });

  it('1등 인원과 판매액을 그대로 담고, 판매액이 없으면 null', () => {
    const s = buildLatestDrawSummary([draw(1255, { totalSales: null })]);
    expect(s?.firstWinners).toBe(14);
    expect(s?.totalSales).toBeNull();
  });
});

describe('formatKrwShort', () => {
  it('억 · 만 · 원 단위로 줄여 쓴다', () => {
    expect(formatKrwShort(1_640_000_000)).toBe('16.4억 원');
    expect(formatKrwShort(20_000_000)).toBe('2,000만 원');
    expect(formatKrwShort(1234)).toBe('1,234원');
  });
});
