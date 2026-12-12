import { ZONE_LABELS } from './postmortem';
import { sharesTo100 } from './percent';
import type { AdaptiveProfile, FailureTag, FeedbackLog, RoundDiagnosis } from './types';

/**
 * 누적 실패 기반 적응형 학습 엔진.
 * 결정론적으로 동작한다: 같은 로그 입력이면 항상 같은 프로필이 나온다.
 * 독립시행 게임이므로 단일 회차 결과에 크게 흔들리지 않도록 지수 감쇠 평균, 워밍업, 상·하한 클램핑을 모두 적용한다.
 */

export interface AdaptiveOptions {
  /** 과거 회차 감쇠 계수. 최신 회차의 가중치는 1, 한 회차 이전은 decay, 두 회차 이전은 decay² ... */
  decay: number;
  /** 사용자 설정 학습 강도 (0~1) */
  learningStrength: number;
  /** 이 회차 수에 도달할 때까지 보정 폭을 선형으로 키운다 */
  warmUpRounds: number;
}

export const ADAPTIVE_DEFAULTS: AdaptiveOptions = {
  decay: 0.85,
  learningStrength: 0.5,
  warmUpRounds: 3,
};

export const ZONE_MULTIPLIER_RANGE: [number, number] = [0.8, 1.25];
export const SUM_SHIFT_MAX = 12;
export const SUM_WINDOW_RANGE: [number, number] = [1, 1.1];
export const COLD_BIAS_MAX = 0.15;
export const MODE_MIN_WEIGHT = 0.15;
export const AC_THRESHOLD_BASE = 7;
export const AC_THRESHOLD_MAX = 8;

const ZONE_KAPPA = 0.1;
const SUM_KAPPA = 0.5;
const SUM_WINDOW_KAPPA = 0.1;
const COLD_KAPPA = 0.05;

/** 학습에 필요한 최소 필드만 요구한다. FeedbackLog 는 이 타입을 만족한다. */
export type FeedbackInput = Pick<RoundDiagnosis, 'round' | 'hitSummary' | 'failureTags' | 'deviations'>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 보정이 전혀 없는 중립 프로필. 로그가 없거나 학습 강도가 0이면 이 값이 나온다. */
export function neutralProfile(
  opts: { roundsUsed?: number; latestRound?: number | null; learningStrength?: number; warmUpScale?: number } = {},
): AdaptiveProfile {
  return {
    roundsUsed: opts.roundsUsed ?? 0,
    latestRound: opts.latestRound ?? null,
    learningStrength: opts.learningStrength ?? ADAPTIVE_DEFAULTS.learningStrength,
    effectiveStrength: 0,
    warmUpScale: opts.warmUpScale ?? 0,
    zoneMultipliers: [1, 1, 1, 1, 1],
    sumShift: 0,
    sumWindowScale: 1,
    coldWeightBias: 0,
    minAcThreshold: AC_THRESHOLD_BASE,
    avoidBirthdayBias: false,
    minHighNumbers: 0,
    modeWeights: { A: 1 / 3, B: 1 / 3, C: 1 / 3 },
    explainabilityLogs: [],
  };
}

function tagShare(log: FeedbackInput, tag: FailureTag): number {
  return log.failureTags.find((t) => t.tag === tag)?.share ?? 0;
}

/**
 * 누적 피드백 로그로 다음 회차용 보정 프로필을 산출한다.
 * - 회차 오름차순으로 정렬한 뒤 최신일수록 큰 지수 감쇠 가중치를 준다.
 * - 보정 폭 k = min(1, 회차 수 / warmUpRounds) × learningStrength.
 * - 모든 보정값은 정해진 상·하한 안에서만 움직인다.
 */
export function computeAdaptiveProfile(logs: FeedbackInput[], options: Partial<AdaptiveOptions> = {}): AdaptiveProfile {
  const decay = options.decay ?? ADAPTIVE_DEFAULTS.decay;
  const strength = clamp(options.learningStrength ?? ADAPTIVE_DEFAULTS.learningStrength, 0, 1);
  const warmUpRounds = Math.max(1, options.warmUpRounds ?? ADAPTIVE_DEFAULTS.warmUpRounds);

  const sorted = [...logs].sort((a, b) => a.round - b.round);
  const n = sorted.length;
  const latestRound = n ? sorted[n - 1].round : null;
  const warm = Math.min(1, n / warmUpRounds);
  const k = warm * strength;

  if (n === 0 || k === 0) {
    return neutralProfile({ roundsUsed: n, latestRound, learningStrength: strength, warmUpScale: warm });
  }

  const weights = sorted.map((_, i) => Math.pow(decay, n - 1 - i));
  const wsum = weights.reduce((a, b) => a + b, 0);
  const wavg = (f: (log: FeedbackInput) => number) =>
    sorted.reduce((acc, log, i) => acc + weights[i] * f(log), 0) / wsum;

  /* 구간: 구매가 실제보다 적게 고른 구간은 가중치를 올리고, 많이 고른 구간은 내린다. */
  const zoneAvg = [0, 1, 2, 3, 4].map((z) => wavg((log) => log.deviations.zoneDelta[z] ?? 0));
  const zoneMultipliers = zoneAvg.map((d) => clamp(1 - ZONE_KAPPA * k * d, ...ZONE_MULTIPLIER_RANGE));

  /* 합계: 구매 합계가 실제보다 낮았으면 범위 중심을 올린다. */
  const sumAvg = wavg((log) => log.deviations.sumDelta);
  const sumShift = clamp(-SUM_KAPPA * k * sumAvg, -SUM_SHIFT_MAX, SUM_SHIFT_MAX);
  const sumShare = clamp(
    wavg((log) => tagShare(log, 'SUM_TOO_LOW') + tagShare(log, 'SUM_TOO_HIGH')),
    0,
    1,
  );
  const sumWindowScale = clamp(1 + SUM_WINDOW_KAPPA * k * sumShare, ...SUM_WINDOW_RANGE);

  /* 콜드 번호: 구매의 콜드 비중이 실제보다 낮았으면 콜드 쪽 가중을 올린다. */
  const coldAvg = wavg((log) => log.deviations.coldDelta);
  const coldWeightBias = clamp(-COLD_KAPPA * k * coldAvg, -COLD_BIAS_MAX, COLD_BIAS_MAX);

  /* AC: 낮은 AC 실패가 반복되면 최소 AC 기준을 한 단계 올린다. */
  const acShare = wavg((log) => tagShare(log, 'LOW_AC_COMPLEXITY'));
  const minAcThreshold = acShare >= 0.3 ? AC_THRESHOLD_MAX : AC_THRESHOLD_BASE;

  /* 생일 번호 편중: 반복되면 32 이상 번호를 최소 개수 이상 포함하도록 유도한다. */
  const birthdayShare = wavg((log) => tagShare(log, 'BIRTHDAY_BIAS'));
  const avoidBirthdayBias = birthdayShare >= 0.2;
  const minHighNumbers = avoidBirthdayBias ? (birthdayShare >= 0.4 ? 2 : 1) : 0;

  /* 모드 신뢰도: 모드별 가중 평균 점수에 softmax 를 적용하고, 최소 탐험 비율을 보장한다. */
  const modes = ['A', 'B', 'C'] as const;
  const modeScore = (mode: (typeof modes)[number]) => {
    let num = 0;
    let den = 0;
    sorted.forEach((log, i) => {
      const s = log.hitSummary.modeScores[mode];
      if (s && s.games > 0) {
        num += weights[i] * s.score;
        den += weights[i];
      }
    });
    return den > 0 ? num / den : 0;
  };
  const raw = modes.map(modeScore);
  const top = Math.max(...raw);
  const expScores = raw.map((s) => Math.exp(s - top));
  const expSum = expScores.reduce((a, b) => a + b, 0);
  const mixed = expScores.map((e) => MODE_MIN_WEIGHT + (1 - modes.length * MODE_MIN_WEIGHT) * (e / expSum));
  const blended = mixed.map((w) => (1 - k) / modes.length + k * w);
  const modeWeights = { A: blended[0], B: blended[1], C: blended[2] };

  /* 설명 가능성 로그 */
  const explain: string[] = [];
  if (warm < 1) {
    explain.push(`누적 회차가 ${n}회라 보정 폭을 ${Math.round(warm * 100)}%로 점진 적용 중입니다 (기준 ${warmUpRounds}회).`);
  }
  zoneMultipliers.forEach((mult, z) => {
    if (Math.abs(mult - 1) < 0.01) return;
    const pct = Math.round((mult - 1) * 100);
    if (mult > 1) {
      const count = sorted.filter((l) => (l.deviations.zoneDelta[z] ?? 0) <= -1).length;
      explain.push(
        `최근 ${n}회차 중 ${count}회에서 ${ZONE_LABELS[z]} 과소 선택이 발생해 해당 구간 가중치를 +${pct}% 보정함`,
      );
    } else {
      const count = sorted.filter((l) => (l.deviations.zoneDelta[z] ?? 0) >= 1).length;
      explain.push(`최근 ${n}회차 중 ${count}회에서 ${ZONE_LABELS[z]} 과다 선택이 발생해 해당 구간 가중치를 ${pct}% 하향함`);
    }
  });
  if (Math.abs(sumShift) >= 0.5) {
    explain.push(
      `구매 합계가 실제 당첨 합계보다 평균 ${Math.abs(sumAvg).toFixed(1)} ${sumAvg < 0 ? '낮게' : '높게'} 선택되어 합계 범위 중심을 ${sumShift > 0 ? '+' : ''}${sumShift.toFixed(1)} 이동함`,
    );
  }
  if (sumWindowScale > 1.001) {
    explain.push(`합계 관련 낙첨 비중이 높아 합계 허용 폭을 +${Math.round((sumWindowScale - 1) * 100)}% 넓힘`);
  }
  if (Math.abs(coldWeightBias) >= 0.01) {
    explain.push(
      `콜드 번호 선택 편차 ${coldAvg.toFixed(1)} 반영 → 콜드 가중치 ${coldWeightBias > 0 ? '+' : ''}${(coldWeightBias * 100).toFixed(1)}%`,
    );
  }
  if (minAcThreshold > AC_THRESHOLD_BASE) {
    explain.push(`낮은 AC 조합 낙첨이 반복되어 최소 AC 기준을 ${minAcThreshold}로 강화함`);
  }
  if (avoidBirthdayBias) {
    explain.push(`생일 번호 편중 낙첨이 반복되어 32 이상 번호를 최소 ${minHighNumbers}개 포함하도록 유도함`);
  }
  const [shareA, shareB, shareC] = sharesTo100([modeWeights.A, modeWeights.B, modeWeights.C]);
  explain.push(`모드 신뢰 가중치 A ${shareA}% · B ${shareB}% · C ${shareC}% (각 모드 최소 15% 탐험 보장)`);

  return {
    roundsUsed: n,
    latestRound,
    learningStrength: strength,
    effectiveStrength: k,
    warmUpScale: warm,
    zoneMultipliers,
    sumShift,
    sumWindowScale,
    coldWeightBias,
    minAcThreshold,
    avoidBirthdayBias,
    minHighNumbers,
    modeWeights,
    explainabilityLogs: explain,
  };
}

/** 저장된 로그 목록에서 가장 최근 프로필을 얻는 편의 함수 */
export function profileFromLogs(logs: FeedbackLog[], learningStrength = ADAPTIVE_DEFAULTS.learningStrength): AdaptiveProfile {
  return computeAdaptiveProfile(logs, { learningStrength });
}
