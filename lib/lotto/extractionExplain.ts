/**
 * 추천 "추출 원리 보기" 설명 데이터. 화면과 분리된 순수 함수이며, 모든 수치는 실제 계획·게임에서 계산한다.
 */
import { gameMetrics } from './analytics';
import { TOTAL_COMBINATIONS } from './constants';
import { scoreAntiCrowd } from './deepAnalytics';
import { FREQ_WEIGHT_CANDIDATES, RECENT_WINDOW, STRATEGY_FLOOR, STRATEGY_LABEL, type AutoPilotPlan, type Strategy } from './autopilot';
import type { PickProof } from './proof';
import type { Draw } from './types';

export interface ExplainGameInput {
  numbers: number[];
  slotLabel: string;
  /** 역할 라벨 (자동 추천 게임만 있다) */
  roleLabel: string | null;
  origin: 'recommended' | 'custom' | 'edited';
}

export interface ExplainInput {
  mode: 'auto' | 'manual';
  plan: AutoPilotPlan | null;
  draws: Draw[];
  games: ExplainGameInput[];
  fixed: number[];
  excluded: number[];
  /** 사용자가 켠 Anti-Crowd 하한. 꺼져 있으면 null */
  minAntiCrowd: number | null;
  proof: PickProof | null;
  targetRound: number;
}

export interface ExplainStage {
  id: 1 | 2 | 3 | 4;
  title: string;
  lines: string[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const list = (values: number[]) => (values.length ? values.join(', ') : '없음');

export const EXPLAIN_STATEMENT =
  '당첨 확률 자체를 높이는 예측이 아니라, 통계적 극단 편향과 중복 당첨(당첨금 희석) 위험을 줄이기 위한 체계적 조합 설계 결과입니다.';

/** 게임 한 줄의 근거 3줄: 역할 · 구조 지표 · 희소 점수와 감점 요인 */
export function explainGame(
  game: ExplainGameInput,
  latestNumbers: number[] | null,
): { role: string; structure: string; rarity: string } {
  const m = gameMetrics(game.numbers);
  const ac = scoreAntiCrowd(game.numbers, latestNumbers);
  const roleText = game.roleLabel ?? (game.origin === 'recommended' ? '자동 추천' : '내 번호 (직접 입력)');
  const factors = ac.score >= 100 ? '감점 요인 없음' : ac.reasons.join(' · ');
  return {
    role: `${game.slotLabel}줄 · ${roleText}`,
    structure: `합 ${m.sum} · 홀${m.odd}:짝${m.even} · 저${m.low}:고${m.high} · AC ${m.ac}`,
    rarity: `Anti-Crowd ${ac.grade} ${ac.score}점 · ${factors}`,
  };
}

/** 추출 원리 4단계 */
export function buildExtractionExplanation(input: ExplainInput): ExplainStage[] {
  const latest = input.draws.reduce((best, d) => (d.round > best.round ? d : best), input.draws[0] ?? null);
  const latestRound = latest ? latest.round : 0;
  const games = input.games;
  const scores = games.map((g) => scoreAntiCrowd(g.numbers, latest?.numbers ?? null).score);
  const avgScore = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;

  /* 1단계: 데이터 기준과 국면 진단 */
  const stage1: string[] = [
    `분석 데이터: 1~${latestRound}회차 (${input.draws.length.toLocaleString('ko-KR')}회차) · 대상 ${input.targetRound}회`,
  ];
  if (input.plan) {
    const tags = input.plan.regimeSummary.tags;
    stage1.push(`최근 ${RECENT_WINDOW}회 국면: ${tags.length ? tags.join(' · ') : '특이 국면 없음'}`);
    for (const metric of input.plan.regimeSummary.metrics.slice(0, 3)) stage1.push(`${metric.label} ${metric.value}`);
  } else {
    stage1.push('직접 설정 모드: 자동 국면 진단을 쓰지 않고 입력한 조건만 적용했습니다.');
  }

  /* 2단계: 전략 배분과 적용 조건 */
  const stage2: string[] = [];
  if (input.plan) {
    const plan = input.plan;
    stage2.push(`자동 결정 빈도 가중 ${pct(plan.optimalFreqWeight)} (후보 ${FREQ_WEIGHT_CANDIDATES.map(pct).join(' · ')} 중 전진 분석 점수 최고)`);
    const strategies: Strategy[] = ['A', 'B', 'C'];
    stage2.push(
      `전략 배분 · ${strategies.map((s) => `${STRATEGY_LABEL[s]} ${pct(plan.strategyWeights[s])}`).join(' · ')} (각 최소 ${pct(STRATEGY_FLOOR)})`,
    );
  } else {
    stage2.push('수동 설정 조합: 자동 전략 배분 없이 사용자가 고른 고정·제외 조건으로 생성했습니다.');
  }
  const roleCounts = new Map<string, number>();
  for (const g of games) {
    if (g.roleLabel) roleCounts.set(g.roleLabel, (roleCounts.get(g.roleLabel) ?? 0) + 1);
  }
  if (roleCounts.size > 0) {
    stage2.push(
      `역할 구성: ${[...roleCounts.entries()].map(([label, n]) => `${label} ${n}게임`).join(' · ')}`,
    );
  }
  stage2.push(`고정수 ${list(input.fixed)} · 제외수 ${list(input.excluded)}`);

  /* 3단계: 희석 방어 검증 */
  const birthdayHeavy = games.filter((g) => g.numbers.filter((n) => n <= 31).length >= 5).length;
  const diluted = scores.filter((s) => s < 40).length;
  const straight = games.filter((g) => {
    const r = scoreAntiCrowd(g.numbers, latest?.numbers ?? null).reasons;
    return r.some((reason) => reason.includes('줄 긋기') || reason.includes('대각선'));
  }).length;
  const stage3: string[] = [
    `평균 Anti-Crowd ${avgScore.toFixed(1)}점 (${games.length}게임)`,
    `생일 번호(1~31) 5개 이상 집중 게임: ${birthdayHeavy}개`,
    `희석 주의(40점 미만) 게임: ${diluted}개`,
    `용지 직선 패턴(행·열·대각선) 감점 게임: ${straight}개`,
    input.minAntiCrowd !== null ? `Anti-Crowd ${input.minAntiCrowd}점 이상만 추천하도록 설정됨` : 'Anti-Crowd 하한은 설정하지 않았고 점수만 표시합니다.',
  ];

  /* 4단계: 투명성과 원칙 */
  const stage4: string[] = [];
  if (input.proof) {
    stage4.push(`생성 시각 ${input.proof.createdAtKst} · 무결성 코드 ${input.proof.code}`);
    stage4.push('코드는 생성 시각·대상 회차·조합을 묶은 SHA-256 앞 10자리입니다. 같은 조합이면 같은 코드가 나와 변경 여부를 확인할 수 있습니다.');
  } else {
    stage4.push('생성 기록이 아직 없습니다. 추천을 다시 받으면 무결성 코드가 발급됩니다.');
  }
  stage4.push(`1게임 당첨 확률은 어떤 조합이든 1/${TOTAL_COMBINATIONS.toLocaleString('ko-KR')}로 같습니다.`);
  stage4.push(EXPLAIN_STATEMENT);

  return [
    { id: 1, title: '데이터 기준 및 국면 진단', lines: stage1 },
    { id: 2, title: '전략 배분과 적용 조건', lines: stage2 },
    { id: 3, title: '당첨금 희석 방어(Anti-Crowd) 검증', lines: stage3 },
    { id: 4, title: '투명성 및 수리적 원칙', lines: stage4 },
  ];
}

