/** 도메인 타입 정의. */

/** A·B·C: 기본 전략 모드. D: 누적 피드백으로 보정되는 적응형 앙상블 모드 */
export type Mode = 'A' | 'B' | 'C' | 'D';

export interface Draw {
  round: number;
  /** YYYY-MM-DD 또는 null */
  date: string | null;
  /** 본번호 6개, 오름차순 */
  numbers: number[];
  bonus: number;
  /** 1~5등 1인당 당첨금 (index 0 = 1등) */
  winAmounts: (number | null)[];
  /** 1~5등 당첨자 수 (index 0 = 1등) */
  winners: (number | null)[];
  totalSales: number | null;
  /** 1등 배출 방식별 당첨자 수 (선택). 회차 상세 페이지에서 수집. 수집 전이면 필드 자체가 없다. */
  autoWinners?: number | null;
  manualWinners?: number | null;
  semiAutoWinners?: number | null;
}

export interface DataReport {
  source: string;
  sourceRows: number;
  validRows: number;
  dropped: Record<string, number>;
  /** 표준 컬럼명 -> 원본 컬럼명 */
  mapping: Record<string, string>;
}

export interface ModeParams {
  /** 모드 A: 빈도 가중 비율 (0~1). 나머지는 미출현 가중 */
  alpha: number;
  /** 모드 B: sqrt(gap+1) 또는 exp(gap/τ) */
  coldScheme: 'sqrt' | 'exp';
  coldTau: number;
  /** 모드 C: 라플라스 스무딩 값 (> 0) */
  smoothing: number;
  /** 모드 C: 직전 회차와 유사한 과거 전이에 주는 가중 (0이면 끔) */
  similarityBoost: number;
}

export interface FilterConfig {
  sumRange: [number, number] | null;
  oddRange: [number, number] | null;
  lowRange: [number, number] | null;
  minAc: number | null;
  maxConsecutive: number | null;
  /** 게임 간 최대 중복 번호 수 (커버링). null이면 제한 없음 */
  maxOverlap: number | null;
  /** 32 이상 번호의 최소 개수 (생일 번호 편중 보정). 없거나 null이면 제한 없음 */
  minHigh?: number | null;
}

export interface GenerateOptions {
  mode: Mode;
  nGames: number;
  params: ModeParams;
  fixed: number[];
  excluded: number[];
  filters: FilterConfig;
  maxIter: number;
  includeBonus: boolean;
  seed?: number;
  /** 누적 피드백으로 산출한 보정 프로필. 모드 D 는 항상 사용하고, A·B·C 는 applyAdaptiveProfile 이 true 일 때만 사용한다. */
  adaptive?: AdaptiveProfile | null;
  applyAdaptiveProfile?: boolean;
  /** 번호별 로그 가중치(길이 45). 있으면 모드 가중치 대신 쓰고 보정 프로필은 적용하지 않는다 (자율 분석 추천용). */
  logWeightsOverride?: number[] | null;
  /** 이미 확정된 다른 게임. 최대 중복 제약을 이 게임들과 비교한다 (자율 분석 추천용). */
  previousGames?: number[][];
  /** 전체 포트폴리오에서 완전히 같은 조합을 금지할 게임 목록 (중복 제약보다 강하다). */
  avoidGames?: number[][];
  /** 추가 제약: 조합이 조건을 어기면 위반 사유 목록을 돌려준다 (예: Anti-Crowd 점수 미달). max_iter 안전장치가 그대로 적용된다. */
  extraViolations?: (numbers: number[]) => string[];
}

export interface GameResult {
  numbers: number[];
  mode: Mode;
  /** 0이면 모든 필터 통과, 클수록 많이 완화됨 */
  relaxLevel: number;
  /** 이 게임을 찾는 데 사용한 총 시도 횟수 */
  attempts: number;
  /** 최종 선택이 위반한 조건 (완화 실패 시 남음) */
  violations: string[];
  /** 통과 여부와 무관한 참고 경고 (당첨금 희석 등) */
  warnings: string[];
}

export interface SavedPick {
  id: string;
  targetRound: number;
  mode: Mode | 'manual';
  numbers: number[];
  memo: string;
  createdAt: string;
}

export interface GradeResult {
  rank: 0 | 1 | 2 | 3 | 4 | 5;
  matches: number;
  bonusHit: boolean;
}

export interface StoreInfo {
  mode: 'supabase' | 'local';
  label: string;
}

export interface SharePayload {
  round: number;
  mode: string;
  games: number[][];
}

/* ---------- 구매 복기 & 자가학습 ---------- */

/** 게임 단위 구매 방식 (영수증 QR 의 q / m / s 에 대응) */
export type GameSource = 'auto' | 'manual' | 'semi_auto';

export type TicketSource = GameSource | 'mixed' | 'mode_A' | 'mode_B' | 'mode_C' | 'mode_D';

/** 게임의 구매 방식 (화면 표기용 짧은 이름: auto=자동, manual=수동, semi=반자동) */
export type PlayType = 'auto' | 'manual' | 'semi';

/** 실제로 구매한 내역 (회차 단위, 게임은 여러 개 가능) */
export interface PurchaseTicket {
  id: string;
  /** 구매 대상 회차 */
  round: number;
  source: TicketSource;
  /** 게임별 6개 번호 (오름차순) */
  games: number[][];
  /** 게임별 구매 방식 (QR 영수증 등 개별 출처를 알 때만 채움) */
  gameSources?: GameSource[] | null;
  /** 게임별 자동·수동·반자동 구분 (QR 영수증에서 온 구매만 채워진다). gameSources 와 같은 뜻이며 화면 배지용이다. */
  playTypes?: PlayType[];
  /** 총 비용 (게임당 1,000원) */
  cost: number;
  memo: string;
  createdAt: string;
}

/** 낙첨 게임의 실패 원인 태그 */
export type FailureTag =
  | 'SUM_TOO_LOW'
  | 'SUM_TOO_HIGH'
  | 'ZONE_OVERCONCENTRATION'
  | 'ZONE_MISS_HIGH'
  | 'ZONE_MISS_LOW'
  | 'ODD_EVEN_SKEW'
  | 'HIGH_LOW_SKEW'
  | 'LOW_AC_COMPLEXITY'
  | 'BIRTHDAY_BIAS'
  | 'NEAR_MISS_SHIFT'
  | 'COLD_UNDERWEIGHT'
  | 'COLD_OVERWEIGHT';

export interface TagCount {
  tag: FailureTag;
  /** 해당 태그가 발생한 낙첨 게임 수 */
  count: number;
  /** count ÷ 낙첨 게임 수 (0~1) */
  share: number;
}

export interface ModeScore {
  /** 해당 모드로 만든 게임 수 */
  games: number;
  /** 게임당 평균 점수 (완전 적중 + 0.25 × 근접 오차 + 등수 보너스) */
  score: number;
}

export interface HitSummary {
  games: number;
  /** index = 등수 (0 낙첨 ~ 5등) */
  ranks: number[];
  avgMatches: number;
  avgNearMiss: number;
  avgScore: number;
  cost: number;
  prize: number;
  modeScores: Partial<Record<Mode, ModeScore>>;
}

/** 게임 평균 편차 (구매 − 실제). 양수면 과다 선택, 음수면 과소 선택 */
export interface DeviationSummary {
  sumDelta: number;
  oddDelta: number;
  highDelta: number;
  acDelta: number;
  consecDelta: number;
  coldDelta: number;
  /** 1~10, 11~20, 21~30, 31~40, 41~45 번대별 */
  zoneDelta: number[];
}

export interface RoundDiagnosis {
  round: number;
  totalGames: number;
  hitSummary: HitSummary;
  failureTags: TagCount[];
  deviations: DeviationSummary;
  diagnosisSummary: string[];
}

/** 회차별 실패 원인 분석 및 학습 스냅샷 (회차당 1건) */
export interface FeedbackLog extends RoundDiagnosis {
  id: string;
  /** 분석에 사용한 구매 내역 수 (변경 감지용) */
  ticketCount: number;
  /** 이 회차까지 누적으로 산출된 보정 프로필 */
  appliedProfile: AdaptiveProfile | null;
  updatedAt: string;
}

/** 학습 설정. 강도는 사용자 선택, resetAfterRound 는 이 회차 이하의 구매 내역을 학습에서 제외하는 기준선이다. */
export interface LearningSettings {
  /** 0~1 */
  learningStrength: number;
  /** 0 이면 제외 없음. 초기화 시점의 최신 회차를 저장한다. */
  resetAfterRound: number;
}

/** 다음 회차 추천에 적용되는 누적 학습 보정값 */
export interface AdaptiveProfile {
  roundsUsed: number;
  latestRound: number | null;
  /** 사용자가 설정한 학습 강도 (0~1) */
  learningStrength: number;
  /** 학습 강도 × 워밍업 비율 (실제 보정 폭) */
  effectiveStrength: number;
  /** min(1, 누적 회차 수 ÷ warmUpRounds) */
  warmUpScale: number;
  /** 1~10, 11~20, 21~30, 31~40, 41~45 번대 가중치 배수 [0.80, 1.25] */
  zoneMultipliers: number[];
  /** 합계 범위 중심 이동량 [-12, 12] */
  sumShift: number;
  /** 합계 허용 폭 배수 [1.0, 1.1] */
  sumWindowScale: number;
  /** 콜드 번호 가중 보정 [-0.15, 0.15] (양수면 콜드 번호 쪽으로) */
  coldWeightBias: number;
  /** 최소 AC 기준 (기본 7, 최대 8) */
  minAcThreshold: number;
  avoidBirthdayBias: boolean;
  /** 32 이상 번호 최소 개수 (avoidBirthdayBias 일 때 1~2, 아니면 0) */
  minHighNumbers: number;
  /** 모드 A/B/C 신뢰 가중치 (합 = 1, 각 ≥ 0.15) */
  modeWeights: { A: number; B: number; C: number };
  explainabilityLogs: string[];
}
