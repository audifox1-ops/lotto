import { computeAdaptiveProfile, ZONE_MULTIPLIER_RANGE } from './adaptive';
import {
  BUDGET_MAX_KRW,
  BUDGET_MIN_KRW,
  BUDGET_STEP_KRW,
  COST_PER_GAME,
  DEFAULT_AC_MIN,
  DEFAULT_CONSEC_MAX,
  DEFAULT_MAX_ITER,
  LONG_ABSENCE,
  NUM_MAX,
  PICK_COUNT,
  SLIP_GAMES,
  SLOT_LABELS,
} from './constants';
import { frequency, gapSinceLast, modeAWeights } from './analytics';
import { scoreAntiCrowd } from './deepAnalytics';
import { ZONE_LABELS, zoneOf } from './postmortem';
import {
  applyProfileToFilters,
  DEFAULT_PARAMS,
  defaultFilters,
  generateGames,
  LottoConstraintError,
  nextProbabilities,
  violationsOf,
} from './recommender';
import { createRng, gumbel, type Rng } from './rng';
import type { Draw, FeedbackLog, FilterConfig, GameResult } from './types';

/**
 * 자율 분석·추천 엔진 (Auto-Pilot).
 * 사용자가 전략·가중치를 고르지 않아도, 과거 데이터를 전진 분석해 이번 회차의 빈도 가중 비율과 전략 배분을 자동으로 정한다.
 * 모든 단계는 결정론적이다: 같은 회차 데이터와 피드백 로그가 주어지면 항상 같은 계획이 나온다.
 */

/** 전진 분석에 쓰는 최근 회차 수 (데이터가 적으면 자동으로 줄어든다) */
export const AUTOPILOT_WINDOW = 30;
/** 전진 분석의 학습 회차 하한 (데이터가 적으면 전체의 절반까지 줄어든다) */
const MIN_TRAIN = 50;
const MIN_TRAIN_FLOOR = 10;
/** 빈도 가중 비율 후보 */
export const FREQ_WEIGHT_CANDIDATES = [0.2, 0.35, 0.5, 0.65, 0.8];
export const FREQ_WEIGHT_RANGE: [number, number] = [0.2, 0.8];
/** 국면 진단으로 바꿀 수 있는 최대 폭 (빈도 가중 비율 ±12%p, 구간 가중 ±12%) */
export const REGIME_CLAMP = 0.12;
/** 국면 진단에 쓰는 최근 회차 수 */
export const RECENT_WINDOW = 15;
/** 전략별 최소 탐험 비율. 세 전략 합이 1이 되도록 나머지 55%를 성능에 따라 나눈다. */
export const STRATEGY_FLOOR = 0.15;
/** 같은 용지(5게임) 안에서 허용하는 최대 중복 번호 수 (고정수는 별도로 더한다) */
export const MAX_OVERLAP = 2;
/** 전략 점수를 확률 배분으로 바꿀 때의 softmax 온도 */
const STRATEGY_TEMPERATURE = 0.05;
/** 구조 지표(통과율·위반 수)를 재기 위해 회차마다 뽑는 샘플 게임 수 */
const SAMPLES_PER_TARGET = 8;
/** 소프트 분산 페널티: 기대 출현 횟수를 넘긴 번호의 로그 가중치 감점 계수 */
const DIVERSITY_PENALTY = 0.25;
const SEED_BASE = 20261210;

export const AUTOPILOT_DISCLAIMER =
  '로또는 매 회차 독립 시행 추첨이라 어떤 분석으로도 당첨을 보장할 수 없습니다. 이 계획은 과거 데이터의 편향을 완화하고 번호를 고르게 분산하기 위한 통계적 참고안입니다.';

export type Strategy = 'A' | 'B' | 'C';

/** A: 빈도와 미출현을 섞은 통계 밸런스, B: 역발상 Cold (√ 완화 미출현), C: 직전 회차 기준 마르코프 전이 */
export const STRATEGY_LABEL: Record<Strategy, string> = {
  A: '통계 밸런스',
  B: '역발상 Cold',
  C: '마르코프 체인',
};

export interface RegimeMetric {
  label: string;
  value: string;
}

export interface RegimeSummary {
  /** 국면 요약 태그 */
  tags: string[];
  /** 핵심 수치 3개 */
  metrics: RegimeMetric[];
  /** 현재 장기 미출현 번호 수 ÷ 역대 회차별 평균 (1보다 크면 적체) */
  coldBacklogIndex: number;
  coldCount: number;
  /** 구간별 최근 점유율의 상대 편차 (양수면 과다 출현) */
  zoneDeviation: number[];
  /** 최근 평균 합계 − 역대 평균 합계 */
  sumDrift: number;
}

export interface FeedbackApplied {
  /** 누적 구매 복기가 실제 보정에 반영되었는지 (강도 0 이거나 기록이 없으면 false) */
  applied: boolean;
  rounds: number;
  strength: number;
}

export interface AutoPilotPlan {
  targetRound: number;
  latestRound: number;
  /** 시스템이 자동 결정한 빈도 가중 비율 (0.20~0.80) */
  optimalFreqWeight: number;
  /** 전략 배분 (A·B·C 합 = 1, 각 ≥ 0.15) */
  strategyWeights: Record<Strategy, number>;
  /** 구간 가중 배수 1~10, 11~20, 21~30, 31~40, 41~45 번대 */
  zoneMultipliers: number[];
  sumShift: number;
  minAc: number;
  /** 역대 기본 필터에 보정(합계 중심, 최소 AC, 생일 편중)을 적용한 결과 */
  filters: FilterConfig;
  calibration: {
    windowRounds: number;
    /** 빈도 가중 후보별 전진 분석 평균 점수 (키: 가중 비율) */
    freqScores: Record<string, number>;
    strategyScores: Record<Strategy, number>;
  };
  regimeSummary: RegimeSummary;
  decisionReasons: string[];
  feedbackApplied: FeedbackApplied;
  disclaimer: string;
}

export interface AutoPilotGame extends GameResult {
  /** 용지 번호 (1부터). 1장 = 5게임 */
  slipIndex: number;
  /** 용지 안의 슬롯 라벨 A~E */
  slotLabel: string;
  roleLabel: string;
  rationale: string;
}

export interface AutoPilotOptions {
  /** 예산 (5,000원 ~ 50,000원, 5,000원 단위). 1,000원당 1게임, 5게임당 1장. 기본 5,000원. */
  budgetKrw?: number;
  fixed?: number[];
  excluded?: number[];
  maxIter?: number;
  /** 지정하지 않으면 회차 기반 고정 시드를 쓴다 (같은 계획이면 같은 결과). 다시 뽑기는 다른 시드를 준다. */
  seed?: number;
  /** 당첨금 희석 회피: 이 점수(0~100) 미만의 Anti-Crowd 조합은 만들지 않는다 (max_iter 안에서만 시도). */
  minAntiCrowd?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pct = (v: number) => Math.round(v * 100);
const round2 = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

function normalize(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map((v) => v / total);
}

function sumOf(numbers: number[]): number {
  return numbers.reduce((a, b) => a + b, 0);
}

/* ------------------------------------------------------------ budget */

/** 예산 검증: 5,000원 ~ 50,000원 사이의 5,000원 단위만 허용한다. 문제가 없으면 null. */
/**
 * 추출 회차 번호(추천 버튼을 누를 때마다 1씩 증가)로 생성 시드를 만든다.
 * 같은 조건이어도 누를 때마다 시드가 달라져 새로운 조합이 나온다. 같은 회차 번호는 항상 같은 시드를 준다.
 */
export function extractionSeed(targetRound: number, extraction: number): number {
  return (targetRound * 7919 + extraction * 104729 + 1) >>> 0;
}

export function validateBudget(budgetKrw: number): string | null {
  if (
    !Number.isInteger(budgetKrw) ||
    budgetKrw < BUDGET_MIN_KRW ||
    budgetKrw > BUDGET_MAX_KRW ||
    budgetKrw % BUDGET_STEP_KRW !== 0
  ) {
    return `예산은 ${BUDGET_MIN_KRW.toLocaleString('ko-KR')}원 ~ ${BUDGET_MAX_KRW.toLocaleString('ko-KR')}원 사이에서 ${BUDGET_STEP_KRW.toLocaleString('ko-KR')}원 단위로 선택해야 합니다.`;
  }
  return null;
}

/** 예산 → 게임 수와 용지(영수증) 장 수. 예: 25,000원 → 25게임 · 5장. */
export function budgetLayout(budgetKrw: number): { totalGames: number; slips: number } {
  return { totalGames: budgetKrw / COST_PER_GAME, slips: budgetKrw / (SLIP_GAMES * COST_PER_GAME) };
}

/* ------------------------------------------------------------ distributions */

function balanceDistribution(draws: Draw[], freqWeight: number): number[] {
  return modeAWeights(draws, freqWeight, false);
}

/** 역발상 Cold: 미출현 기간의 √ 완화 가중 */
function coldDistribution(draws: Draw[]): number[] {
  return normalize(gapSinceLast(draws).map((g) => Math.sqrt(g + 1)));
}

/** 마르코프: 직전 회차 번호들의 다음 회차 전이 확률 (라플라스 스무딩) */
function markovDistribution(draws: Draw[]): number[] {
  return nextProbabilities(draws, 1, 0);
}

function strategyDistribution(draws: Draw[], strategy: Strategy, freqWeight: number): number[] {
  if (strategy === 'A') return balanceDistribution(draws, freqWeight);
  if (strategy === 'B') return coldDistribution(draws);
  return markovDistribution(draws);
}

/* --------------------------------------------------------------- regime */

/** 장기 미출현(LONG_ABSENCE 회 이상) 번호 수 (현재 시점) */
function coldCountNow(draws: Draw[]): number {
  return gapSinceLast(draws).filter((g) => g >= LONG_ABSENCE).length;
}

/** 회차마다 장기 미출현 번호 수를 세서 평균낸다 (역대 기준선) */
function coldCountAverage(draws: Draw[]): number {
  const lastSeen = new Array<number>(NUM_MAX).fill(-1);
  let acc = 0;
  draws.forEach((d, t) => {
    for (const n of d.numbers) lastSeen[n - 1] = t;
    let cold = 0;
    for (let i = 0; i < NUM_MAX; i++) {
      const gap = lastSeen[i] < 0 ? t + 1 : t - lastSeen[i];
      if (gap >= LONG_ABSENCE) cold += 1;
    }
    acc += cold;
  });
  return draws.length ? acc / draws.length : 0;
}

/** 구간별 번호 점유율 (합 = 1) */
function zoneShares(draws: Draw[]): number[] {
  const counts = [0, 0, 0, 0, 0];
  let total = 0;
  for (const d of draws) {
    for (const n of d.numbers) {
      counts[zoneOf(n)] += 1;
      total += 1;
    }
  }
  return counts.map((c) => (total ? c / total : 0.2));
}

export interface RegimeDiagnosis {
  summary: RegimeSummary;
  /** 빈도 가중 비율에 더할 보정 (±REGIME_CLAMP 이내) */
  freqShift: number;
  /** 구간별 가중 배수 (±REGIME_CLAMP 이내) */
  zoneMultipliers: number[];
}

/** 최근 RECENT_WINDOW 회차와 역대 전체를 비교해 3가지 국면 지표를 산출한다. */
export function diagnoseRegime(draws: Draw[]): RegimeDiagnosis {
  const recent = draws.slice(-Math.min(RECENT_WINDOW, draws.length));

  const coldCount = coldCountNow(draws);
  const coldAverage = coldCountAverage(draws);
  const coldBacklogIndex = coldAverage > 0 ? coldCount / coldAverage : 1;
  // 미출현 적체가 평소보다 많으면 미출현 쪽 가중을 올리도록 빈도 가중 비율을 낮춘다.
  const freqShift = clamp(-(coldBacklogIndex - 1) * 0.5, -REGIME_CLAMP, REGIME_CLAMP);

  const historyShare = zoneShares(draws);
  const recentShare = zoneShares(recent);
  const zoneDeviation = historyShare.map((h, z) => (h > 0 ? (recentShare[z] - h) / h : 0));
  // 최근에 과다 출현한 구간은 가중을 낮추고, 공백인 구간은 올린다.
  const zoneMultipliers = zoneDeviation.map((d) => 1 - clamp(d * 0.5, -REGIME_CLAMP, REGIME_CLAMP));

  const historyAvgSum = draws.length ? draws.reduce((a, d) => a + sumOf(d.numbers), 0) / draws.length : 0;
  const recentAvgSum = recent.length ? recent.reduce((a, d) => a + sumOf(d.numbers), 0) / recent.length : 0;
  const sumDrift = recentAvgSum - historyAvgSum;

  const topZone = zoneDeviation.reduce((best, d, z) => (Math.abs(d) > Math.abs(zoneDeviation[best]) ? z : best), 0);

  const tags: string[] = [];
  if (coldBacklogIndex >= 1.15) tags.push('미출현 적체');
  else if (coldBacklogIndex <= 0.85) tags.push('미출현 해소 국면');
  else tags.push('미출현 평년 수준');
  if (Math.abs(zoneDeviation[topZone]) >= 0.15) {
    tags.push(`${ZONE_LABELS[topZone]} ${zoneDeviation[topZone] > 0 ? '쏠림' : '공백'}`);
  } else {
    tags.push('구간 균형');
  }
  if (Math.abs(sumDrift) >= 3) tags.push(sumDrift > 0 ? '합계 상향 이동' : '합계 하향 이동');
  else tags.push('합계 안정');

  return {
    summary: {
      tags,
      metrics: [
        {
          label: '장기 미출현 번호',
          value: `${coldCount}개 · 역대 평균 ${coldAverage.toFixed(1)}개 (지수 ${coldBacklogIndex.toFixed(2)})`,
        },
        {
          label: '최다 편차 구간',
          value: `${ZONE_LABELS[topZone]} ${zoneDeviation[topZone] >= 0 ? '+' : ''}${pct(zoneDeviation[topZone])}% (최근 ${recent.length}회)`,
        },
        {
          label: '최근 평균 합계',
          value: `${recentAvgSum.toFixed(1)} · 역대 ${historyAvgSum.toFixed(1)} (편차 ${sumDrift >= 0 ? '+' : ''}${sumDrift.toFixed(1)})`,
        },
      ],
      coldBacklogIndex: round2(coldBacklogIndex),
      coldCount,
      zoneDeviation: zoneDeviation.map(round4),
      sumDrift: round2(sumDrift),
    },
    freqShift: round4(freqShift),
    zoneMultipliers: zoneMultipliers.map(round4),
  };
}

/* ------------------------------------------------------------- walk-forward */

/** 전진 분석 대상 회차 인덱스. 각 대상은 그보다 앞선 회차만으로 예측한다. 데이터가 부족하면 빈 배열. */
export function calibrationTargets(total: number): number[] {
  const minTrain = Math.min(MIN_TRAIN, Math.max(MIN_TRAIN_FLOOR, Math.floor(total / 2)));
  const k = Math.min(AUTOPILOT_WINDOW, total - minTrain);
  if (k < 1) return [];
  return Array.from({ length: k }, (_, i) => total - k + i);
}

/**
 * Gumbel-top-6: 로그 가중치 + Gumbel 노이즈의 상위 6개 = 가중치 비례 비복원 추출 (generateGames 와 같은 방식).
 * 6개만 필요하므로 전체 정렬 대신 상위 6칸을 유지하는 선택으로 처리한다.
 */
function sampleGame(logw: number[], rng: Rng): number[] {
  const topKey = new Array<number>(PICK_COUNT).fill(-Infinity);
  const topIdx = new Array<number>(PICK_COUNT).fill(-1);
  for (let i = 0; i < logw.length; i++) {
    const key = logw[i] + gumbel(rng);
    if (key <= topKey[PICK_COUNT - 1]) continue;
    let pos = PICK_COUNT - 1;
    while (pos > 0 && topKey[pos - 1] < key) {
      topKey[pos] = topKey[pos - 1];
      topIdx[pos] = topIdx[pos - 1];
      pos -= 1;
    }
    topKey[pos] = key;
    topIdx[pos] = i;
  }
  return topIdx.map((i) => i + 1).sort((a, b) => a - b);
}

/** modeAWeights(draws, w) 와 같은 값을, 이미 계산된 빈도·미출현 집계로부터 만든다 (후보마다 다시 세지 않는다). */
function blendFrequency(freqCounts: number[], gapCounts: number[], freqWeight: number): number[] {
  const f = freqCounts.map((v) => v + 1);
  const g = gapCounts.map((v) => v + 1);
  const fs = sumOf(f);
  const gs = sumOf(g);
  return f.map((fv, i) => freqWeight * (fv / fs) + (1 - freqWeight) * (g[i] / gs));
}

/**
 * 한 분포의 대상 회차 점수.
 * - 완전 일치 기대값: 번호별 포함 확률 1-(1-p)^6 을 정답 번호에 합산
 * - ±1 근접 기대값: 정답에는 없지만 정답 번호와 붙어 있는 번호의 포함 확률 합 (가중 0.25)
 * - 구조 보너스: 샘플 게임 중 역대 기본 필터(합계·홀짝·저고·AC·연번)를 모두 통과한 비율 (가중 0.1)
 * - 필터 기각 페널티: 샘플 게임 한 개당 위반 조건 수 (가중 0.1)
 */
function scoreDistribution(p: number[], target: Draw, filters: FilterConfig, seed: number): number {
  const inclusion = p.map((q) => 1 - (1 - q) ** PICK_COUNT);
  const targetSet = new Set(target.numbers);
  let match = 0;
  let near = 0;
  for (const n of target.numbers) match += inclusion[n - 1];
  for (let n = 1; n <= NUM_MAX; n++) {
    if (targetSet.has(n)) continue;
    if (targetSet.has(n - 1) || targetSet.has(n + 1)) near += inclusion[n - 1];
  }

  const rng = createRng(seed);
  const logw = p.map((q) => Math.log(q));
  let pass = 0;
  let violations = 0;
  for (let s = 0; s < SAMPLES_PER_TARGET; s++) {
    const v = violationsOf(sampleGame(logw, rng), filters, []);
    if (v.length === 0) pass += 1;
    violations += v.length;
  }
  return match + 0.25 * near + 0.1 * (pass / SAMPLES_PER_TARGET) - 0.1 * (violations / SAMPLES_PER_TARGET);
}

export interface TargetScores {
  freq: number[];
  cold: number;
  markov: number;
}

/**
 * defaultFilters(train) 와 같은 값을 정렬 없이 한 번의 순회로 계산한다.
 * 전진 분석은 회차마다 학습 구간이 달라 필터를 여러 번 만들어야 하므로 가볍게 유지한다.
 */
export function prefixFilters(train: Draw[]): FilterConfig {
  const n = train.length;
  if (n === 0) return defaultFilters(train);
  const sums = new Array<number>(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const v of train[i].numbers) s += v;
    sums[i] = s;
    total += s;
  }
  const mean = total / n;
  let varAcc = 0;
  for (const s of sums) varAcc += (s - mean) ** 2;
  const std = Math.sqrt(varAcc / n);
  return {
    sumRange: [Math.floor(mean - std), Math.ceil(mean + std)],
    oddRange: [1, 5],
    lowRange: [1, 5],
    minAc: DEFAULT_AC_MIN,
    maxConsecutive: DEFAULT_CONSEC_MAX,
    maxOverlap: null,
  };
}

/**
 * 대상 회차 t 의 후보별 점수. draws.slice(0, t) 만 사용하므로 t 이후 회차는 결과에 영향을 주지 않는다 (누수 없음).
 * 같은 회차의 모든 후보는 같은 난수 시드를 써서 비교가 공정하다.
 */
export function scoreCandidatesAt(draws: Draw[], t: number): TargetScores {
  const train = draws.slice(0, t);
  const target = draws[t];
  const filters = prefixFilters(train);
  const seed = SEED_BASE + t;
  // 학습 구간의 빈도·미출현 집계는 한 번만 계산해 모든 후보가 함께 쓴다.
  const freqCounts = frequency(train);
  const gapCounts = gapSinceLast(train);
  const cold = normalize(gapCounts.map((g) => Math.sqrt(g + 1)));
  const markov = markovDistribution(train);
  return {
    freq: FREQ_WEIGHT_CANDIDATES.map((w) =>
      scoreDistribution(blendFrequency(freqCounts, gapCounts, w), target, filters, seed),
    ),
    cold: scoreDistribution(cold, target, filters, seed),
    markov: scoreDistribution(markov, target, filters, seed),
  };
}

/* ----------------------------------------------------------------- planning */

/**
 * 자동 분석 계획을 만든다. 순서:
 * 1) 전진 분석으로 빈도 가중 비율과 전략 점수를 고른다.
 * 2) 최근 국면을 진단해 빈도 가중 비율과 구간 가중을 ±12% 이내로 보정한다.
 * 3) 누적 구매 복기 로그가 있으면 워밍업 비율에 따라 모드 신뢰도·구간·합계·최소 AC 를 섞는다.
 */
export function analyzeAndBuildPlan(draws: Draw[], feedbackLogs: FeedbackLog[] = []): AutoPilotPlan {
  if (draws.length === 0) throw new LottoConstraintError('분석할 데이터가 없습니다.');
  const sorted = [...draws].sort((a, b) => a.round - b.round);
  const latest = sorted[sorted.length - 1];

  /* 1) 전진 분석 */
  const targets = calibrationTargets(sorted.length);
  const freqTotals = FREQ_WEIGHT_CANDIDATES.map(() => 0);
  let coldTotal = 0;
  let markovTotal = 0;
  for (const t of targets) {
    const s = scoreCandidatesAt(sorted, t);
    s.freq.forEach((v, i) => {
      freqTotals[i] += v;
    });
    coldTotal += s.cold;
    markovTotal += s.markov;
  }
  const k = targets.length || 1;
  const freqMeans = freqTotals.map((v) => v / k);

  // 동점이면 0.5 에 가까운 후보를 고른다 (결정론적 타이브레이크).
  const order = FREQ_WEIGHT_CANDIDATES.map((_, i) => i).sort(
    (a, b) => Math.abs(FREQ_WEIGHT_CANDIDATES[a] - 0.5) - Math.abs(FREQ_WEIGHT_CANDIDATES[b] - 0.5) || a - b,
  );
  let bestIdx = order[0];
  for (const i of order) if (freqMeans[i] > freqMeans[bestIdx] + 1e-12) bestIdx = i;
  const baseFreq = targets.length ? FREQ_WEIGHT_CANDIDATES[bestIdx] : 0.5;

  const strategyScores: Record<Strategy, number> = {
    A: targets.length ? freqMeans[bestIdx] : 0,
    B: targets.length ? coldTotal / k : 0,
    C: targets.length ? markovTotal / k : 0,
  };
  const scoreList = [strategyScores.A, strategyScores.B, strategyScores.C];
  const top = Math.max(...scoreList);
  const expScores = scoreList.map((s) => Math.exp((s - top) / STRATEGY_TEMPERATURE));
  const expSum = expScores.reduce((a, b) => a + b, 0);
  const calibratedStrategy = expScores.map((e) => STRATEGY_FLOOR + (1 - 3 * STRATEGY_FLOOR) * (e / expSum));

  /* 2) 국면 진단 (클램프 ±12%) */
  const regime = diagnoseRegime(sorted);
  const optimalFreqWeight = round2(clamp(baseFreq + regime.freqShift, FREQ_WEIGHT_RANGE[0], FREQ_WEIGHT_RANGE[1]));

  /* 3) 누적 구매 복기 병합. 로그가 없으면 effectiveStrength = 0 이라 아무 변화가 없다. */
  const profile = computeAdaptiveProfile(feedbackLogs);
  const s = profile.effectiveStrength;
  const strategyWeights: Record<Strategy, number> = {
    A: (1 - s) * calibratedStrategy[0] + s * profile.modeWeights.A,
    B: (1 - s) * calibratedStrategy[1] + s * profile.modeWeights.B,
    C: (1 - s) * calibratedStrategy[2] + s * profile.modeWeights.C,
  };
  const zoneMultipliers = regime.zoneMultipliers.map((m, z) =>
    round4(clamp(m * profile.zoneMultipliers[z], ZONE_MULTIPLIER_RANGE[0], ZONE_MULTIPLIER_RANGE[1])),
  );
  const filters = applyProfileToFilters(defaultFilters(sorted), profile);

  /* 근거 문장 */
  const reasons: string[] = [];
  if (targets.length > 0) {
    reasons.push(
      `빈도 가중 ${pct(optimalFreqWeight)}%로 결정: 최근 ${targets.length}회를 각 회차 이전 데이터만으로 맞혀 본 결과(후보 20·35·50·65·80%), ` +
        `기준 후보 ${pct(baseFreq)}%의 평균 점수가 ${freqMeans[bestIdx].toFixed(3)}로 가장 높았습니다.`,
    );
  } else {
    reasons.push('전진 분석에 쓸 회차가 부족해 기본 빈도 가중 50%를 사용했습니다.');
  }
  if (regime.freqShift !== 0) {
    const shift = pct(regime.freqShift);
    reasons.push(
      `미출현 적체 지수 ${regime.summary.coldBacklogIndex.toFixed(2)}: 장기 미출현 ${regime.summary.coldCount}개가 ` +
        `역대 평균보다 ${regime.summary.coldBacklogIndex >= 1 ? '많아' : '적어'} 빈도 가중을 ${shift >= 0 ? '+' : ''}${shift}%p 조정했습니다 (안전 상한 ±12%p).`,
    );
  }
  reasons.push(
    `전략 배분 · 통계 밸런스 ${pct(strategyWeights.A)}% · 역발상 Cold ${pct(strategyWeights.B)}% · 마르코프 ${pct(strategyWeights.C)}% ` +
      `(전진 분석 점수 ${strategyScores.A.toFixed(3)} · ${strategyScores.B.toFixed(3)} · ${strategyScores.C.toFixed(3)}, 전략별 최소 15% 보장).`,
  );
  const topZoneMult = zoneMultipliers.reduce((best, m, z) => (Math.abs(m - 1) > Math.abs(zoneMultipliers[best] - 1) ? z : best), 0);
  if (Math.abs(zoneMultipliers[topZoneMult] - 1) >= 0.01) {
    const m = zoneMultipliers[topZoneMult];
    reasons.push(
      `${ZONE_LABELS[topZoneMult]} 최근 ${RECENT_WINDOW}회 점유율 ` +
        `${regime.summary.zoneDeviation[topZoneMult] >= 0 ? '과다' : '과소'}(${pct(regime.summary.zoneDeviation[topZoneMult])}%) → 구간 가중 ×${m.toFixed(2)}`,
    );
  }
  if (Math.abs(regime.summary.sumDrift) >= 3) {
    reasons.push(
      `최근 평균 합계가 역대보다 ${regime.summary.sumDrift >= 0 ? '+' : ''}${regime.summary.sumDrift.toFixed(1)} 이동했습니다. 참고 지표로만 표시하고 합계 범위는 역대 기준을 따릅니다.`,
    );
  }
  if (s > 0) {
    reasons.push(
      `누적 구매 복기 ${profile.roundsUsed}회 반영 (보정 강도 ${pct(s)}%): 모드 신뢰도·구간 가중·합계 중심·최소 AC 를 학습 결과와 혼합했습니다.`,
    );
  } else {
    reasons.push('누적 구매 복기 기록이 없어 분석 결과만으로 계획을 세웠습니다 (학습 보정 0%).');
  }

  return {
    targetRound: latest.round + 1,
    latestRound: latest.round,
    optimalFreqWeight,
    strategyWeights: {
      A: round4(strategyWeights.A),
      B: round4(strategyWeights.B),
      C: round4(strategyWeights.C),
    },
    zoneMultipliers,
    sumShift: round2(profile.sumShift),
    minAc: profile.minAcThreshold,
    filters,
    calibration: {
      windowRounds: targets.length,
      freqScores: Object.fromEntries(FREQ_WEIGHT_CANDIDATES.map((w, i) => [w.toFixed(2), round4(freqMeans[i])])),
      strategyScores: {
        A: round4(strategyScores.A),
        B: round4(strategyScores.B),
        C: round4(strategyScores.C),
      },
    },
    regimeSummary: regime.summary,
    decisionReasons: reasons,
    feedbackApplied: { applied: s > 0, rounds: profile.roundsUsed, strength: round2(s) },
    disclaimer: AUTOPILOT_DISCLAIMER,
  };
}

/* ------------------------------------------------------------- recommending */

export const ROLE_LABEL = {
  main: '주력 최적 밸런스',
  cold: '장기 미출현 보완',
  markov: '전이 패턴 분산',
} as const;

type RoleKey = keyof typeof ROLE_LABEL;

/** 용지 안 슬롯(A~E)별 역할. A~C 주력 3게임 · D 미출현 보완 1게임 · E 마르코프 분산 1게임. */
export const SLOT_ROLE: RoleKey[] = ['main', 'main', 'main', 'cold', 'markov'];

function mainDistribution(draws: Draw[], plan: AutoPilotPlan): number[] {
  const dA = balanceDistribution(draws, plan.optimalFreqWeight);
  const dB = coldDistribution(draws);
  const dC = markovDistribution(draws);
  const { A, B, C } = plan.strategyWeights;
  return dA.map((_, i) => A * dA[i] + B * dB[i] + C * dC[i]);
}

function roleLogWeights(draws: Draw[], plan: AutoPilotPlan, role: RoleKey): number[] {
  const dist =
    role === 'main' ? mainDistribution(draws, plan) : role === 'cold' ? coldDistribution(draws) : markovDistribution(draws);
  return dist.map((p, i) => Math.log(p) + Math.log(plan.zoneMultipliers[zoneOf(i + 1)]));
}

function roleRationale(role: RoleKey, plan: AutoPilotPlan): string {
  if (role === 'main') {
    const z = plan.zoneMultipliers.reduce((best, m, idx) => (Math.abs(m - 1) > Math.abs(plan.zoneMultipliers[best] - 1) ? idx : best), 0);
    const zoneNote = Math.abs(plan.zoneMultipliers[z] - 1) >= 0.01 ? `${ZONE_LABELS[z]} 보정 반영` : '구간 보정 없음';
    return `자동 산출 빈도가중 ${pct(plan.optimalFreqWeight)}%·${zoneNote}`;
  }
  if (role === 'cold') {
    return `장기 미출현(${LONG_ABSENCE}회 이상) 가중 · 적체 지수 ${plan.regimeSummary.coldBacklogIndex.toFixed(2)}`;
  }
  return '직전 회차 전이 확률 가중 · 주력 조합과 번호 분산';
}

/**
 * 예산만큼의 추천 포트폴리오를 만든다. 게임은 용지(5게임) 단위로 A~E 슬롯에 순서대로 배치된다.
 * - 역할: 각 용지는 주력 3 · 미출현 보완 1 · 마르코프 분산 1 로 구성된다.
 * - 전체에서 완전히 같은 조합은 만들지 않는다 (avoidGames).
 * - 같은 용지 안에서는 게임끼리 최대 2개까지만 겹친다 (고정수 개수만큼 여유를 준다).
 * - 소프트 분산: 기대 출현 횟수를 넘긴 번호는 다음 게임에서 뽑힐 확률을 낮춘다. 고정수는 예외다.
 * - 고정수·제외수와 max_iter 안전장치는 generateGames 가 그대로 지킨다.
 */
export function generateAutoPilotRecommendations(
  draws: Draw[],
  plan: AutoPilotPlan,
  options: AutoPilotOptions = {},
): AutoPilotGame[] {
  const budgetKrw = options.budgetKrw ?? BUDGET_MIN_KRW;
  const budgetError = validateBudget(budgetKrw);
  if (budgetError) throw new LottoConstraintError(budgetError);
  if (draws.length === 0) throw new LottoConstraintError('분석할 데이터가 없습니다.');

  const { totalGames } = budgetLayout(budgetKrw);
  const fixed = options.fixed ?? [];
  const excluded = options.excluded ?? [];
  const maxIter = options.maxIter ?? DEFAULT_MAX_ITER;
  const baseSeed = options.seed ?? SEED_BASE + plan.targetRound;
  const overlapLimit = MAX_OVERLAP + fixed.length;

  const logwByRole: Record<RoleKey, number[]> = {
    main: roleLogWeights(draws, plan, 'main'),
    cold: roleLogWeights(draws, plan, 'cold'),
    markov: roleLogWeights(draws, plan, 'markov'),
  };

  const usage = new Array<number>(NUM_MAX).fill(0);
  const allGames: number[][] = [];
  const out: AutoPilotGame[] = [];

  const latest = draws.reduce((best, d) => (d.round > best.round ? d : best), draws[0]);
  const minAntiCrowd = options.minAntiCrowd;
  const extraViolations =
    minAntiCrowd === undefined
      ? undefined
      : (nums: number[]) =>
          scoreAntiCrowd(nums, latest.numbers).score < minAntiCrowd ? [`Anti-Crowd ${minAntiCrowd}점 미만`] : [];

  for (let g = 0; g < totalGames; g++) {
    const slipIndex = Math.floor(g / SLIP_GAMES) + 1;
    const slot = g % SLIP_GAMES;
    const role = SLOT_ROLE[slot];
    const expected = (g * PICK_COUNT) / NUM_MAX;
    const logw = logwByRole[role].map((lw, i) => lw - DIVERSITY_PENALTY * Math.max(0, usage[i] - expected));
    const slipPrevious = out.filter((x) => x.slipIndex === slipIndex).map((x) => x.numbers);

    const [result] = generateGames(draws, {
      mode: 'D',
      nGames: 1,
      params: DEFAULT_PARAMS,
      fixed,
      excluded,
      filters: { ...plan.filters, maxOverlap: slipPrevious.length > 0 ? overlapLimit : null },
      maxIter,
      includeBonus: false,
      seed: baseSeed + g * 7919,
      logWeightsOverride: logw,
      previousGames: slipPrevious,
      avoidGames: allGames,
      extraViolations,
    });

    for (const n of result.numbers) usage[n - 1] += 1;
    allGames.push(result.numbers);
    out.push({
      ...result,
      mode: 'D',
      slipIndex,
      slotLabel: SLOT_LABELS[slot],
      roleLabel: ROLE_LABEL[role],
      rationale: roleRationale(role, plan),
    });
  }
  return out;
}
