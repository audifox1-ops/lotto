import { computeAdaptiveProfile } from './adaptive';
import { DEFAULT_MAX_ITER, NUM_MAX, PICK_COUNT } from './constants';
import { gradeNumbers } from './grading';
import { analyzeRound, coldSetBefore, type RoundEntry } from './postmortem';
import { DEFAULT_PARAMS, defaultFilters, generateGames, randomCombination, transitionMatrix } from './recommender';
import { createRng, type Rng } from './rng';
import type { Draw, GameResult, Mode, RoundDiagnosis, TicketSource } from './types';

export type BacktestLabel = Mode | '무작위';

/** 백테스트에 포함되는 전략. 모드 D 는 이전 회차까지의 피드백 로그로만 보정된다. */
export const BACKTEST_MODES: Mode[] = ['A', 'B', 'C', 'D'];

const SOURCE_OF: Record<Mode, TicketSource> = {
  A: 'mode_A',
  B: 'mode_B',
  C: 'mode_C',
  D: 'mode_D',
};

export interface ModeBacktest {
  label: BacktestLabel;
  games: number;
  /** index = 등수 (0 낙첨 ~ 5등) */
  rankCounts: number[];
  /** 게임당 평균 적중 번호 수 */
  avgMatches: number;
  /** 회차별 최고 적중 개수 분포. index = 적중 개수 0~6 */
  bestMatchDist: number[];
  /** 필터 완화(= max_iter 안에 조건을 만족하지 못함)가 필요했던 게임 비율 (%). 무작위는 0 */
  relaxedRate: number;
  /** 생성된 번호 분포의 정규화 엔트로피 (0~1). 높을수록 다양하게 고른 것 */
  entropy: number;
}

export interface MarkovIntegrity {
  rowSumMaxError: number;
  zeroCells: number;
  ok: boolean;
}

export interface BacktestReport {
  targets: number;
  gamesPerTarget: number;
  firstTargetRound: number;
  lastTargetRound: number;
  modes: ModeBacktest[];
  markov: MarkovIntegrity;
  leakageFree: boolean;
}

/**
 * 전진 분석 분할. targetIndex 회차를 예측할 때 학습 데이터는 그보다 앞선 회차만 쓴다.
 * train 은 draws.slice(0, targetIndex) 이므로 target 과 그 이후 회차는 포함되지 않는다.
 */
export function walkForwardSplit(draws: Draw[], targetIndex: number): { train: Draw[]; target: Draw } {
  if (!Number.isInteger(targetIndex) || targetIndex < 1 || targetIndex >= draws.length) {
    throw new Error(`잘못된 대상 인덱스: ${targetIndex}`);
  }
  return { train: draws.slice(0, targetIndex), target: draws[targetIndex] };
}

/** 학습 데이터의 모든 회차가 대상 회차보다 앞서는지 확인한다 (미래 데이터 누수 검사). */
export function assertNoLeakage(train: Draw[], target: Draw): boolean {
  return train.every((d) => d.round < target.round);
}

/** 전이 행렬의 행 합계가 1인지, 0 확률 셀이 없는지 검사한다. */
export function checkMarkovIntegrity(draws: Draw[], smoothing = 1): MarkovIntegrity {
  const matrix = transitionMatrix(draws, smoothing, 0);
  let rowSumMaxError = 0;
  let zeroCells = 0;
  for (const row of matrix) {
    const total = row.reduce((a, b) => a + b, 0);
    rowSumMaxError = Math.max(rowSumMaxError, Math.abs(total - 1));
    zeroCells += row.filter((p) => !(p > 0)).length;
  }
  return { rowSumMaxError, zeroCells, ok: rowSumMaxError < 1e-9 && zeroCells === 0 };
}

/**
 * 대상 회차 하나에 대해 각 전략이 만든 게임을 생성한다.
 * 입력은 대상 회차 이전 데이터(draws.slice(0, targetIndex))와 그 이전 회차들의 피드백 로그뿐이다.
 * 따라서 대상 회차와 그 이후 회차의 값이 바뀌어도 결과는 같다 (누수 없음).
 */
export function generateTargetGames(
  draws: Draw[],
  targetIndex: number,
  priorLogs: RoundDiagnosis[],
  rng: Rng,
  gamesPerTarget: number,
): Record<Mode, GameResult[]> {
  const { train } = walkForwardSplit(draws, targetIndex);
  const filters = defaultFilters(train);
  const profile = computeAdaptiveProfile(priorLogs);
  const out = {} as Record<Mode, GameResult[]>;

  for (const mode of BACKTEST_MODES) {
    // generateGames 는 한 번에 10게임까지만 만들므로 배치로 나눠 호출한다.
    const games: GameResult[] = [];
    for (let done = 0; done < gamesPerTarget; done += 10) {
      games.push(
        ...generateGames(train, {
          mode,
          nGames: Math.min(10, gamesPerTarget - done),
          params: DEFAULT_PARAMS,
          fixed: [],
          excluded: [],
          filters,
          maxIter: DEFAULT_MAX_ITER,
          includeBonus: false,
          seed: Math.floor(rng() * 2 ** 31),
          // 모드 D 는 피드백 프로필을 쓰고, A·B·C 는 순수 기준선으로 유지한다.
          adaptive: profile,
          applyAdaptiveProfile: false,
        }),
      );
    }
    out[mode] = games;
  }
  return out;
}

interface Accumulator {
  rankCounts: number[];
  matchSum: number;
  games: number;
  bestMatchDist: number[];
  relaxed: number;
  freq: number[];
}

function newAccumulator(): Accumulator {
  return {
    rankCounts: [0, 0, 0, 0, 0, 0],
    matchSum: 0,
    games: 0,
    bestMatchDist: new Array<number>(PICK_COUNT + 1).fill(0),
    relaxed: 0,
    freq: new Array<number>(NUM_MAX).fill(0),
  };
}

function entropyOf(freq: number[]): number {
  const total = freq.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let h = 0;
  for (const c of freq) {
    if (c > 0) {
      const p = c / total;
      h -= p * Math.log2(p);
    }
  }
  return h / Math.log2(NUM_MAX);
}

/**
 * 전진 분석 백테스팅. 최근 K회차 각각에 대해 그 이전 데이터로만 번호를 만들고 실제 결과와 대조한다.
 * 비교 기준으로 같은 게임 수의 완전 무작위 조합을 함께 채점한다.
 * 모드 D 의 피드백 로그는 이미 결과가 확정된 이전 회차에서만 누적된다.
 */
export function runBacktest(
  draws: Draw[],
  K: number,
  gamesPerTarget = 20,
  seed = 20261210,
  minTrain = 50,
): BacktestReport {
  const N = draws.length;
  const start = Math.max(minTrain, N - K);
  const targetIndices: number[] = [];
  for (let i = start; i < N; i++) targetIndices.push(i);
  if (targetIndices.length === 0) throw new Error('백테스트에 필요한 회차가 부족합니다.');

  const labels: BacktestLabel[] = [...BACKTEST_MODES, '무작위'];
  const acc = new Map<BacktestLabel, Accumulator>(labels.map((l) => [l, newAccumulator()]));
  const rng: Rng = createRng(seed);
  const logs: RoundDiagnosis[] = [];
  let leakageFree = true;

  for (const ti of targetIndices) {
    const { train, target } = walkForwardSplit(draws, ti);
    if (!assertNoLeakage(train, target)) leakageFree = false;
    // 이 시점에 사용할 수 있는 피드백 로그는 모두 대상 회차보다 앞선 회차여야 한다.
    if (logs.some((l) => l.round >= target.round)) leakageFree = false;

    const generated = generateTargetGames(draws, ti, logs, rng, gamesPerTarget);
    const perTarget = new Map<BacktestLabel, number[]>();
    const entries: RoundEntry[] = [];

    for (const mode of BACKTEST_MODES) {
      const a = acc.get(mode)!;
      const matchesList: number[] = [];
      for (const g of generated[mode]) {
        const grade = gradeNumbers(g.numbers, target);
        a.rankCounts[grade.rank] += 1;
        a.matchSum += grade.matches;
        a.games += 1;
        if (g.relaxLevel > 0) a.relaxed += 1;
        for (const n of g.numbers) a.freq[n - 1] += 1;
        matchesList.push(grade.matches);
        entries.push({ numbers: g.numbers, source: SOURCE_OF[mode] });
      }
      perTarget.set(mode, matchesList);
    }

    const randomMatches: number[] = [];
    const randomAcc = acc.get('무작위')!;
    for (let i = 0; i < gamesPerTarget; i++) {
      const numbers = randomCombination(rng);
      const grade = gradeNumbers(numbers, target);
      randomAcc.rankCounts[grade.rank] += 1;
      randomAcc.matchSum += grade.matches;
      randomAcc.games += 1;
      for (const n of numbers) randomAcc.freq[n - 1] += 1;
      randomMatches.push(grade.matches);
    }
    perTarget.set('무작위', randomMatches);

    for (const label of labels) {
      const best = Math.max(...(perTarget.get(label) ?? [0]));
      acc.get(label)!.bestMatchDist[best] += 1;
    }

    // 대상 회차 결과가 확정되었으므로 이 회차의 사후 분석을 로그에 추가한다 (다음 회차부터 사용).
    logs.push(analyzeRound({ round: target.round, entries, draw: target, cold: coldSetBefore(train) }));
  }

  const modes: ModeBacktest[] = labels.map((label) => {
    const a = acc.get(label)!;
    return {
      label,
      games: a.games,
      rankCounts: a.rankCounts,
      avgMatches: a.games ? a.matchSum / a.games : 0,
      bestMatchDist: a.bestMatchDist,
      relaxedRate: a.games && label !== '무작위' ? (a.relaxed / a.games) * 100 : 0,
      entropy: entropyOf(a.freq),
    };
  });

  return {
    targets: targetIndices.length,
    gamesPerTarget,
    firstTargetRound: draws[targetIndices[0]].round,
    lastTargetRound: draws[targetIndices[targetIndices.length - 1]].round,
    modes,
    markov: checkMarkovIntegrity(draws),
    leakageFree,
  };
}
