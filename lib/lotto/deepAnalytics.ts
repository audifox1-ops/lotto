/**
 * 심화 통계·확률 분석 엔진. 모든 함수는 순수 함수이며 입력 Draw 배열만 읽는다.
 *
 * 1) analyzeCooccurrence      : 번호 쌍 동반 출현, 향상도(Lift), Poisson 양측 p값, Benjamini-Hochberg q값
 * 2) analyzeStructuralDeep    : 이월수·이웃수·소수·3의 배수·Span·끝수 합, 7×7 용지 공간 패턴
 * 3) analyzeRandomnessDiagnostics : 카이제곱 적합도, 기하 분포 생존 확률, ACF(Lag 1~10), Wald-Wolfowitz 런 검정
 * 4) analyzeCrowdDilution      : 인기 편중 지수(Crowd Index), 자동·수동 배출 교차 분석, Anti-Crowd 점수
 */
import { acValue, consecutivePairs, frequency, gapSinceLast } from './analytics';
import { isRollover, LOW_CUTOFF, NUM_MAX, NUM_MIN, PICK_COUNT, TOTAL_COMBINATIONS, ticketPriceForRound } from './constants';
import { gradeNumbers } from './grading';
import type { Draw } from './types';

/* =====================================================================
 * 수학 유틸 (Lanczos 감마, 정규화 불완전 감마, erfc)
 * ===================================================================== */

/**
 * ln Γ(z). z 를 15 이상으로 올린 뒤 Stirling 급수를 쓴다 (상대 오차 약 1e-14).
 * z < 0.5 는 반사 공식으로 처리한다.
 */
export function lnGamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lnGamma(1 - z);
  let x = z;
  let prod = 1;
  while (x < 15) {
    prod *= x;
    x += 1;
  }
  const inv = 1 / x;
  const inv2 = inv * inv;
  const series = inv * (1 / 12 - inv2 * (1 / 360 - inv2 * (1 / 1260 - inv2 / 1680)));
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + series - Math.log(prod);
}

/** 감마 급수 전개 (x < a + 1 에서 사용) → 정규화 하측 P(a, x) */
function gammaSeries(a: number, x: number): number {
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 0; n < 1000; n++) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}

/** 연분수 (Lentz) → 정규화 상측 Q(a, x) (x ≥ a + 1 에서 사용) */
function gammaContinuedFraction(a: number, x: number): number {
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

/** 정규화 상측 불완전 감마 Q(a, x) = Γ(a, x) / Γ(a). */
export function gammaQ(a: number, x: number): number {
  if (!(a > 0) || Number.isNaN(x)) return Number.NaN;
  if (x <= 0) return 1;
  if (x < a + 1) return Math.max(0, Math.min(1, 1 - gammaSeries(a, x)));
  return Math.max(0, Math.min(1, gammaContinuedFraction(a, x)));
}

/** 보완 오차 함수 erfc(x). Abramowitz-Stegun 7.1.26 (절대 오차 1.5e-7). */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return poly * Math.exp(-x * x);
}

/** 표준정규 두 측 p값 */
export function normalTwoSidedP(z: number): number {
  return Math.min(1, erfc(Math.abs(z) / Math.SQRT2));
}

function logSumExp(a: number, b: number): number {
  if (a === Number.NEGATIVE_INFINITY) return b;
  if (b === Number.NEGATIVE_INFINITY) return a;
  const m = Math.max(a, b);
  return m + Math.log1p(Math.exp(-Math.abs(a - b)));
}

function meanStd(values: number[]): { mean: number; std: number } {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

/** 7×7 복권 용지 좌표. 1번 (0,0), 7번 (0,6), 45번 (6,2). */
export function gridPosition(n: number): { row: number; col: number } {
  return { row: Math.floor((n - 1) / 7), col: (n - 1) % 7 };
}

/* =====================================================================
 * 1) 동반 출현 · 향상도 · Poisson p값 · BH-FDR
 * ===================================================================== */

/** 한 회차에서 두 번호가 함께 나올 확률 = C(43,4)/C(45,6) = (6·5)/(45·44) */
const P_PAIR = (PICK_COUNT * (PICK_COUNT - 1)) / (NUM_MAX * (NUM_MAX - 1));
const PAIR_STRIDE = NUM_MAX + 1;

export interface PairStat {
  a: number;
  b: number;
  observed: number;
  expected: number;
  /** 향상도 = 실제 / 기대 */
  lift: number;
  /** 양측 Poisson 근사 p값 */
  pValue: number;
  /** Benjamini-Hochberg FDR 보정 q값 (q ≥ p) */
  qValue: number;
}

export interface PartnerStat {
  number: number;
  observed: number;
  lift: number;
  pValue: number;
  qValue: number;
}

export interface CooccurrenceResult {
  draws: number;
  pairs: PairStat[];
  topLift: PairStat[];
  bottomLift: PairStat[];
}

/** 동반 출현 분석. 전체 990쌍에 대해 기대값, 향상도, p값, q값을 계산한다. */
export function analyzeCooccurrence(draws: Draw[]): CooccurrenceResult {
  const N = draws.length;
  if (N === 0) return { draws: 0, pairs: [], topLift: [], bottomLift: [] };

  const counts = new Int32Array(PAIR_STRIDE * PAIR_STRIDE);
  for (const d of draws) {
    const s = d.numbers;
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length; j++) {
        const a = Math.min(s[i], s[j]);
        const b = Math.max(s[i], s[j]);
        counts[a * PAIR_STRIDE + b] += 1;
      }
    }
  }

  // 포아송(λ = N·p) 로그 확률질량과 누적 꼬리를 한 번만 만든다. 모든 쌍이 같은 λ 를 쓴다.
  const lambda = N * P_PAIR;
  const logLambda = Math.log(lambda);
  const logFact = new Float64Array(N + 1);
  for (let k = 1; k <= N; k++) logFact[k] = logFact[k - 1] + Math.log(k);
  const logPmf = new Float64Array(N + 1);
  for (let k = 0; k <= N; k++) logPmf[k] = -lambda + k * logLambda - logFact[k];
  const cumLower = new Float64Array(N + 1); // ln P(X ≤ k)
  const cumUpper = new Float64Array(N + 1); // ln P(X ≥ k)
  cumLower[0] = logPmf[0];
  for (let k = 1; k <= N; k++) cumLower[k] = logSumExp(cumLower[k - 1], logPmf[k]);
  cumUpper[N] = logPmf[N];
  for (let k = N - 1; k >= 0; k--) cumUpper[k] = logSumExp(cumUpper[k + 1], logPmf[k]);

  const pairs: PairStat[] = [];
  for (let a = 1; a <= NUM_MAX; a++) {
    for (let b = a + 1; b <= NUM_MAX; b++) {
      const observed = counts[a * PAIR_STRIDE + b];
      const tail = Math.min(Math.exp(cumLower[observed]), Math.exp(cumUpper[observed]));
      const pValue = Math.min(1, 2 * tail);
      pairs.push({
        a,
        b,
        observed,
        expected: lambda,
        lift: lambda > 0 ? observed / lambda : 0,
        pValue,
        qValue: 0,
      });
    }
  }

  // BH: q_(i) = min_{j ≥ i} (m / j) · p_(j), 1 을 넘지 않게 자른다. 항상 q ≥ p.
  const m = pairs.length;
  const order = pairs.map((_, i) => i).sort((x, y) => pairs[x].pValue - pairs[y].pValue);
  let running = 1;
  for (let r = m - 1; r >= 0; r--) {
    const idx = order[r];
    running = Math.min(running, (pairs[idx].pValue * m) / (r + 1));
    pairs[idx].qValue = Math.min(1, running);
  }

  const byLift = [...pairs].sort((x, y) => y.lift - x.lift || y.observed - x.observed);
  return {
    draws: N,
    pairs,
    topLift: byLift.slice(0, 20),
    bottomLift: [...pairs].sort((x, y) => x.lift - y.lift || x.observed - y.observed).slice(0, 20),
  };
}

/** 특정 번호와 가장 자주(Top 10) / 드물게(Bottom 10) 함께 나온 번호 목록. */
export function partnersOf(result: CooccurrenceResult, n: number, k = 10): { mostFrequent: PartnerStat[]; rarest: PartnerStat[] } {
  const partners: PartnerStat[] = [];
  for (const p of result.pairs) {
    if (p.a !== n && p.b !== n) continue;
    partners.push({
      number: p.a === n ? p.b : p.a,
      observed: p.observed,
      lift: p.lift,
      pValue: p.pValue,
      qValue: p.qValue,
    });
  }
  return {
    mostFrequent: [...partners].sort((x, y) => y.observed - x.observed || x.number - y.number).slice(0, k),
    rarest: [...partners].sort((x, y) => x.observed - y.observed || x.number - y.number).slice(0, k),
  };
}

/* =====================================================================
 * 2) 구조 패턴 · 7×7 공간 패턴
 * ===================================================================== */

const PRIMES = new Set([2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43]);
/** 7×7 용지에서 가장자리(행 0·6, 열 0·6)에 놓인 번호 수 (1~45 중 20개) */
const OUTER_NUMBER_COUNT = 20;

export interface GeometryResult {
  /** 7×7 격자별 출현 비율 (전체 출현 대비). 46~49 자리는 번호가 없어 0. */
  grid: number[][];
  rowShare: number[];
  colShare: number[];
  outerShare: number;
  /** 무작위일 때 가장자리 출현 비율 기대값 = 20/45 */
  expectedOuterShare: number;
  /** 회차마다 같은 행(열)에 가장 많이 몰린 개수의 분포 (index = 개수, 0~6) */
  maxRowConcentration: number[];
  maxColConcentration: number[];
}

export interface StructuralResult {
  draws: number;
  carryover: { dist: number[]; mean: number; expectedMean: number; recent: { round: number; count: number }[] };
  neighbor: { dist: number[]; mean: number };
  primes: { dist: number[]; mean: number };
  multiplesOf3: { dist: number[]; mean: number };
  span: { dist: number[]; mean: number; std: number };
  endingSum: { dist: number[]; mean: number; std: number };
  geometry: GeometryResult;
}

function emptyDist(length: number): number[] {
  return new Array<number>(length).fill(0);
}

function distMean(dist: number[]): number {
  const total = dist.reduce((a, b) => a + b, 0);
  return total === 0 ? 0 : dist.reduce((acc, c, k) => acc + k * c, 0) / total;
}

/** 이월수·이웃수·소수·3의 배수·Span·끝수 합, 7×7 공간 패턴을 한 번에 계산한다. */
export function analyzeStructuralDeep(draws: Draw[]): StructuralResult {
  const N = draws.length;
  const carryDist = emptyDist(PICK_COUNT + 1);
  const neighborDist = emptyDist(PICK_COUNT + 1);
  const primeDist = emptyDist(PICK_COUNT + 1);
  const mult3Dist = emptyDist(PICK_COUNT + 1);
  const spanDist = emptyDist(NUM_MAX);
  const endingDist = emptyDist(PICK_COUNT * 9 + 1);
  const maxRowDist = emptyDist(PICK_COUNT + 1);
  const maxColDist = emptyDist(PICK_COUNT + 1);
  const gridCounts: number[][] = Array.from({ length: 7 }, () => new Array<number>(7).fill(0));
  const recent: { round: number; count: number }[] = [];
  const spans: number[] = [];
  const endings: number[] = [];

  for (let t = 0; t < N; t++) {
    const d = draws[t];
    const nums = d.numbers;
    let primes = 0;
    let mult3 = 0;
    let endingSum = 0;
    const rowCount = new Array<number>(7).fill(0);
    const colCount = new Array<number>(7).fill(0);
    for (const n of nums) {
      if (PRIMES.has(n)) primes += 1;
      if (n % 3 === 0) mult3 += 1;
      endingSum += n % 10;
      const { row, col } = gridPosition(n);
      gridCounts[row][col] += 1;
      rowCount[row] += 1;
      colCount[col] += 1;
    }
    primeDist[primes] += 1;
    mult3Dist[mult3] += 1;
    endingDist[endingSum] += 1;
    maxRowDist[Math.max(...rowCount)] += 1;
    maxColDist[Math.max(...colCount)] += 1;
    const span = nums[nums.length - 1] - nums[0];
    spanDist[span] += 1;
    spans.push(span);
    endings.push(endingSum);

    if (t > 0) {
      const prev = new Set(draws[t - 1].numbers);
      const carry = nums.filter((n) => prev.has(n)).length;
      carryDist[carry] += 1;
      if (t >= N - 20) recent.push({ round: d.round, count: carry });

      const neighbors = new Set<number>();
      for (const x of prev) {
        if (x - 1 >= 1 && !prev.has(x - 1)) neighbors.add(x - 1);
        if (x + 1 <= NUM_MAX && !prev.has(x + 1)) neighbors.add(x + 1);
      }
      neighborDist[nums.filter((n) => neighbors.has(n)).length] += 1;
    }
  }

  const totalAppearances = N * PICK_COUNT;
  const grid = gridCounts.map((row) => row.map((c) => (totalAppearances ? c / totalAppearances : 0)));
  const rowShare = gridCounts.map((row) => (totalAppearances ? row.reduce((a, b) => a + b, 0) / totalAppearances : 0));
  const colShare = Array.from({ length: 7 }, (_, c) =>
    totalAppearances ? gridCounts.reduce((acc, row) => acc + row[c], 0) / totalAppearances : 0,
  );
  let outerCount = 0;
  gridCounts.forEach((row, r) => row.forEach((c, k) => {
    if (r === 0 || r === 6 || k === 0 || k === 6) outerCount += c;
  }));

  const spanStats = meanStd(spans);
  const endingStats = meanStd(endings);
  return {
    draws: N,
    carryover: {
      dist: carryDist,
      mean: distMean(carryDist),
      expectedMean: (PICK_COUNT * PICK_COUNT) / NUM_MAX,
      recent,
    },
    neighbor: { dist: neighborDist, mean: distMean(neighborDist) },
    primes: { dist: primeDist, mean: distMean(primeDist) },
    multiplesOf3: { dist: mult3Dist, mean: distMean(mult3Dist) },
    span: { dist: spanDist, mean: spanStats.mean, std: spanStats.std },
    endingSum: { dist: endingDist, mean: endingStats.mean, std: endingStats.std },
    geometry: {
      grid,
      rowShare,
      colShare,
      outerShare: totalAppearances ? outerCount / totalAppearances : 0,
      expectedOuterShare: OUTER_NUMBER_COUNT / NUM_MAX,
      maxRowConcentration: maxRowDist,
      maxColConcentration: maxColDist,
    },
  };
}

/* =====================================================================
 * 3) 무작위성 검정
 * ===================================================================== */

export interface ChiSquareResult {
  statistic: number;
  df: number;
  expectedPerNumber: number;
  pValue: number;
  verdict: string;
}

/** 균등 분포 카이제곱 적합도 검정 (df = 칸 수 − 1). */
export function chiSquareUniform(counts: number[]): ChiSquareResult {
  const total = counts.reduce((a, b) => a + b, 0);
  const k = counts.length;
  const df = k - 1;
  if (total === 0 || k < 2) {
    return { statistic: 0, df, expectedPerNumber: 0, pValue: 1, verdict: '데이터가 부족해 검정할 수 없습니다.' };
  }
  const expected = total / k;
  const statistic = counts.reduce((acc, o) => acc + (o - expected) ** 2 / expected, 0);
  const pValue = gammaQ(df / 2, statistic / 2);
  const verdict =
    pValue >= 0.05
      ? '균등 분포에서 벗어났다고 보기 어렵습니다 (p ≥ 0.05). 정상적인 무작위 변동 범위입니다.'
      : '균등 분포에서 유의하게 벗어났습니다 (p < 0.05). 다만 45개 번호를 동시에 보면 우연히 낮은 p값이 나올 수 있으니 해석은 신중히 하세요.';
  return { statistic, df, expectedPerNumber: expected, pValue, verdict };
}

export type RarityGrade = '정상' | '주의(상위 15%)' | '희귀(상위 5%)';

export interface WaitingRow {
  number: number;
  gap: number;
  /** 기하 분포 생존 확률 (1 − p)^gap, p = 6/45 */
  survival: number;
  grade: RarityGrade;
}

/** 번호별 현재 미출현 기간의 생존 확률과 희귀도 등급. 생존 확률이 작을수록(오래 안 나올수록) 희귀하다. */
export function analyzeWaitingTimes(draws: Draw[], includeBonus = false): { p: number; rows: WaitingRow[] } {
  const p = PICK_COUNT / NUM_MAX;
  const gaps = gapSinceLast(draws, includeBonus);
  const rows: WaitingRow[] = gaps.map((gap, i) => {
    const survival = (1 - p) ** gap;
    const grade: RarityGrade = survival <= 0.05 ? '희귀(상위 5%)' : survival <= 0.15 ? '주의(상위 15%)' : '정상';
    return { number: i + 1, gap, survival, grade };
  });
  rows.sort((x, y) => x.survival - y.survival || x.number - y.number);
  return { p, rows };
}

export interface AcfPoint {
  lag: number;
  r: number;
  /** 95% 신뢰 경계 = ±1.96/√N */
  bound: number;
  significant: boolean;
}

/** 시계열 자기상관 (Lag 1..maxLag). 표본 자기상관은 항상 [-1, 1] 범위이다. */
export function autocorrelation(series: number[], maxLag = 10): AcfPoint[] {
  const n = series.length;
  const { mean } = meanStd(series);
  const denom = series.reduce((acc, x) => acc + (x - mean) ** 2, 0);
  const bound = n > 0 ? 1.96 / Math.sqrt(n) : 0;
  const out: AcfPoint[] = [];
  for (let lag = 1; lag <= maxLag; lag++) {
    let num = 0;
    for (let t = 0; t + lag < n; t++) num += (series[t] - mean) * (series[t + lag] - mean);
    const r = denom > 0 ? num / denom : 0;
    out.push({ lag, r, bound, significant: Math.abs(r) > bound });
  }
  return out;
}

export interface RunsResult {
  /** 중앙값과 같은 값(동점)은 제외한 뒤 센 결과 */
  n1: number;
  n2: number;
  runs: number;
  expectedRuns: number;
  z: number;
  pValue: number;
}

/** Wald-Wolfowitz 런 검정: 중앙값 위·아래의 연속 구간 수가 무작위인지 본다. */
export function runsTest(series: number[]): RunsResult {
  if (series.length < 2) return { n1: 0, n2: 0, runs: 0, expectedRuns: 0, z: 0, pValue: 1 };
  const med = median(series);
  const signs = series.filter((v) => v !== med).map((v) => v > med);
  const n1 = signs.filter(Boolean).length;
  const n2 = signs.length - n1;
  const n = n1 + n2;
  if (n1 === 0 || n2 === 0 || n < 2) return { n1, n2, runs: 0, expectedRuns: 0, z: 0, pValue: 1 };
  let runs = 1;
  for (let i = 1; i < n; i++) if (signs[i] !== signs[i - 1]) runs += 1;
  const expectedRuns = (2 * n1 * n2) / n + 1;
  const variance = (2 * n1 * n2 * (2 * n1 * n2 - n)) / (n * n * (n - 1));
  const z = variance > 0 ? (runs - expectedRuns) / Math.sqrt(variance) : 0;
  return { n1, n2, runs, expectedRuns, z, pValue: normalTwoSidedP(z) };
}

export interface SeriesDiagnostic {
  acf: AcfPoint[];
  runs: RunsResult;
}

export interface RandomnessResult {
  draws: number;
  chiSquare: ChiSquareResult;
  waiting: { p: number; rows: WaitingRow[] };
  /** 회차별 총합, 홀수 개수, 고번호(23 이상) 개수 시계열 진단 */
  series: { sum: SeriesDiagnostic; odd: SeriesDiagnostic; high: SeriesDiagnostic };
}

export function analyzeRandomnessDiagnostics(draws: Draw[], includeBonus = false): RandomnessResult {
  const freq = frequency(draws, includeBonus);
  const sums = draws.map((d) => d.numbers.reduce((a, b) => a + b, 0));
  const odds = draws.map((d) => d.numbers.filter((n) => n % 2 === 1).length);
  const highs = draws.map((d) => d.numbers.filter((n) => n > LOW_CUTOFF).length);
  const diag = (s: number[]): SeriesDiagnostic => ({ acf: autocorrelation(s, 10), runs: runsTest(s) });
  return {
    draws: draws.length,
    chiSquare: chiSquareUniform(freq),
    waiting: analyzeWaitingTimes(draws, includeBonus),
    series: { sum: diag(sums), odd: diag(odds), high: diag(highs) },
  };
}

/* =====================================================================
 * 4) 인기 편중 · 자동·수동 교차 · Anti-Crowd
 * ===================================================================== */

/** 3등 당첨 조합 수 (기대 당첨자 산출에 쓰는 값) */
const THIRD_PRIZE_COMBOS = 234;

export interface ComboFeatures {
  /** 1~31 생일 번호 개수 */
  birthday: number;
  odd: number;
  sum: number;
  ac: number;
  consecutive: number;
  /** 5의 배수 개수 */
  fives: number;
  /** 7×7 용지에서 같은 행·열에 몰린 최대 개수 */
  lineMax: number;
}

export function comboFeatures(numbers: number[]): ComboFeatures {
  const rowCount = new Array<number>(7).fill(0);
  const colCount = new Array<number>(7).fill(0);
  for (const n of numbers) {
    const { row, col } = gridPosition(n);
    rowCount[row] += 1;
    colCount[col] += 1;
  }
  return {
    birthday: numbers.filter((n) => n <= 31).length,
    odd: numbers.filter((n) => n % 2 === 1).length,
    sum: numbers.reduce((a, b) => a + b, 0),
    ac: acValue(numbers),
    consecutive: consecutivePairs(numbers),
    fives: numbers.filter((n) => n % 5 === 0).length,
    lineMax: Math.max(...rowCount, ...colCount),
  };
}

function averageFeatures(list: ComboFeatures[]): ComboFeatures | null {
  if (list.length === 0) return null;
  const keys: (keyof ComboFeatures)[] = ['birthday', 'odd', 'sum', 'ac', 'consecutive', 'fives', 'lineMax'];
  const out = {} as ComboFeatures;
  for (const k of keys) out[k] = list.reduce((acc, f) => acc + f[k], 0) / list.length;
  return out;
}

export interface CrowdRow {
  round: number;
  ticketPrice: number;
  ticketsSold: number;
  firstWinners: number;
  thirdWinners: number | null;
  crowdIndex1st: number | null;
  crowdIndex3rd: number | null;
  rollover: boolean;
  features: ComboFeatures;
}

export type EraFilter = 'all' | 'since88' | 'since401';

function eraAccepts(round: number, era: EraFilter): boolean {
  if (era === 'since88') return round >= 88;
  if (era === 'since401') return round >= 401;
  return true;
}

/** 한 회차의 인기 편중 지수. 판매 금액이 없거나 1등 당첨자 값이 없으면 null. */
export function crowdForDraw(d: Draw): { ticketsSold: number; crowdIndex1st: number | null; crowdIndex3rd: number | null } | null {
  if (d.totalSales === null || d.totalSales <= 0) return null;
  const firstWinners = d.winners[0];
  if (firstWinners === null) return null;
  const ticketsSold = d.totalSales / ticketPriceForRound(d.round);
  const expected1st = ticketsSold / TOTAL_COMBINATIONS;
  const expected3rd = (ticketsSold * THIRD_PRIZE_COMBOS) / TOTAL_COMBINATIONS;
  const thirdWinners = d.winners[2];
  const rollover = isRollover(d);
  return {
    ticketsSold,
    // 이월 회차(1등 0명)는 편중 지수 비교에서 제외한다 (기대치 대비 0이라 의미가 없다).
    crowdIndex1st: rollover || expected1st <= 0 ? null : firstWinners / expected1st,
    crowdIndex3rd: rollover || expected3rd <= 0 || thirdWinners === null ? null : thirdWinners / expected3rd,
  };
}

export interface CrowdGroup {
  count: number;
  avgFeatures: ComboFeatures | null;
  avgCrowdIndex3rd: number | null;
}

export interface ManualBiasResult {
  /** 자동·수동 배출 수가 기록된 회차가 하나라도 있는지 */
  available: boolean;
  withData: number;
  manualHeavy: CrowdGroup;
  autoHeavy: CrowdGroup;
}

export interface CrowdResult {
  era: EraFilter;
  rows: CrowdRow[];
  /** 3등 편중 지수가 높은(인기 편중) 상위 회차 */
  crowded: CrowdGroup;
  /** 3등 편중 지수가 낮은(희소 고액) 하위 회차 */
  rare: CrowdGroup;
  manual: ManualBiasResult;
}

export function analyzeCrowdDilution(draws: Draw[], era: EraFilter = 'all'): CrowdResult {
  const inEra = draws.filter((d) => eraAccepts(d.round, era));
  const rows: CrowdRow[] = [];
  for (const d of inEra) {
    const c = crowdForDraw(d);
    if (!c) continue;
    rows.push({
      round: d.round,
      ticketPrice: ticketPriceForRound(d.round),
      ticketsSold: c.ticketsSold,
      firstWinners: d.winners[0] ?? 0,
      thirdWinners: d.winners[2],
      crowdIndex1st: c.crowdIndex1st,
      crowdIndex3rd: c.crowdIndex3rd,
      rollover: isRollover(d),
      features: comboFeatures(d.numbers),
    });
  }

  const valid = rows.filter((r) => r.crowdIndex3rd !== null) as (CrowdRow & { crowdIndex3rd: number })[];
  const byIndex = [...valid].sort((x, y) => y.crowdIndex3rd - x.crowdIndex3rd || x.round - y.round);
  const k = Math.min(15, Math.floor(byIndex.length / 2));
  const summarize = (list: (CrowdRow & { crowdIndex3rd: number })[]): CrowdGroup => ({
    count: list.length,
    avgFeatures: averageFeatures(list.map((r) => r.features)),
    avgCrowdIndex3rd: list.length ? list.reduce((a, r) => a + r.crowdIndex3rd, 0) / list.length : null,
  });

  return {
    era,
    rows,
    crowded: summarize(byIndex.slice(0, k)),
    rare: summarize(byIndex.slice(byIndex.length - k)),
    manual: manualBias(inEra),
  };
}

/** 1등 당첨자 중 수동(또는 자동) 비율이 절반 이상인 회차끼리 조합 특성을 비교한다. */
function manualBias(draws: Draw[]): ManualBiasResult {
  const withData = draws.filter((d) => d.manualWinners != null || d.autoWinners != null).length;
  const manualList: Draw[] = [];
  const autoList: Draw[] = [];
  for (const d of draws) {
    const first = d.winners[0];
    if (first === null || first <= 0) continue;
    if (d.manualWinners != null && d.manualWinners / first >= 0.5) manualList.push(d);
    if (d.autoWinners != null && d.autoWinners / first >= 0.5) autoList.push(d);
  }
  const summarize = (list: Draw[]): CrowdGroup => {
    const crowd = list.map((d) => crowdForDraw(d)?.crowdIndex3rd ?? null).filter((v): v is number => v !== null);
    return {
      count: list.length,
      avgFeatures: averageFeatures(list.map((d) => comboFeatures(d.numbers))),
      avgCrowdIndex3rd: crowd.length ? crowd.reduce((a, b) => a + b, 0) / crowd.length : null,
    };
  };
  return {
    available: withData > 0,
    withData,
    manualHeavy: summarize(manualList),
    autoHeavy: summarize(autoList),
  };
}

export interface AntiCrowdResult {
  /** 0~100. 높을수록 군중과 겹칠 가능성이 낮다 (당첨 시 당첨금 희석 위험이 적다). */
  score: number;
  grade: '희소 우수' | '보통' | '희석 주의';
  reasons: string[];
}

/**
 * 조합의 Anti-Crowd 점수. 흔히 고르는 패턴이 많을수록 감점한다.
 * 감점: 생일 번호 5~6개 집중 −20, 같은 행·열 4개 이상 −15, 대각선 직선 4개 이상 −10,
 *       5의 배수 3개 이상 −10, 등차수열 −10, 38~45 공백 −10, 직전 회차 3개 이상 중복 −10.
 */
export function scoreAntiCrowd(numbers: number[], latest?: number[] | { numbers: number[] } | null): AntiCrowdResult {
  const nums = [...numbers].sort((a, b) => a - b);
  const reasons: string[] = [];
  let penalty = 0;
  const penalize = (points: number, reason: string) => {
    penalty += points;
    reasons.push(reason);
  };

  const birthday = nums.filter((n) => n <= 31).length;
  if (birthday >= 5) penalize(20, `생일 번호(1~31)가 ${birthday}개로 많습니다. 많은 사람이 고르는 범위입니다`);

  const rowCount = new Array<number>(7).fill(0);
  const colCount = new Array<number>(7).fill(0);
  let diagMain = 0;
  let diagAnti = 0;
  for (const n of nums) {
    const { row, col } = gridPosition(n);
    rowCount[row] += 1;
    colCount[col] += 1;
    if (row === col) diagMain += 1;
    if (row + col === 6) diagAnti += 1;
  }
  const lineMax = Math.max(...rowCount, ...colCount);
  if (lineMax >= 4) penalize(15, `용지 한 줄(가로·세로)에 ${lineMax}개가 몰렸습니다. OMR 줄 긋기 패턴입니다`);
  if (Math.max(diagMain, diagAnti) >= 4) penalize(10, '용지 대각선 방향으로 4개 이상 놓였습니다');

  const fives = nums.filter((n) => n % 5 === 0).length;
  if (fives >= 3) penalize(10, `5의 배수가 ${fives}개 포함되어 있습니다`);

  const set = new Set(nums);
  let hasAp = false;
  for (let i = 0; i < nums.length && !hasAp; i++) {
    for (let j = i + 1; j < nums.length && !hasAp; j++) {
      if (set.has(2 * nums[j] - nums[i])) hasAp = true;
    }
  }
  if (hasAp) penalize(10, '같은 간격으로 늘어선 등차수열 패턴이 있습니다');

  if (!nums.some((n) => n >= 38)) penalize(10, '38~45 고번호가 하나도 없습니다. 고번호 구간이 비어 있는 조합입니다');

  const latestNumbers = latest == null ? null : Array.isArray(latest) ? latest : latest.numbers;
  if (latestNumbers) {
    const overlap = nums.filter((n) => latestNumbers.includes(n)).length;
    if (overlap >= 3) penalize(10, `직전 회차 번호와 ${overlap}개가 겹칩니다. 최근 회차 번호에 쏠린 조합입니다`);
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade: AntiCrowdResult['grade'] = score >= 70 ? '희소 우수' : score >= 40 ? '보통' : '희석 주의';
  if (reasons.length === 0) reasons.push('대중이 자주 고르는 패턴이 발견되지 않았습니다.');
  return { score, grade, reasons };
}

/* =====================================================================
 * 통합 실행
 * ===================================================================== */

export interface DeepAnalyticsResult {
  cooccurrence: CooccurrenceResult;
  structural: StructuralResult;
  randomness: RandomnessResult;
  crowd: CrowdResult;
}

/** 네 엔진을 한 번에 실행한다. 1,253회차 기준 150ms 이내를 목표로 한다. */
export function runDeepAnalytics(draws: Draw[], options: { crowdEra?: EraFilter; includeBonus?: boolean } = {}): DeepAnalyticsResult {
  return {
    cooccurrence: analyzeCooccurrence(draws),
    structural: analyzeStructuralDeep(draws),
    randomness: analyzeRandomnessDiagnostics(draws, options.includeBonus ?? false),
    crowd: analyzeCrowdDilution(draws, options.crowdEra ?? 'all'),
  };
}

/* =====================================================================
 * 순서통계량 다변량 무작위성 검정 (Coronel-Brizio 형식)
 * 각 회차의 오름차순 본번호 Y(1)<…<Y(6) 평균 벡터가 이론 평균 μ_i = i(N+1)/(k+1) = 46i/7 와
 * 같은지 본다. 공분산 V 의 역행렬은 V⁻¹ = (28/897)·T 이며, T 는 대각 2(양 끝 1)·비대각 −1 인
 * 3중대각 행렬이다 (N=45, k=6 의 정확한 공분산을 열거로 계산해 확인함, tests/notebookUpgrades.test.ts 참고).
 * M = n·dᵀV⁻¹d = (28n/897)(d₁² + Σ(dᵢ₊₁−dᵢ)² + d₆²) 는 귀무가설에서 근사적으로 χ²(6) 을 따른다.
 * ===================================================================== */

/** 로또 6/45 순서통계량의 이론 평균 μ_i = i·(N+1)/(k+1), N=45, k=6 */
export const ORDER_STAT_THEORY_MEAN: number[] = Array.from({ length: PICK_COUNT }, (_, i) => ((i + 1) * (NUM_MAX + 1)) / (PICK_COUNT + 1));

/** V⁻¹ = c·T 에서 쓰는 상수 c = 28/897 */
export const ORDER_STAT_CONSTANT = 28 / 897;

export interface OrderStatTest {
  /** 검정에 쓴 회차 수 */
  n: number;
  /** 검정 통계량 M */
  statistic: number;
  /** 자유도 (위치 수 k = 6) */
  df: number;
  /** 귀무가설(균등 무작위) 아래 χ²(6) 상측 p-value */
  pValue: number;
  /** 위치별(1~6번째 공) 실측 평균 */
  meanByPosition: number[];
  /** 위치별 이론 평균 */
  theoryByPosition: number[];
  /** 위치별 편차 d_i = 실측 − 이론 */
  deviationByPosition: number[];
  verdict: string;
}

/**
 * 순서통계량 다변량 검정. 회차가 없으면 M = 0, p = 1 을 돌려준다.
 * 같은 p-value 를 얻으려면 검정 표본은 독립 시행 추첨이어야 한다는 가정이 필요하다.
 */
/** 위치별 평균(길이 6)과 표본 수 n 으로 M 과 p-value 를 계산한다. 평균이 이론값과 같으면 M = 0, p = 1. */
export function orderStatisticFromMeans(
  meanByPosition: number[],
  n: number,
): { statistic: number; df: number; pValue: number; deviationByPosition: number[] } {
  const deviationByPosition = meanByPosition.map((m, i) => m - ORDER_STAT_THEORY_MEAN[i]);
  const d = deviationByPosition;
  let quad = d[0] * d[0] + d[PICK_COUNT - 1] * d[PICK_COUNT - 1];
  for (let i = 0; i < PICK_COUNT - 1; i++) quad += (d[i + 1] - d[i]) ** 2;
  const statistic = n * ORDER_STAT_CONSTANT * quad;
  const df = PICK_COUNT;
  const pValue = n > 0 ? gammaQ(df / 2, statistic / 2) : 1;
  return { statistic, df, pValue, deviationByPosition };
}

export function computeOrderStatisticTest(draws: Draw[]): OrderStatTest {
  const sorted = draws
    .map((d) => [...d.numbers].sort((a, b) => a - b))
    .filter((v) => v.length === PICK_COUNT);
  const n = sorted.length;
  const sums = new Array<number>(PICK_COUNT).fill(0);
  for (const v of sorted) for (let i = 0; i < PICK_COUNT; i++) sums[i] += v[i];
  const meanByPosition = sums.map((s) => (n > 0 ? s / n : 0));
  const { statistic, df, pValue, deviationByPosition } = orderStatisticFromMeans(meanByPosition, n);
  const verdict =
    pValue >= 0.05
      ? '순서통계량 평균이 이론 기대치와 유의하게 다르지 않습니다 (p ≥ 0.05). 균등 무작위 추첨과 양립합니다.'
      : '순서통계량 평균이 이론 기대치에서 유의하게 벗어났습니다 (p < 0.05). 다중 검정과 표본 수를 함께 고려해 신중히 해석하세요.';
  return { n, statistic, df, pValue, meanByPosition, theoryByPosition: [...ORDER_STAT_THEORY_MEAN], deviationByPosition, verdict };
}

/* =====================================================================
 * 당첨금 희석 이상치 탐색기 (Y_proxy Z-Score)
 * Y_proxy = 1등 당첨자 수 ÷ 판매 장수. 판매 장수는 회차별 게임 가격(1~87회 2,000원, 88회~ 1,000원)으로 나눈다.
 * (기존 crowdForDraw 와 같은 기준이며, 1000원 고정 나눗셈은 1~87회에서 판매 장수를 두 배로 잡는 오류가 된다.)
 * ===================================================================== */

export const DILUTION_Z_THRESHOLD = 2.5;

export interface DilutionRow {
  round: number;
  yProxy: number;
  z: number;
  firstWinners: number;
  totalSales: number;
  firstPrize: number | null;
  birthdayCount: number;
  ac: number;
  antiCrowdScore: number;
}

export interface DilutionGroupProfile {
  count: number;
  avgBirthday: number;
  avgAc: number;
  avgAntiCrowd: number;
  /** 1등 1인당 당첨금 평균 (당첨금이 기록된 회차만) */
  avgFirstPrize: number | null;
}

export interface DilutionOutlierResult {
  /** Y_proxy 를 계산할 수 있었던 회차 수 */
  eligible: number;
  mean: number;
  sd: number;
  threshold: number;
  /** Z > threshold 인 회차 (Z 내림차순) */
  outliers: DilutionRow[];
  /** 1등 1명이 전부 가져간 회차 (독식) */
  solo: DilutionRow[];
  groups: {
    outlier: DilutionGroupProfile;
    rest: DilutionGroupProfile;
    solo: DilutionGroupProfile;
  };
}

function profileOf(rows: { birthdayCount: number; ac: number; antiCrowdScore: number; firstPrize: number | null }[]): DilutionGroupProfile {
  const count = rows.length;
  if (count === 0) return { count: 0, avgBirthday: 0, avgAc: 0, avgAntiCrowd: 0, avgFirstPrize: null };
  const mean = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0) / count;
  const prizes = rows.map((r) => r.firstPrize).filter((v): v is number => v !== null);
  return {
    count,
    avgBirthday: mean((r) => r.birthdayCount),
    avgAc: mean((r) => r.ac),
    avgAntiCrowd: mean((r) => r.antiCrowdScore),
    avgFirstPrize: prizes.length ? prizes.reduce((a, b) => a + b, 0) / prizes.length : null,
  };
}

/**
 * 판매 금액과 1등 당첨자 수가 모두 있는 회차에서 Y_proxy 의 Z-Score 를 구하고,
 * Z > 2.5 인 이상치와 1등 독식 회차의 특성(생일 번호 수, AC, Anti-Crowd 점수, 1인당 1등 당첨금)을 비교한다.
 */
export function computeDilutionOutliers(draws: Draw[]): DilutionOutlierResult {
  const sortedDraws = [...draws].sort((a, b) => a.round - b.round);
  const prevNumbers = new Map<number, number[]>();
  for (let i = 1; i < sortedDraws.length; i++) prevNumbers.set(sortedDraws[i].round, sortedDraws[i - 1].numbers);

  const base = sortedDraws.flatMap((d) => {
    if (d.totalSales === null || d.totalSales <= 0) return [];
    const firstWinners = d.winners[0];
    if (firstWinners === null) return [];
    const tickets = d.totalSales / ticketPriceForRound(d.round);
    if (!(tickets > 0)) return [];
    const nums = [...d.numbers].sort((a, b) => a - b);
    const prize = d.winAmounts[0];
    return [
      {
        round: d.round,
        yProxy: firstWinners / tickets,
        firstWinners,
        totalSales: d.totalSales,
        firstPrize: prize === null || prize === undefined ? null : prize,
        birthdayCount: nums.filter((n) => n <= 31).length,
        ac: acValue(nums),
        antiCrowdScore: scoreAntiCrowd(nums, prevNumbers.get(d.round) ?? null).score,
      },
    ];
  });

  const eligible = base.length;
  const mean = eligible > 0 ? base.reduce((a, r) => a + r.yProxy, 0) / eligible : 0;
  const sd = eligible > 1 ? Math.sqrt(base.reduce((a, r) => a + (r.yProxy - mean) ** 2, 0) / (eligible - 1)) : 0;
  const withZ: DilutionRow[] = base.map((r) => ({ ...r, z: sd > 0 ? (r.yProxy - mean) / sd : 0 }));

  const outliers = withZ.filter((r) => r.z > DILUTION_Z_THRESHOLD).sort((a, b) => b.z - a.z);
  const solo = withZ.filter((r) => r.firstWinners === 1).sort((a, b) => a.round - b.round);
  const outlierRounds = new Set(outliers.map((r) => r.round));
  const rest = withZ.filter((r) => !outlierRounds.has(r.round));

  return {
    eligible,
    mean,
    sd,
    threshold: DILUTION_Z_THRESHOLD,
    outliers,
    solo,
    groups: { outlier: profileOf(outliers), rest: profileOf(rest), solo: profileOf(solo) },
  };
}

/* =====================================================================
 * 내 번호 이력 조회 (1~5등 일치 이력)
 * ===================================================================== */

export interface CombinationHistoryHit {
  round: number;
  /** 등수 0 = 낙첨 (최고 일치 회차 목록에서만 쓰인다) */
  rank: 0 | 1 | 2 | 3 | 4 | 5;
  matches: number;
  bonusHit: boolean;
}

export interface CombinationHistory {
  numbers: number[];
  totalDraws: number;
  /** 등수별 역대 횟수. index 1~5 = 1~5등 (index 0 은 낙첨이라 세지 않는다) */
  rankCounts: number[];
  /** 역대 최고 일치 개수 (0~6) */
  bestMatches: number;
  /** 최고 일치 회차 목록 (최신 회차 먼저, 최대 20개). 최고 일치가 2개면 2개 일치 회차가 모두 들어간다. */
  bestRounds: CombinationHistoryHit[];
  /** 1~5등에 한 번이라도 든 회차 (최신 회차 먼저) */
  hits: CombinationHistoryHit[];
}

/** 입력 6개 조합이 역대 회차와 몇 개 맞았는지, 1~5등 이력을 센다. 번호는 1~45 의 서로 다른 6개여야 한다. */
export function inspectCombinationHistory(numbers: number[], draws: Draw[]): CombinationHistory {
  const nums = [...numbers].sort((a, b) => a - b);
  if (nums.length !== PICK_COUNT || new Set(nums).size !== PICK_COUNT || nums.some((n) => n < NUM_MIN || n > NUM_MAX)) {
    throw new Error('번호는 1~45 사이의 서로 다른 6개여야 합니다.');
  }
  const rankCounts = new Array<number>(6).fill(0);
  let bestMatches = 0;
  const graded: CombinationHistoryHit[] = [];
  const sorted = [...draws].sort((a, b) => b.round - a.round);
  for (const d of sorted) {
    const g = gradeNumbers(nums, { numbers: d.numbers, bonus: d.bonus });
    if (g.matches > bestMatches) bestMatches = g.matches;
    graded.push({ round: d.round, rank: g.rank, matches: g.matches, bonusHit: g.bonusHit });
    if (g.rank >= 1) rankCounts[g.rank] += 1;
  }
  const hits = graded.filter((h) => h.rank >= 1);
  const bestRounds = bestMatches === 0 ? [] : graded.filter((h) => h.matches === bestMatches).slice(0, 20);
  return { numbers: nums, totalDraws: draws.length, rankCounts, bestMatches, bestRounds, hits };
}
