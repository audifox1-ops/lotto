import { describe, expect, it } from 'vitest';
import { acValue, consecutivePairs, frequency, gameMetrics, sumStats } from '../lib/lotto/analytics';
import { gradeNumbers, gradePicks } from '../lib/lotto/grading';
import { makeDraw, mergeDraws, parseDelimitedText, decodeBytes } from '../lib/lotto/parser';
import {
  DEFAULT_PARAMS,
  defaultFilters,
  generateGames,
  LottoConstraintError,
  relaxationLevels,
  transitionMatrix,
  validateConstraints,
} from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import { decodeSharePayload, encodeSharePayload, formatMemo } from '../lib/lotto/share';
import { gamesToRows } from '../lib/lotto/export';
import { createLocalStore, drawToRow, rowToDraw, type KeyValueStorage } from '../lib/storage';
import { assertNoLeakage, checkMarkovIntegrity, runBacktest, walkForwardSplit } from '../lib/lotto/validation';
import { randomCombination } from '../lib/lotto/recommender';
import type { Draw, SavedPick } from '../lib/lotto/types';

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

/* ------------------------------------------------------------------ parser */
describe('parser', () => {
  it('reads utf-8 bytes', () => {
    expect(decodeBytes(new TextEncoder().encode('회차'))).toBe('회차');
  });

  it('sorts numbers, sorts rounds ascending, and drops invalid rows with reasons', () => {
    const csv = [
      'round,date,n1,n2,n3,n4,n5,n6,bonus',
      '2,2002-12-14,30,4,11,2,19,40,7',
      '1,2002-12-07,1,2,3,4,5,6,7',
      '3,2002-12-21,1,2,3,4,5,6,3', // 보너스가 본번호와 중복
      '4,2002-12-28,1,2,3,4,5,50,7', // 범위 초과
    ].join('\n');

    const { draws, report } = parseDelimitedText(csv, 'sample.csv');
    expect(draws.map((d) => d.round)).toEqual([1, 2]);
    expect(draws[1].numbers).toEqual([2, 4, 11, 19, 30, 40]);
    expect(report.sourceRows).toBe(4);
    expect(report.validRows).toBe(2);
  });

  it('merges overrides on top of base draws by round', () => {
    const base = [makeDraw({ round: 1, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 })];
    const override = [makeDraw({ round: 1, numbers: [10, 11, 12, 13, 14, 15], bonus: 16 })];
    const merged = mergeDraws(base, override);
    expect(merged).toHaveLength(1);
    expect(merged[0].numbers).toEqual([10, 11, 12, 13, 14, 15]);
  });
});

/* --------------------------------------------------------------- analytics */
describe('analytics', () => {
  it('AC value is unique pair differences minus 5', () => {
    expect(acValue([1, 2, 3, 4, 5, 6])).toBe(0);
    expect(acValue([1, 2, 4, 8, 16, 32])).toBe(10);
  });

  it('counts consecutive pairs', () => {
    expect(consecutivePairs([1, 2, 3, 10, 20, 21])).toBe(3);
    expect(consecutivePairs([1, 3, 5, 7, 9, 11])).toBe(0);
  });

  it('computes frequency with and without bonus', () => {
    const draws = [makeDraw({ round: 1, numbers: [1, 2, 3, 4, 5, 6], bonus: 45 })];
    const without = frequency(draws, false);
    const withBonus = frequency(draws, true);
    expect(without[0]).toBe(1);
    expect(without[44]).toBe(0);
    expect(withBonus[44]).toBe(1);
  });

  it('gameMetrics reports sum, parity and low/high split', () => {
    const m = gameMetrics([1, 2, 3, 4, 5, 6]);
    expect(m.sum).toBe(21);
    expect(m.odd).toBe(3);
    expect(m.even).toBe(3);
    expect(m.low).toBe(6);
    expect(m.high).toBe(0);
  });

  it('sumStats returns mean and μ±σ bounds', () => {
    const draws = [
      makeDraw({ round: 1, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 }),
      makeDraw({ round: 2, numbers: [40, 41, 42, 43, 44, 45], bonus: 1 }),
    ];
    const s = sumStats(draws);
    expect(s.mean).toBeCloseTo((21 + 255) / 2, 6);
    expect(s.lower).toBeLessThan(s.mean);
    expect(s.upper).toBeGreaterThan(s.mean);
  });
});

/* ------------------------------------------------------------- recommender */
describe('recommender constraints', () => {
  it('detects overlap between fixed and excluded numbers', () => {
    const errors = validateConstraints([7, 14], [14]);
    expect(errors.join(' ')).toContain('고정수와 제외수가 겹칩니다');
  });

  it('rejects more than 5 fixed numbers and out-of-range values', () => {
    expect(validateConstraints([1, 2, 3, 4, 5, 6], []).length).toBeGreaterThan(0);
    expect(validateConstraints([46], []).length).toBeGreaterThan(0);
  });

  it('rejects too many excluded numbers', () => {
    const many = Array.from({ length: 39 }, (_, i) => i + 1);
    expect(validateConstraints([], many).length).toBeGreaterThan(0);
  });

  it('builds default filters from historical sum statistics', () => {
    const draws = syntheticDraws(120);
    const f = defaultFilters(draws);
    expect(f.sumRange).not.toBeNull();
    expect(f.minAc).toBe(7);
    expect(f.maxConsecutive).toBe(2);
  });

  it('relaxation levels run from strictest to none and contain no duplicates', () => {
    const levels = relaxationLevels(defaultFilters(syntheticDraws(60)));
    expect(levels.length).toBeGreaterThanOrEqual(2);
    expect(levels[levels.length - 1].cfg.sumRange).toBeNull();
    const keys = levels.map((l) => JSON.stringify(l.cfg));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('transition matrix rows sum to 1 and have no zero cells (Laplace smoothing)', () => {
    const draws = syntheticDraws(80);
    const matrix = transitionMatrix(draws, 1, 0);
    for (const row of matrix) {
      expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      expect(row.every((p) => p > 0)).toBe(true);
    }
    expect(checkMarkovIntegrity(draws).ok).toBe(true);
  });
});

describe('generateGames', () => {
  const draws = syntheticDraws(150);
  const filters = defaultFilters(draws);

  for (const mode of ['A', 'B', 'C'] as const) {
    it(`mode ${mode} returns valid, unique, sorted games honouring fixed/excluded numbers`, () => {
      const games = generateGames(draws, {
        mode,
        nGames: 5,
        params: DEFAULT_PARAMS,
        fixed: [7],
        excluded: [13, 42],
        filters,
        maxIter: 10_000,
        includeBonus: false,
        seed: 2026,
      });
      expect(games).toHaveLength(5);
      const seen = new Set<string>();
      for (const g of games) {
        expect(g.numbers).toHaveLength(6);
        expect(new Set(g.numbers).size).toBe(6);
        expect([...g.numbers].sort((a, b) => a - b)).toEqual(g.numbers);
        expect(g.numbers.every((n) => n >= 1 && n <= 45)).toBe(true);
        expect(g.numbers).toContain(7);
        expect(g.numbers).not.toContain(13);
        expect(g.numbers).not.toContain(42);
        const key = g.numbers.join('-');
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    });
  }

  it('does not produce a game identical to a previous one within the same run', () => {
    const games = generateGames(draws, {
      mode: 'A',
      nGames: 10,
      params: DEFAULT_PARAMS,
      fixed: [],
      excluded: [],
      filters: { ...filters, maxOverlap: null },
      maxIter: 500,
      includeBonus: false,
      seed: 99,
    });
    expect(new Set(games.map((g) => g.numbers.join('-'))).size).toBe(10);
  });

  it('terminates within max_iter even when the constraints are impossible', () => {
    const games = generateGames(draws, {
      mode: 'B',
      nGames: 2,
      params: DEFAULT_PARAMS,
      fixed: [],
      excluded: [],
      filters: {
        sumRange: [300, 301],
        oddRange: [6, 6],
        lowRange: [0, 0],
        minAc: 15,
        maxConsecutive: 0,
        maxOverlap: null,
      },
      maxIter: 50,
      includeBonus: false,
      seed: 5,
    });
    expect(games).toHaveLength(2);
    // 조건을 만족하지 못하면 위반 목록이 채워져 있어야 한다.
    expect(games.every((g) => g.violations.length > 0 || g.relaxLevel > 0)).toBe(true);
  });

  it('throws a LottoConstraintError for conflicting input', () => {
    expect(() =>
      generateGames(draws, {
        mode: 'A',
        nGames: 1,
        params: DEFAULT_PARAMS,
        fixed: [7],
        excluded: [7],
        filters,
        maxIter: 100,
        includeBonus: false,
      }),
    ).toThrow(LottoConstraintError);
  });
});

/* -------------------------------------------------- grading, share, storage */
describe('grading', () => {
  const winning = { numbers: [1, 2, 3, 4, 5, 6], bonus: 7 };

  it('ranks 1st to 5th and 낙첨 per the 2nd-prize bonus rule', () => {
    expect(gradeNumbers([1, 2, 3, 4, 5, 6], winning).rank).toBe(1);
    expect(gradeNumbers([1, 2, 3, 4, 5, 7], winning).rank).toBe(2);
    expect(gradeNumbers([1, 2, 3, 4, 5, 9], winning).rank).toBe(3);
    expect(gradeNumbers([1, 2, 3, 4, 9, 10], winning).rank).toBe(4);
    expect(gradeNumbers([1, 2, 3, 9, 10, 11], winning).rank).toBe(5);
    expect(gradeNumbers([1, 2, 9, 10, 11, 12], winning).rank).toBe(0);
  });

  it('computes ROI from per-game cost of 1,000 KRW', () => {
    const draw = makeDraw({
      round: 10,
      numbers: [1, 2, 3, 4, 5, 6],
      bonus: 7,
      winAmounts: [null, null, null, null, 5000],
    });
    const pick: SavedPick = {
      id: 'a',
      targetRound: 10,
      mode: 'A',
      numbers: [1, 2, 3, 20, 21, 22],
      memo: '',
      createdAt: '2026-12-10T00:00:00.000Z',
    };
    const pending: SavedPick = { ...pick, id: 'b', targetRound: 11 };
    const { rows, summary } = gradePicks([pick, pending], new Map([[10, draw]]));
    expect(rows[0].grade?.rank).toBe(5);
    expect(rows[1].status).toBe('pending');
    expect(summary.games).toBe(1);
    expect(summary.cost).toBe(1000);
    expect(summary.prize).toBe(5000);
    expect(summary.roiPercent).toBeCloseTo(400, 6);
  });
});

describe('share', () => {
  it('encodes and decodes the shareable query round-trip', () => {
    const query = encodeSharePayload({ round: 1254, mode: 'A', games: [[19, 4, 27, 12, 35, 42]] });
    expect(query).toBe('?r=1254&m=A&g=4-12-19-27-35-42');
    expect(decodeSharePayload(query)).toEqual({ round: 1254, mode: 'A', games: [[4, 12, 19, 27, 35, 42]] });
  });

  it('rejects malformed share links', () => {
    expect(decodeSharePayload('?r=1&m=A&g=1-1-2-3-4-5')).toBeNull();
    expect(decodeSharePayload('?r=abc&m=A&g=1-2-3-4-5-6')).toBeNull();
    expect(decodeSharePayload('?r=1&m=Z&g=1-2-3-4-5-6')).toBeNull();
  });

  it('formats a memo with round, mode and zero-padded numbers', () => {
    const memo = formatMemo(1254, 'C', [[4, 12, 19, 27, 35, 42]]);
    expect(memo).toContain('로또 1254회');
    expect(memo).toContain('04 - 12 - 19 - 27 - 35 - 42');
  });
});

describe('storage (local mode)', () => {
  it('round-trips a draw through the row format', () => {
    const draw = makeDraw({
      round: 1,
      date: '2002-12-07',
      numbers: [1, 2, 3, 4, 5, 6],
      bonus: 7,
      winAmounts: [1, 2, 3, 4, 5],
      winners: [6, 7, 8, 9, 10],
      totalSales: 99,
    });
    expect(rowToDraw(drawToRow(draw) as never)).toEqual(draw);
  });

  it('adds, lists and deletes picks, and upserts draws', async () => {
    const store = createLocalStore(memoryKv());
    expect(store.info.mode).toBe('local');
    await store.upsertDraws([makeDraw({ round: 1, numbers: [1, 2, 3, 4, 5, 6], bonus: 7 })]);
    expect(await store.loadDrawOverrides()).toHaveLength(1);

    const pick = await store.addPick({ targetRound: 2, mode: 'A', numbers: [1, 2, 3, 4, 5, 6], memo: '' });
    expect(await store.listPicks()).toHaveLength(1);
    await store.deletePick(pick.id);
    expect(await store.listPicks()).toHaveLength(0);
  });
});

describe('export', () => {
  it('builds the game sheet with the expected header and metrics', () => {
    const rows = gamesToRows([
      { index: 1, mode: 'A', numbers: [1, 2, 3, 4, 5, 6], relaxLevel: 0, warnings: [] },
    ]);
    expect(rows[0][0]).toBe('게임');
    expect(rows[1][8]).toBe(21); // 합계
  });
});

/* --------------------------------------------------------------- validation */
describe('walk-forward validation', () => {
  const draws = syntheticDraws(120);

  it('splits without leakage: training data is strictly before the target', () => {
    const { train, target } = walkForwardSplit(draws, 60);
    expect(train).toHaveLength(60);
    expect(target.round).toBe(61);
    expect(assertNoLeakage(train, target)).toBe(true);
  });

  it('rejects a target index with no history', () => {
    expect(() => walkForwardSplit(draws, 0)).toThrow();
  });

  it('supports more than 10 games per target by batching (UI offers 20 and 50)', () => {
    const report = runBacktest(draws, 3, 20, 1, 50);
    for (const m of report.modes) expect(m.games).toBe(60);
  });

  it('runs a backtest over the last K rounds against a random baseline', () => {
    const report = runBacktest(draws, 5, 3, 1, 50);
    expect(report.targets).toBe(5);
    expect(report.leakageFree).toBe(true);
    expect(report.markov.ok).toBe(true);
    expect(report.modes.map((m) => m.label)).toEqual(['A', 'B', 'C', 'D', '무작위']);
    for (const m of report.modes) {
      expect(m.games).toBe(15);
      expect(m.entropy).toBeGreaterThan(0);
      expect(m.entropy).toBeLessThanOrEqual(1);
    }
  });
});
