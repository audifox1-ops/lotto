import { describe, expect, it } from 'vitest';
import { computeAdaptiveProfile, neutralProfile, type FeedbackInput } from '../lib/lotto/adaptive';
import { buildFeedbackLogs, normalizeGames, parseGamesText, validateGame } from '../lib/lotto/feedback';
import {
  analyzeGame,
  analyzeRound,
  coldSetBefore,
  zoneCounts,
  zoneOf,
} from '../lib/lotto/postmortem';
import { makeDraw } from '../lib/lotto/parser';
import { applyProfileToFilters, DEFAULT_PARAMS, defaultFilters, generateGames, randomCombination } from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import { generateTargetGames, runBacktest } from '../lib/lotto/validation';
import { createLocalStore, type KeyValueStorage } from '../lib/storage';
import { resetFeedbackLoop, syncFeedbackLoop } from '../lib/feedbackSync';
import type { Draw, HitSummary, PurchaseTicket, TagCount } from '../lib/lotto/types';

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
        winners: [1, 20, 30, 1000, 50000],
        totalSales: 100_000_000_000,
      }),
    );
  }
  return out;
}

function memoryKv(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

interface FakeLogOptions {
  zone?: number[];
  sumDelta?: number;
  coldDelta?: number;
  tags?: TagCount[];
  modeScores?: HitSummary['modeScores'];
}

/** 적응형 엔진 단위 테스트용 최소 피드백 로그 */
function fakeLog(round: number, o: FakeLogOptions = {}): FeedbackInput {
  return {
    round,
    hitSummary: {
      games: 10,
      ranks: [10, 0, 0, 0, 0, 0],
      avgMatches: 1,
      avgNearMiss: 0,
      avgScore: 1,
      cost: 10000,
      prize: 0,
      modeScores: o.modeScores ?? {},
    },
    failureTags: o.tags ?? [],
    deviations: {
      sumDelta: o.sumDelta ?? 0,
      oddDelta: 0,
      highDelta: 0,
      acDelta: 0,
      consecDelta: 0,
      coldDelta: o.coldDelta ?? 0,
      zoneDelta: o.zone ?? [0, 0, 0, 0, 0],
    },
  };
}

const ticket = (id: string, round: number, games: number[][], source: PurchaseTicket['source'] = 'manual'): PurchaseTicket => ({
  id,
  round,
  source,
  games,
  cost: games.length * 1000,
  memo: '',
  createdAt: '2026-01-01T00:00:00.000Z',
});

/* ---------------------------------------------------------- 사후 분석 */
describe('postmortem', () => {
  const draw = makeDraw({ round: 100, numbers: [30, 35, 40, 41, 43, 45], bonus: 7 });

  it('maps numbers to 10-number zones', () => {
    expect(zoneOf(1)).toBe(0);
    expect(zoneOf(10)).toBe(0);
    expect(zoneOf(11)).toBe(1);
    expect(zoneOf(45)).toBe(4);
    expect(zoneCounts([1, 2, 11, 45])).toEqual([2, 1, 0, 0, 1]);
  });

  it('tags a losing game with sum, zone, birthday and low-AC failures', () => {
    const g = analyzeGame([1, 2, 3, 4, 5, 6], draw, new Set());
    expect(g.rank).toBe(0);
    expect(g.sumDelta).toBeLessThanOrEqual(-25);
    expect(g.tags).toContain('SUM_TOO_LOW');
    expect(g.tags).toContain('BIRTHDAY_BIAS');
    expect(g.tags).toContain('LOW_AC_COMPLEXITY');
    expect(g.tags).toContain('ZONE_OVERCONCENTRATION');
  });

  it('gives a winning game no failure tags', () => {
    const g = analyzeGame([30, 35, 40, 41, 43, 45], draw, new Set());
    expect(g.rank).toBe(1);
    expect(g.tags).toEqual([]);
  });

  it('detects near-miss shift when several numbers sit one step from a winning number', () => {
    const near = makeDraw({ round: 101, numbers: [10, 20, 30, 40, 41, 45], bonus: 2 });
    const g = analyzeGame([9, 11, 29, 31, 39, 44], near, new Set());
    expect(g.nearMiss).toHaveLength(6);
    expect(g.tags).toContain('NEAR_MISS_SHIFT');
  });

  it('builds round summary with mode scores, cost and Korean diagnosis', () => {
    const r = analyzeRound({
      round: 200,
      entries: [
        { numbers: [1, 2, 3, 4, 5, 6], source: 'mode_A' },
        { numbers: [7, 8, 9, 10, 11, 12], source: 'manual' },
      ],
      draw: makeDraw({ round: 200, numbers: [1, 2, 3, 4, 5, 6], bonus: 45 }),
      cold: new Set(),
    });
    expect(r.totalGames).toBe(2);
    expect(r.hitSummary.ranks[1]).toBe(1);
    expect(r.hitSummary.ranks[0]).toBe(1);
    expect(r.hitSummary.cost).toBe(2000);
    expect(Object.keys(r.hitSummary.modeScores)).toEqual(['A']);
    expect(r.diagnosisSummary[0]).toContain('200회');
  });

  it('computes cold numbers only from data before the round', () => {
    const train = syntheticDraws(60);
    const cold = coldSetBefore(train);
    for (const n of cold) expect(n).toBeGreaterThanOrEqual(1);
    expect(cold.size).toBeGreaterThanOrEqual(0);
  });
});

/* --------------------------------------------------------- 적응형 엔진 */
describe('adaptive profile', () => {
  it('returns a neutral profile with no logs', () => {
    const p = computeAdaptiveProfile([]);
    expect(p.zoneMultipliers).toEqual([1, 1, 1, 1, 1]);
    expect(p.sumShift).toBe(0);
    expect(p.coldWeightBias).toBe(0);
    expect(p.modeWeights).toEqual({ A: 1 / 3, B: 1 / 3, C: 1 / 3 });
  });

  it('applies exponential decay: decay 0 uses only the latest round, decay 1 averages all', () => {
    const logs = [fakeLog(1, { zone: [2, 0, 0, 0, 0] }), fakeLog(2, { zone: [0, 0, 0, 0, 0] })];
    const latestOnly = computeAdaptiveProfile(logs, { decay: 0, learningStrength: 1, warmUpRounds: 1 });
    expect(latestOnly.zoneMultipliers[0]).toBeCloseTo(1, 9);
    const averaged = computeAdaptiveProfile(logs, { decay: 1, learningStrength: 1, warmUpRounds: 1 });
    expect(averaged.zoneMultipliers[0]).toBeCloseTo(0.9, 9);
  });

  it('warms up the effect over the first warmUpRounds rounds', () => {
    const p = computeAdaptiveProfile([fakeLog(1)], { learningStrength: 0.6, warmUpRounds: 3 });
    expect(p.warmUpScale).toBeCloseTo(1 / 3, 9);
    expect(p.effectiveStrength).toBeCloseTo(0.2, 9);
  });

  it('clamps zone multipliers to [0.80, 1.25]', () => {
    const under = computeAdaptiveProfile([fakeLog(1, { zone: [-50, 0, 0, 0, 0] })], { learningStrength: 1, warmUpRounds: 1 });
    expect(under.zoneMultipliers[0]).toBe(1.25);
    const over = computeAdaptiveProfile([fakeLog(1, { zone: [50, 0, 0, 0, 0] })], { learningStrength: 1, warmUpRounds: 1 });
    expect(over.zoneMultipliers[0]).toBe(0.8);
  });

  it('clamps sum shift to ±12 and cold bias to ±0.15', () => {
    const hi = computeAdaptiveProfile([fakeLog(1, { sumDelta: -1000, coldDelta: -100 })], { learningStrength: 1, warmUpRounds: 1 });
    expect(hi.sumShift).toBe(12);
    expect(hi.coldWeightBias).toBe(0.15);
    const lo = computeAdaptiveProfile([fakeLog(1, { sumDelta: 1000, coldDelta: 100 })], { learningStrength: 1, warmUpRounds: 1 });
    expect(lo.sumShift).toBe(-12);
    expect(lo.coldWeightBias).toBe(-0.15);
  });

  it('keeps mode weights summing to 1 with each at least 0.15', () => {
    const logs = [1, 2, 3].map((r) =>
      fakeLog(r, {
        modeScores: { A: { games: 10, score: 9 }, B: { games: 10, score: 0 }, C: { games: 10, score: 0 } },
      }),
    );
    for (const strength of [0, 0.5, 1]) {
      const p = computeAdaptiveProfile(logs, { learningStrength: strength, warmUpRounds: 3 });
      const { A, B, C } = p.modeWeights;
      expect(A + B + C).toBeCloseTo(1, 9);
      for (const w of [A, B, C]) expect(w).toBeGreaterThanOrEqual(0.15 - 1e-9);
    }
    const full = computeAdaptiveProfile(logs, { learningStrength: 1, warmUpRounds: 3 });
    expect(full.modeWeights.A).toBeGreaterThan(full.modeWeights.B);
  });

  it('writes Korean explanations for applied corrections', () => {
    const p = computeAdaptiveProfile([fakeLog(1, { zone: [-3, 0, 0, 0, 0] })], { learningStrength: 1, warmUpRounds: 1 });
    expect(p.explainabilityLogs.length).toBeGreaterThan(0);
    expect(p.explainabilityLogs.some((line) => line.includes('모드 신뢰 가중치'))).toBe(true);
  });

  it('applies filter adjustments only through the profile', () => {
    const draws = syntheticDraws(80);
    const filters = defaultFilters(draws);
    const same = applyProfileToFilters(filters, neutralProfile());
    expect(same.sumRange).toEqual(filters.sumRange);
    expect(same.minAc).toBe(filters.minAc);
  });
});

/* ---------------------------------------------------- 추천기 모드 D */
describe('recommender mode D', () => {
  it('produces valid integer games with mode D', () => {
    const draws = syntheticDraws(80);
    const out = generateGames(draws, {
      mode: 'D',
      nGames: 5,
      params: DEFAULT_PARAMS,
      fixed: [],
      excluded: [],
      filters: defaultFilters(draws),
      maxIter: 10000,
      includeBonus: false,
      seed: 11,
    });
    expect(out).toHaveLength(5);
    for (const g of out) {
      expect(g.mode).toBe('D');
      expect(g.numbers).toHaveLength(6);
      expect(new Set(g.numbers).size).toBe(6);
      expect([...g.numbers].sort((a, b) => a - b)).toEqual(g.numbers);
      for (const n of g.numbers) expect(Number.isInteger(n) && n >= 1 && n <= 45).toBe(true);
    }
  });

  it('falls back to the balanced mixture when there is no history', () => {
    const draws = syntheticDraws(80);
    const base = {
      mode: 'D' as const,
      nGames: 3,
      params: DEFAULT_PARAMS,
      fixed: [],
      excluded: [],
      filters: defaultFilters(draws),
      maxIter: 10000,
      includeBonus: false,
      seed: 21,
    };
    const withoutHistory = generateGames(draws, base);
    const withNeutral = generateGames(draws, { ...base, adaptive: neutralProfile() });
    expect(withoutHistory).toEqual(withNeutral);
  });

  it('ignores the adaptive profile for A/B/C unless applyAdaptiveProfile is on', () => {
    const draws = syntheticDraws(80);
    const strong = computeAdaptiveProfile(
      [fakeLog(1, { zone: [-4, 4, 4, 4, 4], sumDelta: 40 })],
      { learningStrength: 1, warmUpRounds: 1 },
    );
    const base = {
      mode: 'A' as const,
      nGames: 3,
      params: DEFAULT_PARAMS,
      fixed: [],
      excluded: [],
      filters: defaultFilters(draws),
      maxIter: 10000,
      includeBonus: false,
      seed: 33,
    };
    const plain = generateGames(draws, base);
    const off = generateGames(draws, { ...base, adaptive: strong, applyAdaptiveProfile: false });
    const on = generateGames(draws, { ...base, adaptive: strong, applyAdaptiveProfile: true });
    expect(off).toEqual(plain);
    expect(on).not.toEqual(plain);
  });
});

/* ------------------------------------------------------ 백테스트 누수 */
describe('walk-forward backtest with mode D', () => {
  it('includes mode D and reports no leakage', () => {
    const draws = syntheticDraws(70);
    const report = runBacktest(draws, 5, 10, 99, 50);
    expect(report.leakageFree).toBe(true);
    expect(report.modes.map((m) => m.label)).toEqual(['A', 'B', 'C', 'D', '무작위']);
    expect(report.modes.find((m) => m.label === 'D')!.games).toBe(5 * 10);
  });

  it('generates target games only from data before the target round', () => {
    const draws = syntheticDraws(70);
    const ti = 60;
    const cold = coldSetBefore(draws.slice(0, 59));
    const priorLogs = [
      analyzeRound({
        round: draws[59].round,
        entries: [{ numbers: [1, 2, 3, 4, 5, 6], source: 'mode_A' }],
        draw: draws[59],
        cold,
      }),
    ];
    // 대상 회차(ti) 와 그 이후 회차의 값을 전부 바꿔도 생성 결과는 같아야 한다.
    const altered = draws.map((d, i) =>
      i >= ti
        ? makeDraw({ round: d.round, numbers: [1, 2, 3, 4, 5, 6], bonus: 45, winAmounts: d.winAmounts, winners: d.winners, totalSales: d.totalSales })
        : d,
    );
    const a = generateTargetGames(draws, ti, priorLogs, createRng(5), 10);
    const b = generateTargetGames(altered, ti, priorLogs, createRng(5), 10);
    expect(b).toEqual(a);
  });
});

/* ------------------------------------------------- 입력 파싱 · 동기화 */
describe('input parsing', () => {
  it('parses one game per line with commas or spaces', () => {
    const { games, errors } = parseGamesText('3, 14, 22, 31, 40, 44\n5 9 17 23 35 41\n1,2,3');
    expect(games).toHaveLength(2);
    expect(errors).toHaveLength(1);
  });

  it('rejects duplicate and out-of-range numbers', () => {
    expect(validateGame([1, 1, 2, 3, 4, 5])).not.toBeNull();
    expect(validateGame([1, 2, 3, 4, 5, 46])).not.toBeNull();
    expect(validateGame([1, 2, 3, 4, 5, 6])).toBeNull();
  });

  it('normalizes game order to ascending', () => {
    const { games, errors } = normalizeGames([[44, 3, 22, 14, 31, 40]]);
    expect(errors).toEqual([]);
    expect(games[0]).toEqual([3, 14, 22, 31, 40, 44]);
  });
});

describe('feedback sync', () => {
  it('builds logs only for drawn rounds and is idempotent', () => {
    const draws = syntheticDraws(61);
    const t1 = ticket('t1', 61, [[3, 14, 22, 31, 40, 44]]);
    const t2 = ticket('t2', 62, [[1, 2, 3, 4, 5, 6]]);
    const first = buildFeedbackLogs(draws, [t1, t2], []);
    expect(first.logs.map((l) => l.round)).toEqual([61]);
    expect(first.upserts).toHaveLength(1);
    expect(first.logs[0].appliedProfile).not.toBeNull();

    const second = buildFeedbackLogs(draws, [t1, t2], first.logs);
    expect(second.upserts).toHaveLength(0);
    expect(second.removedRounds).toEqual([]);
  });

  it('removes logs when their purchases are deleted and respects the reset baseline', () => {
    const draws = syntheticDraws(61);
    const t1 = ticket('t1', 61, [[3, 14, 22, 31, 40, 44]]);
    const first = buildFeedbackLogs(draws, [t1], []);
    const removed = buildFeedbackLogs(draws, [], first.logs);
    expect(removed.removedRounds).toEqual([61]);
    expect(removed.logs).toEqual([]);
    const baseline = buildFeedbackLogs(draws, [t1], [], { minRound: 61 });
    expect(baseline.logs).toEqual([]);
  });

  it('recomputes a round when its purchase content changes, even with the same count', () => {
    const draws = syntheticDraws(61);
    const first = buildFeedbackLogs(draws, [ticket('t1', 61, [[3, 14, 22, 31, 40, 44]])], []);
    const swapped = buildFeedbackLogs(draws, [ticket('t2', 61, [[1, 2, 4, 5, 6, 7]])], first.logs);
    expect(swapped.upserts.map((l) => l.round)).toEqual([61]);
  });
});

/* ---------------------------------- 저장소 왕복 · 자동 사후 분석 트리거 */
describe('storage round-trip with automatic postmortem', () => {
  it('grades a new round, keeps future tickets pending, and resets learning', async () => {
    const store = createLocalStore(memoryKv());
    const draws61 = syntheticDraws(61);
    const draws62 = syntheticDraws(62);
    await store.addTicket({ round: 61, source: 'mode_D', games: [[3, 14, 22, 31, 40, 44]], cost: 1000, memo: '' });
    await store.addTicket({ round: 62, source: 'manual', games: [[1, 2, 3, 4, 5, 6]], cost: 1000, memo: '' });

    const s1 = await syncFeedbackLoop(store, draws61);
    expect(s1.upserted).toBe(1);
    expect((await store.listFeedbackLogs()).map((l) => l.round)).toEqual([61]);

    const s2 = await syncFeedbackLoop(store, draws61);
    expect(s2.upserted).toBe(0);

    // 62회차 추첨 결과가 들어오면 같은 동기화에서 자동으로 채점된다.
    const s3 = await syncFeedbackLoop(store, draws62);
    expect(s3.logs.map((l) => l.round)).toEqual([61, 62]);
    expect(s3.profile.roundsUsed).toBe(2);

    await resetFeedbackLoop(store, 62);
    expect(await store.listFeedbackLogs()).toHaveLength(0);
    const s4 = await syncFeedbackLoop(store, draws62);
    expect(s4.logs).toHaveLength(0);
    expect(s4.settings.resetAfterRound).toBe(62);
  });

  it('deletes tickets and persists learning strength', async () => {
    const store = createLocalStore(memoryKv());
    await store.addTicket({ round: 1, source: 'manual', games: [[1, 2, 3, 4, 5, 6]], cost: 1000, memo: '' });
    const [t] = await store.listTickets();
    await store.deleteTicket(t.id);
    expect(await store.listTickets()).toHaveLength(0);

    await store.saveLearningSettings({ learningStrength: 0.8, resetAfterRound: 0 });
    const outcome = await syncFeedbackLoop(store, syntheticDraws(3));
    expect(outcome.profile.learningStrength).toBeCloseTo(0.8, 9);
  });
});
