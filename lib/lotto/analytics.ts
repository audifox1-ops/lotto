import { LONG_ABSENCE, LOW_CUTOFF, NUM_MAX, PICK_COUNT } from './constants';
import type { Draw } from './types';

/** 번호 1~45 (index 0 = 1번). 모든 배열 기반 지표는 이 순서를 따른다. */
export const NUMBERS = Array.from({ length: NUM_MAX }, (_, i) => i + 1);

export function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

/** 번호별 출현 횟수. includeBonus 가 true 면 보너스 번호도 함께 센다. */
export function frequency(draws: Draw[], includeBonus = false): number[] {
  const counts = new Array<number>(NUM_MAX).fill(0);
  for (const draw of draws) {
    for (const n of draw.numbers) counts[n - 1] += 1;
    if (includeBonus) counts[draw.bonus - 1] += 1;
  }
  return counts;
}

/** 번호별 마지막 출현 이후 경과 회차 수. 최신 회차에 나왔으면 0, 한 번도 없으면 전체 회차 수. */
export function gapSinceLast(draws: Draw[], includeBonus = false): number[] {
  const total = draws.length;
  const lastIdx = new Array<number>(NUM_MAX).fill(-1);
  draws.forEach((draw, idx) => {
    for (const n of draw.numbers) lastIdx[n - 1] = idx;
    if (includeBonus) lastIdx[draw.bonus - 1] = idx;
  });
  return lastIdx.map((idx) => (idx < 0 ? total : total - 1 - idx));
}

/** 최근 lastN 회차 동안 한 번도 나오지 않은 번호. */
export function absentInRecent(draws: Draw[], lastN: number, includeBonus = false): number[] {
  const window = draws.slice(-Math.max(1, lastN));
  const seen = frequency(window, includeBonus);
  return NUMBERS.filter((_, i) => seen[i] === 0);
}

export interface RankedNumber {
  number: number;
  value: number;
}

/** 값 기준 정렬 후 상위 limit개. 같은 값이면 번호가 작은 쪽이 먼저. */
export function rankNumbers(values: number[], order: 'asc' | 'desc', limit: number): RankedNumber[] {
  const ranked = values.map((value, i) => ({ number: i + 1, value }));
  ranked.sort((a, b) => (order === 'desc' ? b.value - a.value : a.value - b.value) || a.number - b.number);
  return ranked.slice(0, limit);
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export interface SumStats {
  values: number[];
  mean: number;
  std: number;
  lower: number;
  upper: number;
  p10: number;
  p90: number;
  /** μ±σ 구간에 든 회차 비율 (%) */
  withinRatio: number;
}

export function sumStats(draws: Draw[]): SumStats {
  const values = draws.map((d) => sum(d.numbers));
  if (values.length === 0) {
    return { values, mean: 0, std: 0, lower: 0, upper: 0, p10: 0, p90: 0, withinRatio: 0 };
  }
  const mean = sum(values) / values.length;
  const variance = sum(values.map((v) => (v - mean) ** 2)) / values.length;
  const std = Math.sqrt(variance);
  const lower = mean - std;
  const upper = mean + std;
  const sorted = [...values].sort((a, b) => a - b);
  const within = values.filter((v) => v >= lower && v <= upper).length;
  return {
    values,
    mean,
    std,
    lower,
    upper,
    p10: percentile(sorted, 0.1),
    p90: percentile(sorted, 0.9),
    withinRatio: (within / values.length) * 100,
  };
}

/** 홀수 개수 분포 (index = 홀수 개수 0~6). */
export function oddCounts(draws: Draw[]): number[] {
  const out = new Array<number>(PICK_COUNT + 1).fill(0);
  for (const d of draws) out[d.numbers.filter((n) => n % 2 === 1).length] += 1;
  return out;
}

/** 저번호(1~22) 개수 분포 (index 0~6). */
export function lowCounts(draws: Draw[]): number[] {
  const out = new Array<number>(PICK_COUNT + 1).fill(0);
  for (const d of draws) out[d.numbers.filter((n) => n <= LOW_CUTOFF).length] += 1;
  return out;
}

/** 한 조합의 연번 쌍 개수 (정렬 후 인접한 차이가 1인 쌍). */
export function consecutivePairs(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  let pairs = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] === 1) pairs += 1;
  return pairs;
}

/** 연번 쌍 분포: index 0 = 0쌍, 1 = 1쌍, 2 = 2쌍 이상. */
export function consecutiveCounts(draws: Draw[]): number[] {
  const out = [0, 0, 0];
  for (const d of draws) out[Math.min(consecutivePairs(d.numbers), 2)] += 1;
  return out;
}

/** 끝수(일의 자리) 0~9 의 출현 횟수. 모든 회차의 본번호를 센다. */
export function lastDigitCounts(draws: Draw[]): number[] {
  const out = new Array<number>(10).fill(0);
  for (const d of draws) for (const n of d.numbers) out[n % 10] += 1;
  return out;
}

/** 같은 끝수가 두 개 이상 포함된 회차의 비율 (%). */
export function sameLastDigitRatio(draws: Draw[]): number {
  if (draws.length === 0) return 0;
  const hits = draws.filter((d) => {
    const digits = d.numbers.map((n) => n % 10);
    return new Set(digits).size < digits.length;
  }).length;
  return (hits / draws.length) * 100;
}

/**
 * 산술적 복잡도 AC = (6개 번호 쌍 차이의 고유값 개수) - (6 - 1).
 * 예: [1,2,3,4,5,6] -> 0, [1,2,4,7,11,16] -> 7.
 */
export function acValue(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  const diffs = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) diffs.add(sorted[j] - sorted[i]);
  }
  return diffs.size - (sorted.length - 1);
}

/** AC 분포 (index = AC 0~10). */
export function acCounts(draws: Draw[]): number[] {
  const out = new Array<number>(11).fill(0);
  for (const d of draws) out[Math.min(Math.max(acValue(d.numbers), 0), 10)] += 1;
  return out;
}

export function gameMetrics(numbers: number[]) {
  const odd = numbers.filter((n) => n % 2 === 1).length;
  const low = numbers.filter((n) => n <= LOW_CUTOFF).length;
  return {
    sum: sum(numbers),
    odd,
    even: numbers.length - odd,
    low,
    high: numbers.length - low,
    ac: acValue(numbers),
    consecutive: consecutivePairs(numbers),
  };
}

/** 1~31 생일 번호만으로 이루어진 번호 비율 (%). 생일 편중의 간이 지표. */
export function birthdayShare(draws: Draw[]): number {
  const all = draws.flatMap((d) => d.numbers);
  if (all.length === 0) return 0;
  return (all.filter((n) => n <= 31).length / all.length) * 100;
}

/**
 * 인기 조합 패턴 라벨. 비어 있으면 특별한 패턴이 없다.
 * 많은 사람이 고르는 패턴은 1등이 나와도 당첨금이 나눠질 가능성이 높다 (당첨금 희석).
 */
export function patternFlags(numbers: number[]): string[] {
  const sorted = [...numbers].sort((a, b) => a - b);
  const flags: string[] = [];
  if (sorted.every((n) => n <= 31)) flags.push('생일 번호 편중 (모두 1~31)');
  const diffs = sorted.slice(1).map((n, i) => n - sorted[i]);
  if (diffs.length > 0 && diffs.every((d) => d === diffs[0])) flags.push('등차수열 조합');
  if (consecutivePairs(sorted) >= 3) flags.push('연번 3쌍 이상');
  const digitCounts = new Map<number, number>();
  for (const n of sorted) digitCounts.set(n % 10, (digitCounts.get(n % 10) ?? 0) + 1);
  if ([...digitCounts.values()].some((c) => c >= 3)) flags.push('같은 끝수 3개 이상');
  return flags;
}

export function dilutionWarnings(numbers: number[]): string[] {
  return patternFlags(numbers);
}

/** 과거 회차 중 인기 패턴에 해당한 비율과, 그 회차들의 1등 평균 당첨자 수 비교. */
export function dilutionStats(draws: Draw[]) {
  const flagged = draws.filter((d) => patternFlags(d.numbers).length > 0);
  const plain = draws.filter((d) => patternFlags(d.numbers).length === 0);
  const avg = (rows: Draw[]) => {
    const values = rows.map((d) => d.winners[0]).filter((v): v is number => v !== null);
    return values.length ? sum(values) / values.length : null;
  };
  return {
    flaggedShare: draws.length ? (flagged.length / draws.length) * 100 : 0,
    avgFirstWinnersFlagged: avg(flagged),
    avgFirstWinnersPlain: avg(plain),
  };
}

export function summarize(draws: Draw[]) {
  const stats = sumStats(draws);
  const ac = draws.map((d) => acValue(d.numbers));
  return {
    draws: draws.length,
    latestRound: draws.length ? draws[draws.length - 1].round : null,
    sumMean: stats.mean,
    sumStd: stats.std,
    acMean: ac.length ? sum(ac) / ac.length : 0,
  };
}

/** 모드 A 의 번호별 정규화 가중치 (합 = 1). 빈도 비율과 미출현 비율을 alpha 로 섞는다. */
export function modeAWeights(draws: Draw[], alpha: number, includeBonus = false): number[] {
  const freq = frequency(draws, includeBonus).map((v) => v + 1);
  const gap = gapSinceLast(draws, includeBonus).map((v) => v + 1);
  const freqSum = sum(freq);
  const gapSum = sum(gap);
  return freq.map((f, i) => alpha * (f / freqSum) + (1 - alpha) * (gap[i] / gapSum));
}

function topIndices(weights: number[], k: number): Set<number> {
  const order = weights.map((w, i) => ({ w, i })).sort((a, b) => b.w - a.w || a.i - b.i);
  return new Set(order.slice(0, k).map((x) => x.i + 1));
}

export interface DeltaReport {
  addedRounds: number[];
  latestBefore: number | null;
  latestAfter: number | null;
  /** 이전에는 장기 미출현이 아니었는데 이제 장기 미출현이 된 번호 */
  newlyLongAbsent: number[];
  /** 이전에는 장기 미출현이었는데 이제 나온 번호 */
  recovered: number[];
  /** 모드 A 상위 가중치 목록에 새로 들어온 번호 */
  topWeightEntered: number[];
  /** 모드 A 상위 가중치 목록에서 빠진 번호 */
  topWeightLeft: number[];
}

/** 신규 회차 반영 전(prev)과 후(next)의 변화를 요약한다. */
export function computeDelta(prev: Draw[], next: Draw[], topK = 10): DeltaReport {
  const prevRounds = new Set(prev.map((d) => d.round));
  const addedRounds = next.filter((d) => !prevRounds.has(d.round)).map((d) => d.round);
  const latestBefore = prev.length ? Math.max(...prev.map((d) => d.round)) : null;
  const latestAfter = next.length ? Math.max(...next.map((d) => d.round)) : null;

  const gapPrev = gapSinceLast(prev);
  const gapNext = gapSinceLast(next);
  const newlyLongAbsent: number[] = [];
  const recovered: number[] = [];
  NUMBERS.forEach((n, i) => {
    if (gapPrev[i] < LONG_ABSENCE && gapNext[i] >= LONG_ABSENCE) newlyLongAbsent.push(n);
    if (gapPrev[i] >= LONG_ABSENCE && gapNext[i] < LONG_ABSENCE) recovered.push(n);
  });

  const topPrev = topIndices(modeAWeights(prev, 0.5), topK);
  const topNext = topIndices(modeAWeights(next, 0.5), topK);
  const topWeightEntered = [...topNext].filter((n) => !topPrev.has(n)).sort((a, b) => a - b);
  const topWeightLeft = [...topPrev].filter((n) => !topNext.has(n)).sort((a, b) => a - b);

  return {
    addedRounds,
    latestBefore,
    latestAfter,
    newlyLongAbsent,
    recovered,
    topWeightEntered,
    topWeightLeft,
  };
}
