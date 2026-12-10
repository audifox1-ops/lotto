import { describe, expect, it } from 'vitest';
import {
  AUTOPILOT_WINDOW,
  analyzeAndBuildPlan,
  budgetLayout,
  calibrationTargets,
  diagnoseRegime,
  FREQ_WEIGHT_CANDIDATES,
  FREQ_WEIGHT_RANGE,
  generateAutoPilotRecommendations,
  MAX_OVERLAP,
  REGIME_CLAMP,
  ROLE_LABEL,
  scoreCandidatesAt,
  SLOT_ROLE,
  STRATEGY_FLOOR,
  validateBudget,
  type AutoPilotGame,
} from '../lib/lotto/autopilot';
import { buildFeedbackLogs } from '../lib/lotto/feedback';
import { makeDraw } from '../lib/lotto/parser';
import { LottoConstraintError, randomCombination, violationsOf } from '../lib/lotto/recommender';
import { createRng } from '../lib/lotto/rng';
import type { Draw, PurchaseTicket } from '../lib/lotto/types';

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

const key = (numbers: number[]) => [...numbers].sort((a, b) => a - b).join('-');
const overlap = (a: number[], b: number[]) => a.filter((x) => b.includes(x)).length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/* 공용 픽스처: 1,253회차 규모의 합성 데이터 (성능 테스트와 동일) */
const DRAWS = syntheticDraws(300);
const PLAN = analyzeAndBuildPlan(DRAWS);

describe('예산 검증과 용지 계산', () => {
  it('5,000 ~ 50,000원 사이의 5,000원 단위만 허용한다', () => {
    for (const ok of [5000, 10000, 25000, 50000]) expect(validateBudget(ok)).toBeNull();
    for (const bad of [0, 4000, 5500, 5001, 55000, 60000, -5000, 12000.5]) {
      expect(validateBudget(bad), `budget ${bad}`).toBeTypeOf('string');
    }
  });

  it('예산으로부터 게임 수와 용지 장 수를 계산한다', () => {
    expect(budgetLayout(5000)).toEqual({ totalGames: 5, slips: 1 });
    expect(budgetLayout(25000)).toEqual({ totalGames: 25, slips: 5 });
    expect(budgetLayout(50000)).toEqual({ totalGames: 50, slips: 10 });
  });
});

describe('전진 분석 · 계획', () => {
  it('같은 입력이면 같은 계획을 만든다 (결정론)', () => {
    expect(analyzeAndBuildPlan(DRAWS)).toEqual(analyzeAndBuildPlan(DRAWS));
  });

  it('빈도 가중 비율은 후보 범위 안이고 전략 배분은 합 1, 각 최소 15% 를 지킨다', () => {
    expect(FREQ_WEIGHT_CANDIDATES).toEqual([0.2, 0.35, 0.5, 0.65, 0.8]);
    expect(PLAN.optimalFreqWeight).toBeGreaterThanOrEqual(FREQ_WEIGHT_RANGE[0]);
    expect(PLAN.optimalFreqWeight).toBeLessThanOrEqual(FREQ_WEIGHT_RANGE[1]);
    const { A, B, C } = PLAN.strategyWeights;
    expect(A + B + C).toBeCloseTo(1, 3);
    for (const v of [A, B, C]) expect(v).toBeGreaterThanOrEqual(STRATEGY_FLOOR - 1e-3);
  });

  it('국면 보정은 ±12% 이내로 클램프된다', () => {
    const d = diagnoseRegime(DRAWS);
    expect(Math.abs(d.freqShift)).toBeLessThanOrEqual(REGIME_CLAMP + 1e-9);
    for (const m of d.zoneMultipliers) {
      expect(m).toBeGreaterThanOrEqual(1 - REGIME_CLAMP - 1e-9);
      expect(m).toBeLessThanOrEqual(1 + REGIME_CLAMP + 1e-9);
    }
    expect(d.summary.tags.length).toBeGreaterThan(0);
    expect(d.summary.metrics).toHaveLength(3);
  });

  it('대상 회차는 최신 회차 다음이고 분석 판단 근거가 한국어로 채워진다', () => {
    expect(PLAN.targetRound).toBe(DRAWS[DRAWS.length - 1].round + 1);
    expect(PLAN.decisionReasons.length).toBeGreaterThan(0);
    expect(PLAN.disclaimer).toContain('당첨을 보장');
  });

  it('데이터가 없으면 예외를 던진다', () => {
    expect(() => analyzeAndBuildPlan([])).toThrow(LottoConstraintError);
  });

  it('전진 분석 대상 회차는 최대 AUTOPILOT_WINDOW 개이며 데이터가 적으면 줄어든다', () => {
    expect(calibrationTargets(300)).toHaveLength(AUTOPILOT_WINDOW);
    expect(calibrationTargets(300).at(-1)).toBe(299);
    expect(calibrationTargets(20).length).toBeGreaterThan(0);
    expect(calibrationTargets(5)).toEqual([]);
  });

  it('누수 없음: 대상 회차 이후의 데이터를 바꿔도 해당 회차 점수는 변하지 않는다', () => {
    const base = syntheticDraws(120);
    const t = 90;
    const altered = base.map((d, i) =>
      i > t ? makeDraw({ round: d.round, numbers: [1, 2, 3, 4, 5, 6], bonus: 7, winAmounts: d.winAmounts, winners: d.winners, totalSales: d.totalSales }) : d,
    );
    expect(scoreCandidatesAt(altered, t)).toEqual(scoreCandidatesAt(base, t));
  });

  it('구매 복기 기록이 없으면 학습 보정 0%, 있으면 반영 여부를 표시한다', () => {
    expect(PLAN.feedbackApplied.applied).toBe(false);
    const tickets: PurchaseTicket[] = [];
    for (let r = 200; r < 212; r++) {
      tickets.push({
        id: `t${r}`,
        round: r,
        source: 'mode_A',
        games: [randomCombination(createRng(r)), randomCombination(createRng(r + 999))],
        gameSources: null,
        cost: 2000,
        memo: '',
        createdAt: new Date(0).toISOString(),
      });
    }
    const logs = buildFeedbackLogs(DRAWS, tickets, []).logs;
    const withFeedback = analyzeAndBuildPlan(DRAWS, logs);
    const sum = withFeedback.strategyWeights.A + withFeedback.strategyWeights.B + withFeedback.strategyWeights.C;
    expect(sum).toBeCloseTo(1, 3);
    expect(withFeedback.feedbackApplied.rounds).toBeGreaterThanOrEqual(0);
  });
});

describe('예산 기반 추천 생성', () => {
  it('5,000원 → 5게임 · 1장 (A~E 슬롯)', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000 });
    expect(games).toHaveLength(5);
    expect(games.map((g) => g.slipIndex)).toEqual([1, 1, 1, 1, 1]);
    expect(games.map((g) => g.slotLabel)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('25,000원 → 25게임 · 5장', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 25000 });
    expect(games).toHaveLength(25);
    expect(new Set(games.map((g) => g.slipIndex)).size).toBe(5);
  });

  it('50,000원 → 50게임 · 10장, 전체 중복 조합 없음', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 50000 });
    expect(games).toHaveLength(50);
    expect(new Set(games.map((g) => g.slipIndex)).size).toBe(10);
    expect(new Set(games.map((g) => key(g.numbers))).size).toBe(50);
  });

  it('잘못된 예산은 예외를 던진다', () => {
    expect(() => generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5500 })).toThrow(LottoConstraintError);
    expect(() => generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 55000 })).toThrow(LottoConstraintError);
  });

  it('각 게임은 1~45 범위의 6개 서로 다른 번호를 오름차순으로 가진다', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 50000 });
    for (const g of games) {
      expect(g.numbers).toHaveLength(6);
      expect(new Set(g.numbers).size).toBe(6);
      expect([...g.numbers].sort((a, b) => a - b)).toEqual(g.numbers);
      for (const n of g.numbers) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(45);
      }
    }
  });

  it('용지 안 역할은 주력 3 · 미출현 보완 1 · 마르코프 분산 1 로 배치된다', () => {
    expect(SLOT_ROLE).toEqual(['main', 'main', 'main', 'cold', 'markov']);
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 50000 });
    games.forEach((g: AutoPilotGame, i) => {
      expect(g.roleLabel).toBe(ROLE_LABEL[SLOT_ROLE[i % 5]]);
      expect(g.rationale.length).toBeGreaterThan(0);
    });
  });

  it('같은 용지 안에서 게임끼리 최대 2개까지만 겹친다 (완화 단계가 없는 게임 기준)', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 50000 });
    for (let s = 1; s <= 10; s++) {
      const slip = games.filter((g) => g.slipIndex === s);
      for (let i = 0; i < slip.length; i++) {
        for (let j = i + 1; j < slip.length; j++) {
          if (slip[i].relaxLevel === 0 && slip[j].relaxLevel === 0) {
            expect(overlap(slip[i].numbers, slip[j].numbers)).toBeLessThanOrEqual(MAX_OVERLAP);
          }
        }
      }
    }
  });

  it('고정수는 모든 게임에 포함되고 제외수는 어떤 게임에도 없다', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 10000, fixed: [7, 14], excluded: [1, 2, 3] });
    for (const g of games) {
      expect(g.numbers).toEqual(expect.arrayContaining([7, 14]));
      for (const x of [1, 2, 3]) expect(g.numbers).not.toContain(x);
    }
  });

  it('같은 시드와 같은 계획이면 같은 결과, 다른 시드면 다른 결과가 나온다 (결정론)', () => {
    const a = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 10000, seed: 11 });
    const b = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 10000, seed: 11 });
    const c = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 10000, seed: 12 });
    expect(a.map((g) => g.numbers)).toEqual(b.map((g) => g.numbers));
    expect(a.map((g) => g.numbers)).not.toEqual(c.map((g) => g.numbers));
  });

  it('max_iter 가 1이어도 종료하고 요청한 게임 수를 채운다', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000, maxIter: 1 });
    expect(games).toHaveLength(5);
    for (const g of games) expect(g.numbers).toHaveLength(6);
  });

  it('생성된 조합은 역대 기본 필터 위반이 0개이거나 max_iter 위반으로 표시된다', () => {
    const games = generateAutoPilotRecommendations(DRAWS, PLAN, { budgetKrw: 5000 });
    for (const g of games) {
      if (g.relaxLevel === 0) expect(violationsOf(g.numbers, PLAN.filters, [])).toEqual([]);
    }
  });
});

describe('성능', () => {
  const LONG = syntheticDraws(1253, 42);

  it('1,253회차 분석은 중앙값 150ms 이하', () => {
    analyzeAndBuildPlan(LONG); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      analyzeAndBuildPlan(LONG);
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(150);
  });

  it('50게임 생성은 300ms 이하 (계획 재사용)', () => {
    const plan = analyzeAndBuildPlan(LONG);
    generateAutoPilotRecommendations(LONG, plan, { budgetKrw: 50000 }); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      generateAutoPilotRecommendations(LONG, plan, { budgetKrw: 50000 });
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(300);
  });
});
