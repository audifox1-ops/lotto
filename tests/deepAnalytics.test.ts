import { describe, expect, it } from 'vitest';
import {
  analyzeCooccurrence,
  analyzeCrowdDilution,
  analyzeRandomnessDiagnostics,
  analyzeStructuralDeep,
  analyzeWaitingTimes,
  autocorrelation,
  chiSquareUniform,
  comboFeatures,
  crowdForDraw,
  erfc,
  gammaQ,
  gridPosition,
  partnersOf,
  runDeepAnalytics,
  runsTest,
  scoreAntiCrowd,
} from '../lib/lotto/deepAnalytics';
import { makeDraw, parseDelimitedText } from '../lib/lotto/parser';
import { isRollover, lotteryEra, ticketPriceForRound } from '../lib/lotto/constants';
import { randomCombination } from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import type { Draw } from '../lib/lotto/types';

function syntheticDraws(n: number, seed = 7): Draw[] {
  const rng = createRng(seed);
  const out: Draw[] = [];
  for (let i = 0; i < n; i++) {
    const numbers = randomCombination(rng);
    let bonus = 0;
    do {
      bonus = 1 + Math.floor(rng() * 45);
    } while (numbers.includes(bonus));
    out.push(
      makeDraw({
        round: i + 1,
        numbers,
        bonus,
        winAmounts: [2_000_000_000, 50_000_000, 1_500_000, 50_000, 5_000],
        winners: [12, 80, 2000, 40000, 900000],
        totalSales: 100_000_000_000,
      }),
    );
  }
  return out;
}

const DRAWS = syntheticDraws(400);

describe('동반 출현 · 향상도 · FDR', () => {
  const result = analyzeCooccurrence(DRAWS);

  it('총 990쌍을 만들고 기대값은 N·(6/45)·(5/44)와 같다', () => {
    expect(result.pairs).toHaveLength(990);
    const expected = DRAWS.length * (6 / 45) * (5 / 44);
    for (const p of result.pairs) expect(p.expected).toBeCloseTo(expected, 10);
  });

  it('q값은 [0, 1] 범위이며 항상 p값 이상이다', () => {
    for (const p of result.pairs) {
      expect(p.qValue).toBeGreaterThanOrEqual(0);
      expect(p.qValue).toBeLessThanOrEqual(1);
      expect(p.qValue).toBeGreaterThanOrEqual(p.pValue - 1e-12);
      expect(p.pValue).toBeGreaterThanOrEqual(0);
      expect(p.pValue).toBeLessThanOrEqual(1);
    }
  });

  it('관측 쌍 총합은 회차당 15쌍과 같다', () => {
    const total = result.pairs.reduce((acc, p) => acc + p.observed, 0);
    expect(total).toBe(DRAWS.length * 15);
  });

  it('Top 과 Bottom 향상도 목록은 각각 20개이고 정렬되어 있다', () => {
    expect(result.topLift).toHaveLength(20);
    expect(result.bottomLift).toHaveLength(20);
    for (let i = 1; i < result.topLift.length; i++) {
      expect(result.topLift[i - 1].lift).toBeGreaterThanOrEqual(result.topLift[i].lift);
    }
  });

  it('특정 번호의 동반 출현 파트너는 각각 10개씩이며 자기 자신을 포함하지 않는다', () => {
    const partners = partnersOf(result, 1);
    expect(partners.mostFrequent).toHaveLength(10);
    expect(partners.rarest).toHaveLength(10);
    for (const p of [...partners.mostFrequent, ...partners.rarest]) expect(p.number).not.toBe(1);
  });

  it('회차가 없으면 빈 결과를 돌려준다', () => {
    const empty = analyzeCooccurrence([]);
    expect(empty.pairs).toHaveLength(0);
  });
});

describe('구조 패턴 · 7×7 좌표', () => {
  it('좌표 경계값: 1번 (0,0), 7번 (0,6), 45번 (6,2)', () => {
    expect(gridPosition(1)).toEqual({ row: 0, col: 0 });
    expect(gridPosition(7)).toEqual({ row: 0, col: 6 });
    expect(gridPosition(45)).toEqual({ row: 6, col: 2 });
  });

  it('1~45 중 가장자리(행 0·6, 열 0·6)에 놓이는 번호는 정확히 20개이다', () => {
    let outer = 0;
    for (let n = 1; n <= 45; n++) {
      const { row, col } = gridPosition(n);
      if (row === 0 || row === 6 || col === 0 || col === 6) outer += 1;
    }
    expect(outer).toBe(20);
  });

  it('이월수 분포 합은 회차 전이 수(N−1)와 같고 기대 평균은 0.8이다', () => {
    const s = analyzeStructuralDeep(DRAWS);
    const total = s.carryover.dist.reduce((a, b) => a + b, 0);
    expect(total).toBe(DRAWS.length - 1);
    expect(s.carryover.expectedMean).toBeCloseTo(0.8, 10);
    expect(s.carryover.recent.length).toBeLessThanOrEqual(20);
  });

  it('소수·3의 배수·이웃수 분포도 회차 수와 일치한다', () => {
    const s = analyzeStructuralDeep(DRAWS);
    expect(s.primes.dist.reduce((a, b) => a + b, 0)).toBe(DRAWS.length);
    expect(s.multiplesOf3.dist.reduce((a, b) => a + b, 0)).toBe(DRAWS.length);
    expect(s.neighbor.dist.reduce((a, b) => a + b, 0)).toBe(DRAWS.length - 1);
  });

  it('7×7 격자 비율 합은 1에 가깝고, 외곽 기대 비율은 20/45이다', () => {
    const g = analyzeStructuralDeep(DRAWS).geometry;
    const total = g.grid.flat().reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 9);
    expect(g.expectedOuterShare).toBeCloseTo(20 / 45, 12);
    expect(g.outerShare).toBeGreaterThan(0);
    expect(g.outerShare).toBeLessThan(1);
    for (const row of g.grid) expect(row).toHaveLength(7);
  });
});

describe('무작위성 검정', () => {
  it('정규화 상측 감마 함수: Q(1, x) = e^(−x)', () => {
    expect(gammaQ(1, 1)).toBeCloseTo(Math.exp(-1), 9);
    expect(gammaQ(1, 2)).toBeCloseTo(Math.exp(-2), 9);
    expect(gammaQ(1, 0)).toBe(1);
  });

  it('erfc 기본값: erfc(0) = 1, erfc(1) ≈ 0.1573', () => {
    expect(erfc(0)).toBeCloseTo(1, 6);
    expect(erfc(1)).toBeCloseTo(0.1573, 3);
  });

  it('균등 데이터는 χ² = 0, p ≈ 1', () => {
    const r = chiSquareUniform(new Array(45).fill(100));
    expect(r.statistic).toBe(0);
    expect(r.df).toBe(44);
    expect(r.pValue).toBeCloseTo(1, 9);
  });

  it('극단 편향 데이터는 p < 0.001', () => {
    const counts = new Array(45).fill(10);
    counts[0] = 2000;
    const r = chiSquareUniform(counts);
    expect(r.pValue).toBeLessThan(0.001);
    expect(r.verdict).toContain('유의');
  });

  it('기하 분포 생존 확률은 (1 − 6/45)^gap 과 같고 등급이 올바르다', () => {
    const { rows } = analyzeWaitingTimes(DRAWS);
    expect(rows).toHaveLength(45);
    for (const row of rows) {
      expect(row.survival).toBeCloseTo((1 - 6 / 45) ** row.gap, 12);
      if (row.survival <= 0.05) expect(row.grade).toBe('희귀(상위 5%)');
      else if (row.survival <= 0.15) expect(row.grade).toBe('주의(상위 15%)');
      else expect(row.grade).toBe('정상');
    }
  });

  it('ACF 는 Lag 1~10 을 모두 내고 값은 [-1, 1] 안에 있다', () => {
    const s = autocorrelation(DRAWS.map((d) => d.numbers.reduce((a, b) => a + b, 0)), 10);
    expect(s).toHaveLength(10);
    for (const p of s) {
      expect(p.r).toBeGreaterThanOrEqual(-1);
      expect(p.r).toBeLessThanOrEqual(1);
      expect(p.bound).toBeCloseTo(1.96 / Math.sqrt(DRAWS.length), 12);
    }
  });

  it('런 검정: 교대로 바뀌는 시계열은 런 수가 많아 p값이 작고, 한쪽으로 몰린 시계열도 p값이 작다', () => {
    const alternating = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 1 : 10));
    const blocks = Array.from({ length: 100 }, (_, i) => (i < 50 ? 1 : 10));
    expect(runsTest(alternating).runs).toBe(100);
    expect(runsTest(alternating).pValue).toBeLessThan(0.001);
    expect(runsTest(blocks).runs).toBe(2);
    expect(runsTest(blocks).pValue).toBeLessThan(0.001);
  });

  it('진단 전체 결과는 χ² 와 세 시계열을 모두 담는다', () => {
    const r = analyzeRandomnessDiagnostics(DRAWS);
    expect(r.chiSquare.df).toBe(44);
    expect(r.series.sum.acf).toHaveLength(10);
    expect(r.series.odd.runs.pValue).toBeGreaterThanOrEqual(0);
    expect(r.series.high.runs.pValue).toBeLessThanOrEqual(1);
  });
});

describe('인기 편중 · 제도 구간 · 자동·수동', () => {
  it('87회차는 2,000원, 88회차부터 1,000원으로 분기한다', () => {
    expect(ticketPriceForRound(87)).toBe(2000);
    expect(ticketPriceForRound(88)).toBe(1000);
    expect(lotteryEra(87)).toBe('1~87');
    expect(lotteryEra(88)).toBe('88~400');
    expect(lotteryEra(401)).toBe('401~');
  });

  it('1등 당첨자가 0명이면 이월 회차로 판별하고 편중 지수에서 제외한다', () => {
    const rollover = makeDraw({
      round: 500,
      numbers: [1, 2, 3, 4, 5, 6],
      bonus: 7,
      winners: [0, 10, 100, 1000, 10000],
      totalSales: 100_000_000_000,
    });
    expect(isRollover(rollover)).toBe(true);
    const c = crowdForDraw(rollover);
    expect(c).not.toBeNull();
    expect(c!.crowdIndex1st).toBeNull();
    expect(c!.crowdIndex3rd).toBeNull();
  });

  it('1등 당첨자 값이 없으면(미상) 편중 지수를 계산하지 않는다', () => {
    const unknown = makeDraw({ round: 600, numbers: [1, 2, 3, 4, 5, 6], bonus: 7, winners: [null, null, null, null, null], totalSales: 1e11 });
    expect(crowdForDraw(unknown)).toBeNull();
  });

  it('편중 지수는 실제 당첨자 ÷ 기대 당첨자 이며 88회차 이후는 1,000원 기준이다', () => {
    const d = makeDraw({ round: 1000, numbers: [1, 2, 3, 4, 5, 6], bonus: 7, winners: [16, 0, 0, 0, 0], totalSales: 1_000_000_000 });
    const c = crowdForDraw(d)!;
    const ticketsSold = 1_000_000_000 / 1000;
    expect(c.ticketsSold).toBe(ticketsSold);
    expect(c.crowdIndex1st).toBeCloseTo(16 / (ticketsSold / 8145060), 9);
  });

  it('시기 필터가 88회차 이전을 제외한다', () => {
    const r = analyzeCrowdDilution(DRAWS, 'since88');
    expect(r.rows.every((row) => row.round >= 88)).toBe(true);
  });

  it('자동·수동 기록이 없으면 교차 분석은 비활성(available=false)이다', () => {
    const r = analyzeCrowdDilution(DRAWS, 'all');
    expect(r.manual.available).toBe(false);
    expect(r.manual.manualHeavy.count).toBe(0);
  });

  it('자동·수동 기록이 있으면 수동 편중 회차를 분리한다', () => {
    const draws = DRAWS.map((d) => ({ ...d, manualWinners: 10, autoWinners: 2, semiAutoWinners: 0 }));
    const r = analyzeCrowdDilution(draws, 'all');
    expect(r.manual.available).toBe(true);
    expect(r.manual.withData).toBe(draws.length);
    expect(r.manual.manualHeavy.count).toBe(draws.length);
    expect(r.manual.autoHeavy.count).toBe(0);
  });

  it('조합 특성: 생일 번호·AC·연번·5의 배수를 계산한다', () => {
    const f = comboFeatures([1, 2, 3, 5, 10, 20]);
    expect(f.birthday).toBe(6);
    expect(f.consecutive).toBe(2);
    expect(f.fives).toBe(3);
  });
});

describe('Anti-Crowd 점수', () => {
  it('점수는 0~100 범위이고 사유 목록을 돌려준다', () => {
    const s = scoreAntiCrowd([1, 2, 3, 4, 5, 6]);
    expect(s.score).toBeGreaterThanOrEqual(0);
    expect(s.score).toBeLessThanOrEqual(100);
    expect(s.reasons.length).toBeGreaterThan(0);
  });

  it('흔한 패턴(1~6 연속)은 고르게 퍼진 조합보다 점수가 낮다 (변별력)', () => {
    const clustered = scoreAntiCrowd([1, 2, 3, 4, 5, 6]).score;
    const spread = scoreAntiCrowd([4, 13, 21, 30, 38, 44]).score;
    expect(clustered).toBeLessThan(spread);
    expect(clustered).toBeLessThan(70);
  });

  it('직전 회차와 3개 이상 겹치면 감점된다', () => {
    const base = [4, 13, 21, 30, 38, 44];
    const without = scoreAntiCrowd(base, [1, 2, 3, 40, 41, 42]).score;
    const withOverlap = scoreAntiCrowd(base, [4, 13, 21, 40, 41, 42]).score;
    expect(withOverlap).toBeLessThan(without);
  });
});

describe('통합 실행 성능', () => {
  it('1,253회차 전체 심화 분석은 중앙값 150ms 이하', () => {
    const big = syntheticDraws(1253, 42);
    runDeepAnalytics(big); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      runDeepAnalytics(big);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(150);
  });
});

describe('파서: 배출 방식 열', () => {
  it('배출 방식 열이 있으면 값을 읽고, 없으면 필드를 만들지 않는다', () => {
    const withCols = parseDelimitedText(
      'drwNo\tdrwtNo1\tdrwtNo2\tdrwtNo3\tdrwtNo4\tdrwtNo5\tdrwtNo6\tbnusNo\tautoWinners\tmanualWinners\tsemiAutoWinners\n' +
        '10\t1\t2\t3\t4\t5\t6\t7\t8\t3\t1',
      'test.tsv',
    );
    const d = withCols.draws[0];
    expect(d.autoWinners).toBe(8);
    expect(d.manualWinners).toBe(3);
    expect(d.semiAutoWinners).toBe(1);

    const without = parseDelimitedText('drwNo\tdrwtNo1\tdrwtNo2\tdrwtNo3\tdrwtNo4\tdrwtNo5\tdrwtNo6\tbnusNo\n10\t1\t2\t3\t4\t5\t6\t7', 't.tsv');
    expect('autoWinners' in without.draws[0]).toBe(false);
  });

  it('한글 별칭(자동·수동·반자동)도 인식한다', () => {
    const r = parseDelimitedText(
      '회차\tn1\tn2\tn3\tn4\tn5\tn6\tbonus\t자동\t수동\t반자동\n10\t1\t2\t3\t4\t5\t6\t7\t8\t3\t1',
      't.tsv',
    );
    expect(r.draws[0].autoWinners).toBe(8);
    expect(r.draws[0].semiAutoWinners).toBe(1);
  });
});
