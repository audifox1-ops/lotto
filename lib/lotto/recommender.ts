import {
  DEFAULT_AC_MIN,
  DEFAULT_CONSEC_MAX,
  MAX_EXCLUDED,
  MAX_FIXED,
  MAX_TOTAL_GAMES,
  NUM_MAX,
  LONG_ABSENCE,
  NUM_MIN,
  PICK_COUNT,
} from './constants';
import { neutralProfile } from './adaptive';
import { zoneOf } from './postmortem';
import {
  acValue,
  consecutivePairs,
  dilutionWarnings,
  gapSinceLast,
  modeAWeights,
  sumStats,
  sum,
} from './analytics';
import { createRng, defaultSeed, gumbel, type Rng } from './rng';
import type { AdaptiveProfile, Draw, FilterConfig, GameResult, GenerateOptions, Mode, ModeParams } from './types';

export class LottoConstraintError extends Error {}

export const DEFAULT_PARAMS: ModeParams = {
  alpha: 0.5,
  coldScheme: 'sqrt',
  coldTau: 5,
  smoothing: 1,
  similarityBoost: 0,
};

/** 고정수/제외수 사전 검증. 오류 메시지 목록을 반환한다 (빈 배열이면 통과). */
export function validateConstraints(fixed: number[], excluded: number[]): string[] {
  const errors: string[] = [];
  for (const [name, values] of [
    ['고정수', fixed],
    ['제외수', excluded],
  ] as const) {
    if (values.some((v) => !Number.isInteger(v) || v < NUM_MIN || v > NUM_MAX)) {
      errors.push(`${name}는 ${NUM_MIN}~${NUM_MAX} 사이의 정수여야 합니다.`);
    }
    if (new Set(values).size !== values.length) errors.push(`${name}에 중복된 번호가 있습니다.`);
  }
  if (fixed.length > MAX_FIXED) errors.push(`고정수는 최대 ${MAX_FIXED}개까지 지정할 수 있습니다.`);
  if (excluded.length > MAX_EXCLUDED) {
    errors.push(`제외수는 ${MAX_EXCLUDED + 1}개 미만(최대 ${MAX_EXCLUDED}개)이어야 합니다.`);
  }
  const overlap = fixed.filter((n) => excluded.includes(n)).sort((a, b) => a - b);
  if (overlap.length > 0) errors.push(`고정수와 제외수가 겹칩니다: [${overlap.join(', ')}]`);
  if (NUM_MAX - new Set(excluded).size < PICK_COUNT) {
    errors.push('제외수가 너무 많아 6개 번호를 구성할 수 없습니다.');
  }
  return errors;
}

/** 역대 합계 μ±σ 구간 기반의 기본 필터. */
export function defaultFilters(draws: Draw[]): FilterConfig {
  const stats = sumStats(draws);
  return {
    sumRange: [Math.floor(stats.lower), Math.ceil(stats.upper)],
    oddRange: [1, 5],
    lowRange: [1, 5],
    minAc: DEFAULT_AC_MIN,
    maxConsecutive: DEFAULT_CONSEC_MAX,
    maxOverlap: null,
  };
}

function jaccard(a: number[], b: number[]): number {
  const setB = new Set(b);
  const inter = a.filter((x) => setB.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : inter / union;
}

/**
 * 45x45 마르코프 전이 행렬. P[i][j] = 번호 i 가 나온 다음 회차에 j 가 나올 확률.
 * 라플라스 스무딩을 쓰므로 모든 셀이 양수이고 각 행의 합은 1 이다.
 */
export function transitionMatrix(draws: Draw[], smoothing: number, similarityBoost: number): number[][] {
  const counts = Array.from({ length: NUM_MAX }, () => new Array<number>(NUM_MAX).fill(0));
  if (draws.length >= 2) {
    const last = draws[draws.length - 1].numbers;
    for (let t = 0; t < draws.length - 1; t++) {
      const prev = draws[t].numbers;
      const next = draws[t + 1].numbers;
      const weight = similarityBoost > 0 ? 1 + similarityBoost * jaccard(prev, last) : 1;
      for (const i of prev) for (const j of next) counts[i - 1][j - 1] += weight;
    }
  }
  return counts.map((row) => {
    const total = sum(row) + smoothing * NUM_MAX;
    return row.map((c) => (c + smoothing) / total);
  });
}

/** 직전 회차 번호들의 전이 행을 평균낸 다음 회차 확률 벡터 (합 = 1). */
export function nextProbabilities(draws: Draw[], smoothing: number, similarityBoost: number): number[] {
  if (draws.length === 0) return new Array<number>(NUM_MAX).fill(1 / NUM_MAX);
  const matrix = transitionMatrix(draws, smoothing, similarityBoost);
  const last = draws[draws.length - 1].numbers;
  const out = new Array<number>(NUM_MAX).fill(0);
  for (const i of last) for (let j = 0; j < NUM_MAX; j++) out[j] += matrix[i - 1][j] / last.length;
  return out;
}

function modeLogWeights(mode: Exclude<Mode, 'D'>, draws: Draw[], params: ModeParams, includeBonus: boolean): number[] {
  if (mode === 'A') {
    return modeAWeights(draws, params.alpha, includeBonus).map((w) => Math.log(w));
  }
  if (mode === 'B') {
    const gap = gapSinceLast(draws, includeBonus);
    if (params.coldScheme === 'sqrt') return gap.map((g) => 0.5 * Math.log(g + 1));
    return gap.map((g) => g / params.coldTau);
  }
  return nextProbabilities(draws, params.smoothing, params.similarityBoost).map((p) => Math.log(p));
}

/** 로그 가중치를 정규화된 확률(softmax)로 바꾼다. */
function toProbabilities(logw: number[]): number[] {
  const top = Math.max(...logw);
  const e = logw.map((x) => Math.exp(x - top));
  const total = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / total);
}

/** 모드 D: A·B·C 의 확률 분포를 신뢰 가중치로 섞은 혼합 분포의 로그 가중치 (합 = 1). */
function mixtureLogWeights(
  draws: Draw[],
  params: ModeParams,
  includeBonus: boolean,
  weights: AdaptiveProfile['modeWeights'],
): number[] {
  const pA = toProbabilities(modeLogWeights('A', draws, params, includeBonus));
  const pB = toProbabilities(modeLogWeights('B', draws, params, includeBonus));
  const pC = toProbabilities(modeLogWeights('C', draws, params, includeBonus));
  return pA.map((_, i) => Math.log(weights.A * pA[i] + weights.B * pB[i] + weights.C * pC[i]));
}

/** 보정 프로필을 번호별 로그 가중치에 적용한다: 10번대 구간 배수 + 콜드/핫 편향. */
export function applyProfileToLogWeights(
  logw: number[],
  draws: Draw[],
  profile: AdaptiveProfile,
  includeBonus: boolean,
): number[] {
  const gap = gapSinceLast(draws, includeBonus);
  return logw.map((lw, idx) => {
    const n = idx + 1;
    const cold = gap[idx] >= LONG_ABSENCE;
    const coldFactor = cold ? 1 + profile.coldWeightBias : 1 - profile.coldWeightBias;
    return lw + Math.log(profile.zoneMultipliers[zoneOf(n)]) + Math.log(coldFactor);
  });
}

/** 보정 프로필을 필터에 적용한다: 합계 중심·폭, 최소 AC, 32 이상 번호 최소 개수. 중립 프로필이면 변화가 없다. */
export function applyProfileToFilters(filters: FilterConfig, profile: AdaptiveProfile): FilterConfig {
  let sumRange = filters.sumRange;
  if (sumRange) {
    const center = (sumRange[0] + sumRange[1]) / 2 + profile.sumShift;
    const half = ((sumRange[1] - sumRange[0]) / 2) * profile.sumWindowScale;
    sumRange = [Math.round(center - half), Math.round(center + half)];
  }
  const minAc =
    filters.minAc === null ? null : filters.minAc + (profile.minAcThreshold - DEFAULT_AC_MIN);
  const minHigh = profile.minHighNumbers > 0 ? profile.minHighNumbers : (filters.minHigh ?? null);
  return { ...filters, sumRange, minAc, minHigh };
}

/** Gumbel-top-k: log 가중치 + Gumbel 노이즈의 상위 k개 = 가중치 비례 비복원 추출. */
function sampleCombination(logw: number[], pool: number[], k: number, rng: Rng): number[] {
  const keyed = pool.map((i) => ({ i, key: logw[i] + gumbel(rng) }));
  keyed.sort((a, b) => b.key - a.key);
  return keyed.slice(0, k).map((x) => x.i + 1);
}

interface RelaxLevel {
  cfg: FilterConfig;
}

/** 엄격 → 완화 순서. 중복 단계는 제거한다. 마지막 단계는 필터 없음. */
export function relaxationLevels(f: FilterConfig): RelaxLevel[] {
  const noAcConsec: FilterConfig = { ...f, minAc: null, maxConsecutive: null };
  const noSum: FilterConfig = { ...noAcConsec, sumRange: null };
  const noParity: FilterConfig = { ...noSum, oddRange: null, lowRange: null };
  const none: FilterConfig = {
    sumRange: null,
    oddRange: null,
    lowRange: null,
    minAc: null,
    maxConsecutive: null,
    maxOverlap: null,
  };
  const all = [f, noAcConsec, noSum, noParity, none];
  const seen = new Set<string>();
  const levels: RelaxLevel[] = [];
  for (const cfg of all) {
    const key = JSON.stringify(cfg);
    if (seen.has(key)) continue;
    seen.add(key);
    levels.push({ cfg });
  }
  return levels;
}

/** 조건 위반 목록. 빈 배열이면 모든 조건을 통과한 것이다. */
export function violationsOf(numbers: number[], cfg: FilterConfig, previous: number[][]): string[] {
  const out: string[] = [];
  if (previous.some((p) => p.length === numbers.length && p.every((v, i) => v === numbers[i]))) {
    out.push('이전 게임과 동일');
  }
  const total = sum(numbers);
  if (cfg.sumRange && (total < cfg.sumRange[0] || total > cfg.sumRange[1])) {
    out.push(`합계 ${total} (허용 ${cfg.sumRange[0]}~${cfg.sumRange[1]})`);
  }
  const odd = numbers.filter((n) => n % 2 === 1).length;
  if (cfg.oddRange && (odd < cfg.oddRange[0] || odd > cfg.oddRange[1])) {
    out.push(`홀수 ${odd}개 (허용 ${cfg.oddRange[0]}~${cfg.oddRange[1]})`);
  }
  const low = numbers.filter((n) => n <= 22).length;
  if (cfg.lowRange && (low < cfg.lowRange[0] || low > cfg.lowRange[1])) {
    out.push(`저번호 ${low}개 (허용 ${cfg.lowRange[0]}~${cfg.lowRange[1]})`);
  }
  if (cfg.minHigh && cfg.minHigh > 0) {
    const high = numbers.filter((n) => n >= 32).length;
    if (high < cfg.minHigh) out.push(`32 이상 번호 ${high}개 (최소 ${cfg.minHigh})`);
  }
  if (cfg.minAc !== null) {
    const ac = acValue(numbers);
    if (ac < cfg.minAc) out.push(`AC ${ac} (최소 ${cfg.minAc})`);
  }
  if (cfg.maxConsecutive !== null) {
    const pairs = consecutivePairs(numbers);
    if (pairs > cfg.maxConsecutive) out.push(`연번 ${pairs}쌍 (최대 ${cfg.maxConsecutive})`);
  }
  if (cfg.maxOverlap !== null) {
    for (const prev of previous) {
      const common = numbers.filter((n) => prev.includes(n)).length;
      if (common > cfg.maxOverlap) {
        out.push(`이전 게임과 ${common}개 중복 (최대 ${cfg.maxOverlap})`);
        break;
      }
    }
  }
  return out;
}

function checkParams(mode: Mode, params: ModeParams): string[] {
  const errors: string[] = [];
  if (mode === 'A' && !(params.alpha >= 0 && params.alpha <= 1)) {
    errors.push('모드 A의 빈도 가중 비율은 0~1 사이여야 합니다.');
  }
  if (mode === 'B' && params.coldScheme === 'exp' && !(params.coldTau > 0)) {
    errors.push('모드 B 지수 스케일 τ는 0보다 커야 합니다.');
  }
  if (mode === 'C' && !(params.smoothing > 0)) {
    errors.push('모드 C의 스무딩 값은 0보다 커야 합니다.');
  }
  return errors;
}

/**
 * 조건을 만족하는 번호 세트 여러 개를 생성한다.
 * - 모든 결과는 중복 없는 1~45 정수 6개, 오름차순.
 * - 한 게임당 단계마다 최대 maxIter회 시도한다. 전 단계 실패 시에도 가장 적게 위반한 조합을 돌려주므로 무한 루프가 없다.
 * - relaxLevel 이 0보다 크면 필터를 완화해서 찾은 것이다.
 */
export function generateGames(draws: Draw[], opts: GenerateOptions): GameResult[] {
  const errors = validateConstraints(opts.fixed, opts.excluded);
  if (!Number.isInteger(opts.nGames) || opts.nGames < 1 || opts.nGames > MAX_TOTAL_GAMES) {
    errors.push(`생성 게임 수는 1~${MAX_TOTAL_GAMES} 사이여야 합니다.`);
  }
  if (!Number.isInteger(opts.maxIter) || opts.maxIter < 1) errors.push('max_iter 는 1 이상이어야 합니다.');
  errors.push(...checkParams(opts.mode, opts.params));
  if (draws.length === 0) errors.push('분석할 데이터가 없습니다.');
  if (opts.logWeightsOverride && opts.logWeightsOverride.length !== NUM_MAX) {
    errors.push(`로그 가중치는 ${NUM_MAX}개여야 합니다.`);
  }
  if (errors.length > 0) throw new LottoConstraintError(errors.join(' / '));

  const rng = createRng(opts.seed ?? defaultSeed());
  // 모드 D 는 항상 보정 프로필을 쓴다. A·B·C 는 applyAdaptiveProfile 이 켜졌을 때만 쓴다.
  const mode = opts.mode;
  let logw: number[];
  let activeProfile: AdaptiveProfile | null;
  if (opts.logWeightsOverride) {
    logw = [...opts.logWeightsOverride];
    activeProfile = null;
  } else if (mode === 'D') {
    const profile = opts.adaptive ?? neutralProfile();
    logw = mixtureLogWeights(draws, opts.params, opts.includeBonus, profile.modeWeights);
    activeProfile = profile;
  } else {
    logw = modeLogWeights(mode, draws, opts.params, opts.includeBonus);
    activeProfile = opts.applyAdaptiveProfile && opts.adaptive ? opts.adaptive : null;
  }
  if (activeProfile) logw = applyProfileToLogWeights(logw, draws, activeProfile, opts.includeBonus);
  const filters = activeProfile ? applyProfileToFilters(opts.filters, activeProfile) : opts.filters;
  const fixedSet = new Set(opts.fixed);
  const excludedSet = new Set(opts.excluded);
  const pool: number[] = [];
  for (let n = NUM_MIN; n <= NUM_MAX; n++) {
    if (!fixedSet.has(n) && !excludedSet.has(n)) pool.push(n - 1);
  }
  const k = PICK_COUNT - fixedSet.size;
  const levels = relaxationLevels(filters);

  const games: GameResult[] = [];
  const previous: number[][] = [...(opts.previousGames ?? [])];
  const avoidKeys = new Set((opts.avoidGames ?? []).map((g) => [...g].sort((a, b) => a - b).join('-')));

  for (let g = 0; g < opts.nGames; g++) {
    let best: { numbers: number[]; violations: string[]; level: number } | null = null;
    let attempts = 0;
    let found: GameResult | null = null;

    levelLoop: for (let li = 0; li < levels.length; li++) {
      for (let it = 0; it < opts.maxIter; it++) {
        attempts += 1;
        const picked = sampleCombination(logw, pool, k, rng);
        const numbers = [...opts.fixed, ...picked].sort((a, b) => a - b);
        const violations = violationsOf(numbers, levels[li].cfg, previous);
        if (avoidKeys.has(numbers.join('-'))) violations.push('전체 게임과 동일');
        if (opts.extraViolations) violations.push(...opts.extraViolations(numbers));
        if (violations.length === 0) {
          found = {
            numbers,
            mode: opts.mode,
            relaxLevel: li,
            attempts,
            violations: [],
            warnings: dilutionWarnings(numbers),
          };
          break levelLoop;
        }
        if (best === null || violations.length < best.violations.length) {
          best = { numbers, violations, level: li };
        }
      }
    }

    const result: GameResult =
      found ??
      (() => {
        const fallback = best as { numbers: number[]; violations: string[]; level: number };
        return {
          numbers: fallback.numbers,
          mode: opts.mode,
          relaxLevel: fallback.level,
          attempts,
          violations: fallback.violations,
          warnings: dilutionWarnings(fallback.numbers),
        };
      })();

    games.push(result);
    previous.push(result.numbers);
  }
  return games;
}

export function randomCombination(rng: Rng): number[] {
  const pool = Array.from({ length: NUM_MAX }, (_, i) => i + 1);
  for (let i = 0; i < PICK_COUNT; i++) {
    const j = i + Math.floor(rng() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, PICK_COUNT).sort((a, b) => a - b);
}
