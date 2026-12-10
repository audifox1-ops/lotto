import { DEFAULT_MAX_ITER, NUM_MAX, PICK_COUNT } from './constants';
import { gradeNumbers } from './grading';
import { DEFAULT_PARAMS, defaultFilters, generateGames, randomCombination, transitionMatrix } from './recommender';
import { createRng, type Rng } from './rng';
import type { Draw, GameResult, Mode } from './types';

export type BacktestLabel = Mode | '무작위';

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

  const labels: BacktestLabel[] = ['A', 'B', 'C', '무작위'];
  const acc = new Map<BacktestLabel, Accumulator>(labels.map((l) => [l, newAccumulator()]));
  const rng: Rng = createRng(seed);
  let leakageFree = true;

  for (const ti of targetIndices) {
    const { train, target } = walkForwardSplit(draws, ti);
    if (!assertNoLeakage(train, target)) leakageFree = false;
    const filters = defaultFilters(train);

    const perTarget = new Map<BacktestLabel, number[]>();

    for (const mode of ['A', 'B', 'C'] as Mode[]) {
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
          }),
        );
      }
      const a = acc.get(mode)!;
      const matchesList: number[] = [];
      for (const g of games) {
        const grade = gradeNumbers(g.numbers, target);
        a.rankCounts[grade.rank] += 1;
        a.matchSum += grade.matches;
        a.games += 1;
        if (g.relaxLevel > 0) a.relaxed += 1;
        for (const n of g.numbers) a.freq[n - 1] += 1;
        matchesList.push(grade.matches);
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
