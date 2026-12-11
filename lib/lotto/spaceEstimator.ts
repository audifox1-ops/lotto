/**
 * 필터 통과 조합 공간 추정기.
 *
 * - 고정수 f개, 제외수 e개일 때 남는 조합 수는 정확히 C(45−f−e, 6−f) 이다.
 * - 합계·AC·연번·32 이상 개수·Anti-Crowd 같은 추가 조건은 해석적으로 세기 어려워서
 *   고정 시드로 뽑은 표본(기본 4,000개)의 통과율을 곱해 추정한다. 같은 입력이면 같은 결과다.
 *
 * 중요: 필터는 "어떤 조합을 고를지"의 범위만 줄인다. 한 게임이 당첨될 확률은 필터와 무관하게
 * 항상 1 / 8,145,060 으로 같다.
 */
import { acValue, consecutivePairs } from './analytics';
import { NUM_MAX, NUM_MIN, PICK_COUNT, TOTAL_COMBINATIONS } from './constants';
import { scoreAntiCrowd } from './deepAnalytics';
import type { Draw, FilterConfig } from './types';

export const SPACE_SAMPLE_SIZE = 4000;

export interface SpaceFilterInput {
  sumRange?: [number, number] | null;
  minAc?: number | null;
  maxConsecutive?: number | null;
  minHigh?: number | null;
  /** Anti-Crowd 하한 (0~100). null 이면 적용하지 않는다. */
  minAntiCrowd?: number | null;
}

export interface SpaceEstimate {
  /** 전체 조합 수 C(45,6) */
  total: number;
  /** 고정수·제외수만 적용한 정확한 조합 수 C(45−f−e, 6−f) */
  afterFixedExcluded: number;
  /** 추가 조건을 통과할 것으로 추정한 조합 수 (정확한 값이 아니라 추정치) */
  estimatedPass: number;
  /** 전체 대비 비중 (%) */
  sharePercent: number;
  /** 표본 통과율 (0~1) */
  passRate: number;
  /** 통과율 표준오차 (%p). 표본 수에 따라 줄어든다. */
  standardErrorPercent: number;
  sampleSize: number;
  /** 추가 조건이 하나도 없으면 true (추정 대신 정확한 값) */
  exact: boolean;
}

/** 이항계수 C(n, k). 45 이하에서 정수 범위를 넘지 않는다. */
export function binomial(n: number, k: number): number {
  if (k < 0 || n < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) result = (result * (n - kk + i)) / i;
  return Math.round(result);
}

function createRng(seed: number): () => number {
  // 32비트 LCG. 같은 시드면 같은 수열을 낸다 (테스트와 화면 결과의 재현성).
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function validatePins(fixed: number[], excluded: number[]): string | null {
  const all = [...fixed, ...excluded];
  if (all.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) return `${NUM_MIN}~${NUM_MAX} 사이 번호만 쓸 수 있습니다.`;
  if (new Set(all).size !== all.length) return '고정수와 제외수에 같은 번호를 중복으로 넣을 수 없습니다.';
  if (fixed.length > PICK_COUNT) return `고정수는 최대 ${PICK_COUNT}개입니다.`;
  if (NUM_MAX - NUM_MIN + 1 - excluded.length < PICK_COUNT - fixed.length) return '제외수가 너무 많아 6개를 고를 수 없습니다.';
  return null;
}

/**
 * 고정수·제외수와 추가 조건의 조합 공간을 추정한다.
 * 입력이 잘못되면 Error 를 던진다 (호출하는 쪽에서 메시지를 보여 준다).
 */
export function estimateFilteredSpace(
  fixed: number[],
  excluded: number[],
  filters: SpaceFilterInput = {},
  options: { sampleSize?: number; seed?: number; latestNumbers?: number[] | null } = {},
): SpaceEstimate {
  const problem = validatePins(fixed, excluded);
  if (problem) throw new Error(problem);

  const sampleSize = options.sampleSize ?? SPACE_SAMPLE_SIZE;
  const fixedSet = new Set(fixed);
  const excludedSet = new Set(excluded);
  const pool: number[] = [];
  for (let n = NUM_MIN; n <= NUM_MAX; n++) if (!fixedSet.has(n) && !excludedSet.has(n)) pool.push(n);
  const need = PICK_COUNT - fixed.length;
  const afterFixedExcluded = binomial(pool.length, need);

  const hasExtra =
    filters.sumRange != null ||
    (filters.minAc ?? null) !== null ||
    (filters.maxConsecutive ?? null) !== null ||
    (filters.minHigh ?? 0) > 0 ||
    (filters.minAntiCrowd ?? null) !== null;

  if (!hasExtra || need === 0) {
    // 추가 조건이 없으면 정확한 값을 그대로 쓴다 (통과율 100%).
    return {
      total: TOTAL_COMBINATIONS,
      afterFixedExcluded,
      estimatedPass: afterFixedExcluded,
      sharePercent: (afterFixedExcluded / TOTAL_COMBINATIONS) * 100,
      passRate: afterFixedExcluded > 0 ? 1 : 0,
      standardErrorPercent: 0,
      sampleSize: 0,
      exact: true,
    };
  }

  const rng = createRng(options.seed ?? 20261210);
  const latest = options.latestNumbers ?? null;
  let passed = 0;
  const work = [...pool];
  for (let t = 0; t < sampleSize; t++) {
    // 풀에서 need 개를 부분 셔플로 뽑는다 (균등 무작위 부분집합).
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (work.length - i));
      [work[i], work[j]] = [work[j], work[i]];
    }
    const game = [...fixed, ...work.slice(0, need)].sort((a, b) => a - b);
    if (passesFilters(game, filters, latest)) passed += 1;
  }

  const passRate = passed / sampleSize;
  const estimatedPass = afterFixedExcluded * passRate;
  const standardErrorPercent = Math.sqrt((passRate * (1 - passRate)) / sampleSize) * 100;
  return {
    total: TOTAL_COMBINATIONS,
    afterFixedExcluded,
    estimatedPass,
    sharePercent: (estimatedPass / TOTAL_COMBINATIONS) * 100,
    passRate,
    standardErrorPercent,
    sampleSize,
    exact: false,
  };
}

function passesFilters(game: number[], f: SpaceFilterInput, latest: number[] | null): boolean {
  if (f.sumRange) {
    const s = game.reduce((a, b) => a + b, 0);
    if (s < f.sumRange[0] || s > f.sumRange[1]) return false;
  }
  if (f.minAc != null && acValue(game) < f.minAc) return false;
  if (f.maxConsecutive != null && consecutivePairs(game) > f.maxConsecutive) return false;
  if (f.minHigh != null && f.minHigh > 0 && game.filter((n) => n >= 32).length < f.minHigh) return false;
  if (f.minAntiCrowd != null && scoreAntiCrowd(game, latest).score < f.minAntiCrowd) return false;
  return true;
}

/** FilterConfig 에서 추정기 입력으로 옮긴다 (자율 분석 계획의 필터를 그대로 쓸 때). */
export function spaceFiltersFrom(config: FilterConfig | null | undefined, minAntiCrowd: number | null = null): SpaceFilterInput {
  return {
    sumRange: config?.sumRange ?? null,
    minAc: config?.minAc ?? null,
    maxConsecutive: config?.maxConsecutive ?? null,
    minHigh: config?.minHigh ?? null,
    minAntiCrowd,
  };
}

/** 최신 회차 번호 (Anti-Crowd 의 직전 회차 중복 감점에 쓴다). */
export function latestNumbersOf(draws: Draw[]): number[] | null {
  if (draws.length === 0) return null;
  return draws.reduce((best, d) => (d.round > best.round ? d : best), draws[0]).numbers;
}
