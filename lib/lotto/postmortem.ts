import { acValue, consecutivePairs, gapSinceLast, sum } from './analytics';
import { COST_PER_GAME, LONG_ABSENCE, LOW_CUTOFF } from './constants';
import { gradeNumbers, prizeFor } from './grading';
import type {
  DeviationSummary,
  Draw,
  FailureTag,
  HitSummary,
  Mode,
  RoundDiagnosis,
  TagCount,
  TicketSource,
} from './types';

/* ------------------------------------------------------------------ 상수 */

export const ZONE_LABELS = ['1~10번대', '11~20번대', '21~30번대', '31~40번대', '41~45번대'];
/** 생일 번호 상한 (1~31) */
export const BIRTHDAY_MAX = 31;
/** 고번호 시작 (23~45). 저번호는 1~22 (LOW_CUTOFF) */
export const HIGH_CUTOFF = LOW_CUTOFF + 1;
/** 근접 오차(±1) 가중치 */
export const NEAR_MISS_WEIGHT = 0.25;
/** 등수 보너스 (점수 = 완전 적중 + 0.25 × 근접 오차 + 등수 보너스) */
export const RANK_BONUS: Record<number, number> = { 0: 0, 1: 10, 2: 8, 3: 6, 4: 3, 5: 1 };

export const FAILURE_TAG_LABEL: Record<FailureTag, string> = {
  SUM_TOO_LOW: '합계 과소',
  SUM_TOO_HIGH: '합계 과다',
  ZONE_OVERCONCENTRATION: '구간 쏠림',
  ZONE_MISS_HIGH: '구간 대량 누락',
  ZONE_MISS_LOW: '구간 소량 누락',
  ODD_EVEN_SKEW: '홀짝 불균형',
  HIGH_LOW_SKEW: '고저 불균형',
  LOW_AC_COMPLEXITY: '낮은 AC (단순 조합)',
  BIRTHDAY_BIAS: '생일 번호 편중',
  NEAR_MISS_SHIFT: '±1 근접 다수',
  COLD_UNDERWEIGHT: '콜드 번호 과소',
  COLD_OVERWEIGHT: '콜드 번호 과다',
};

/* ------------------------------------------------------------ 구간 유틸 */

export function zoneOf(n: number): number {
  if (n <= 10) return 0;
  if (n <= 20) return 1;
  if (n <= 30) return 2;
  if (n <= 40) return 3;
  return 4;
}

/** 번호 목록의 10번대 구간별 개수 (길이 5) */
export function zoneCounts(numbers: number[]): number[] {
  const out = [0, 0, 0, 0, 0];
  for (const n of numbers) out[zoneOf(n)] += 1;
  return out;
}

/** 분석 시점(추첨 전 데이터) 기준 콜드 번호 집합: 마지막 출현 이후 LONG_ABSENCE 회 이상 나오지 않은 번호 */
export function coldSetBefore(trainDraws: Draw[]): Set<number> {
  const gap = gapSinceLast(trainDraws, false);
  const cold = new Set<number>();
  gap.forEach((g, i) => {
    if (g >= LONG_ABSENCE) cold.add(i + 1);
  });
  return cold;
}

/** 구매 출처가 모드 기반이면 해당 모드, 아니면 null */
export function modeOfSource(source: TicketSource): Mode | null {
  if (!source.startsWith('mode_')) return null;
  const m = source.slice(5);
  return m === 'A' || m === 'B' || m === 'C' || m === 'D' ? m : null;
}

/* --------------------------------------------------------- 게임 단위 분석 */

export interface GameDiagnosis {
  index: number;
  numbers: number[];
  matches: number;
  bonusHit: boolean;
  /** 0 = 낙첨, 1~5 = 등수 */
  rank: number;
  /** 당첨 번호와 ±1 차이인 구매 번호 (당첨 번호 자체는 제외) */
  nearMiss: number[];
  /** 구매 번호와 당첨 번호 사이에 공통된 끝수(1의 자리) 종류 수 */
  lastDigitMatches: number;
  /** 구간별 편차 = 구매 개수 − 실제 개수 */
  zoneDelta: number[];
  sumDelta: number;
  oddDelta: number;
  highDelta: number;
  acDelta: number;
  consecDelta: number;
  coldDelta: number;
  tags: FailureTag[];
  score: number;
}

function detectTags(input: {
  rank: number;
  purchased: number[];
  purchasedZones: number[];
  zoneDelta: number[];
  sumDelta: number;
  oddDelta: number;
  highDelta: number;
  purchasedAc: number;
  nearMissCount: number;
  coldDelta: number;
}): FailureTag[] {
  // 태그는 낙첨 게임에만 붙인다. 당첨 게임은 실패 원인이 없다.
  if (input.rank !== 0) return [];
  const tags: FailureTag[] = [];
  if (input.sumDelta <= -25) tags.push('SUM_TOO_LOW');
  if (input.sumDelta >= 25) tags.push('SUM_TOO_HIGH');
  if (input.purchasedZones.some((c) => c >= 3) && input.purchasedZones.some((c) => c === 0)) {
    tags.push('ZONE_OVERCONCENTRATION');
  }
  if (input.zoneDelta.some((d) => d <= -2)) tags.push('ZONE_MISS_HIGH');
  else if (input.zoneDelta.some((d) => d === -1)) tags.push('ZONE_MISS_LOW');
  if (Math.abs(input.oddDelta) >= 2) tags.push('ODD_EVEN_SKEW');
  if (Math.abs(input.highDelta) >= 2) tags.push('HIGH_LOW_SKEW');
  if (input.purchasedAc <= 6) tags.push('LOW_AC_COMPLEXITY');
  if (input.purchased.filter((n) => n <= BIRTHDAY_MAX).length >= 5) tags.push('BIRTHDAY_BIAS');
  if (input.nearMissCount >= 2) tags.push('NEAR_MISS_SHIFT');
  if (input.coldDelta <= -2) tags.push('COLD_UNDERWEIGHT');
  if (input.coldDelta >= 2) tags.push('COLD_OVERWEIGHT');
  return tags;
}

/** 구매 게임 하나를 실제 당첨 회차와 비교해 정밀 오차와 실패 태그를 산출한다. */
export function analyzeGame(numbers: number[], draw: Draw, cold: Set<number>, index = 1): GameDiagnosis {
  const sorted = [...numbers].sort((a, b) => a - b);
  const grade = gradeNumbers(sorted, draw);
  const winSet = new Set(draw.numbers);

  const nearMiss = sorted.filter((n) => !winSet.has(n) && (winSet.has(n - 1) || winSet.has(n + 1)));
  const winDigits = new Set(draw.numbers.map((n) => n % 10));
  const lastDigitMatches = new Set(sorted.map((n) => n % 10).filter((d) => winDigits.has(d))).size;

  const purchasedZones = zoneCounts(sorted);
  const actualZones = zoneCounts(draw.numbers);
  const zoneDelta = purchasedZones.map((c, i) => c - actualZones[i]);

  const odd = (xs: number[]) => xs.filter((n) => n % 2 === 1).length;
  const high = (xs: number[]) => xs.filter((n) => n >= HIGH_CUTOFF).length;
  const coldCount = (xs: number[]) => xs.filter((n) => cold.has(n)).length;

  const sumDelta = sum(sorted) - sum(draw.numbers);
  const oddDelta = odd(sorted) - odd(draw.numbers);
  const highDelta = high(sorted) - high(draw.numbers);
  const acDelta = acValue(sorted) - acValue(draw.numbers);
  const consecDelta = consecutivePairs(sorted) - consecutivePairs(draw.numbers);
  const coldDelta = coldCount(sorted) - coldCount(draw.numbers);

  const tags = detectTags({
    rank: grade.rank,
    purchased: sorted,
    purchasedZones,
    zoneDelta,
    sumDelta,
    oddDelta,
    highDelta,
    purchasedAc: acValue(sorted),
    nearMissCount: nearMiss.length,
    coldDelta,
  });

  return {
    index,
    numbers: sorted,
    matches: grade.matches,
    bonusHit: grade.bonusHit,
    rank: grade.rank,
    nearMiss,
    lastDigitMatches,
    zoneDelta,
    sumDelta,
    oddDelta,
    highDelta,
    acDelta,
    consecDelta,
    coldDelta,
    tags,
    score: grade.matches + NEAR_MISS_WEIGHT * nearMiss.length + (RANK_BONUS[grade.rank] ?? 0),
  };
}

/* --------------------------------------------------------- 회차 단위 분석 */

export interface RoundEntry {
  numbers: number[];
  source: TicketSource;
}

function tagSentence(tag: FailureTag, dev: DeviationSummary, hit: HitSummary, share: number): string {
  const head = `[${FAILURE_TAG_LABEL[tag]} · 낙첨 게임의 ${Math.round(share * 100)}%] `;
  const argMax = dev.zoneDelta.indexOf(Math.max(...dev.zoneDelta));
  const argMin = dev.zoneDelta.indexOf(Math.min(...dev.zoneDelta));
  switch (tag) {
    case 'SUM_TOO_LOW':
      return `${head}구매 게임의 평균 합계가 실제 당첨 합계보다 ${Math.abs(dev.sumDelta).toFixed(1)} 낮게 쏠렸습니다. 다음 회차는 합계 범위 중심을 높이세요.`;
    case 'SUM_TOO_HIGH':
      return `${head}구매 게임의 평균 합계가 실제 당첨 합계보다 ${Math.abs(dev.sumDelta).toFixed(1)} 높게 쏠렸습니다. 다음 회차는 합계 범위 중심을 낮추세요.`;
    case 'ZONE_OVERCONCENTRATION':
      return `${head}${ZONE_LABELS[argMax]}에 번호가 몰리고(평균 편차 +${dev.zoneDelta[argMax].toFixed(1)}) 빈 구간이 생겼습니다. 구간당 1~2개로 분산하세요.`;
    case 'ZONE_MISS_HIGH':
      return `${head}${ZONE_LABELS[argMin]}을(를) 평균 ${Math.abs(dev.zoneDelta[argMin]).toFixed(1)}개 덜 골라 당첨 번호를 크게 놓쳤습니다.`;
    case 'ZONE_MISS_LOW':
      return `${head}${ZONE_LABELS[argMin]}을(를) 평균 1개 덜 골라 당첨 번호 하나를 놓쳤습니다.`;
    case 'ODD_EVEN_SKEW':
      return `${head}홀짝 편차 ${dev.oddDelta.toFixed(1)}: ${dev.oddDelta > 0 ? '홀수' : '짝수'}를 과다 선택하는 경향입니다. 홀짝 3:3 부근으로 맞추세요.`;
    case 'HIGH_LOW_SKEW':
      return `${head}고저 편차 ${dev.highDelta.toFixed(1)}: ${dev.highDelta > 0 ? '고번호(23~45)' : '저번호(1~22)'}를 과다 선택했습니다. 고저 균형을 맞추세요.`;
    case 'LOW_AC_COMPLEXITY':
      return `${head}AC 6 이하의 단순 조합이 낙첨 원인으로 많았습니다. AC 최소 기준을 높이는 것을 권장합니다.`;
    case 'BIRTHDAY_BIAS':
      return `${head}1~31 생일 번호가 5개 이상 편중된 게임이 많았습니다. 32~45 번호를 1개 이상 포함하세요.`;
    case 'NEAR_MISS_SHIFT':
      return `${head}당첨 번호 ±1 근접 번호가 게임당 평균 ${hit.avgNearMiss.toFixed(1)}개 발생했습니다. 인접 번호 쪽으로 한 칸 밀린 선택을 점검하세요.`;
    case 'COLD_UNDERWEIGHT':
      return `${head}미출현(콜드) 번호를 평균 ${Math.abs(dev.coldDelta).toFixed(1)}개 덜 골라 실제 당첨의 콜드 비중을 놓쳤습니다.`;
    case 'COLD_OVERWEIGHT':
      return `${head}콜드 번호를 평균 ${Math.abs(dev.coldDelta).toFixed(1)}개 더 골라 한쪽으로 쏠렸습니다. 콜드·핫 비율을 조정하세요.`;
    default:
      return `${head}원인 분석 문구가 없습니다.`;
  }
}

function buildDiagnosisSummary(round: number, hit: HitSummary, tags: TagCount[], dev: DeviationSummary): string[] {
  if (hit.games === 0) return [`${round}회: 분석할 구매 게임이 없습니다.`];
  const winners = hit.ranks.slice(1).reduce((a, b) => a + b, 0);
  const lines = [
    `${round}회 복기: 총 ${hit.games}게임 중 당첨 ${winners}게임, 평균 일치 ${hit.avgMatches.toFixed(2)}개, 평균 근접 오차 ${hit.avgNearMiss.toFixed(2)}개입니다.`,
  ];
  if (tags.length === 0) {
    lines.push('낙첨 게임에서 뚜렷한 구조적 편향이 감지되지 않았습니다.');
    return lines;
  }
  for (const t of tags.slice(0, 3)) lines.push(tagSentence(t.tag, dev, hit, t.share));
  return lines;
}

export interface RoundInput {
  round: number;
  entries: RoundEntry[];
  draw: Draw;
  /** 추첨 전 데이터 기준 콜드 번호 집합 (coldSetBefore 로 만든다) */
  cold: Set<number>;
}

/**
 * 한 회차의 모든 구매 게임을 종합 분석한다.
 * 구매 출처가 모드(mode_X)인 게임은 모드별 평균 점수를 따로 집계해 적응형 가중치 학습에 쓴다.
 */
export function analyzeRound(input: RoundInput): RoundDiagnosis {
  const games = input.entries.map((e, i) => analyzeGame(e.numbers, input.draw, input.cold, i + 1));
  const n = games.length;

  const ranks = [0, 0, 0, 0, 0, 0];
  let matchSum = 0;
  let nearSum = 0;
  let scoreSum = 0;
  let prize = 0;
  const modeAcc: Partial<Record<Mode, { games: number; score: number }>> = {};

  games.forEach((g, i) => {
    ranks[g.rank] += 1;
    matchSum += g.matches;
    nearSum += g.nearMiss.length;
    scoreSum += g.score;
    prize += prizeFor(g.rank, input.draw);
    const mode = modeOfSource(input.entries[i].source);
    if (mode) {
      const acc = modeAcc[mode] ?? { games: 0, score: 0 };
      acc.games += 1;
      acc.score += g.score;
      modeAcc[mode] = acc;
    }
  });

  const modeScores: HitSummary['modeScores'] = {};
  for (const mode of Object.keys(modeAcc) as Mode[]) {
    const acc = modeAcc[mode]!;
    modeScores[mode] = { games: acc.games, score: acc.score / acc.games };
  }

  const hitSummary: HitSummary = {
    games: n,
    ranks,
    avgMatches: n ? matchSum / n : 0,
    avgNearMiss: n ? nearSum / n : 0,
    avgScore: n ? scoreSum / n : 0,
    cost: n * COST_PER_GAME,
    prize,
    modeScores,
  };

  const failing = games.filter((g) => g.rank === 0);
  const counts = new Map<FailureTag, number>();
  for (const g of failing) for (const t of g.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const failureTags: TagCount[] = [...counts.entries()]
    .map(([tag, count]) => ({ tag, count, share: count / failing.length }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  const avg = (f: (g: GameDiagnosis) => number) => (n ? games.reduce((acc, g) => acc + f(g), 0) / n : 0);
  const deviations: DeviationSummary = {
    sumDelta: avg((g) => g.sumDelta),
    oddDelta: avg((g) => g.oddDelta),
    highDelta: avg((g) => g.highDelta),
    acDelta: avg((g) => g.acDelta),
    consecDelta: avg((g) => g.consecDelta),
    coldDelta: avg((g) => g.coldDelta),
    zoneDelta: [0, 1, 2, 3, 4].map((z) => avg((g) => g.zoneDelta[z])),
  };

  return {
    round: input.round,
    totalGames: n,
    hitSummary,
    failureTags,
    deviations,
    diagnosisSummary: buildDiagnosisSummary(input.round, hitSummary, failureTags, deviations),
  };
}
