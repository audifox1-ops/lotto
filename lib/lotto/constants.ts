/** 로또 6/45 공통 상수와 공 색상 규칙. */

export const NUM_MIN = 1;
export const NUM_MAX = 45;
export const PICK_COUNT = 6;
/** 1~22: 저번호, 23~45: 고번호 */
export const LOW_CUTOFF = 22;
export const MAX_FIXED = 5;
/** 제외수는 39개 미만 (최대 38개) */
export const MAX_EXCLUDED = 38;
export const COST_PER_GAME = 1000;
/** 실제 복권 용지 1장에 담기는 게임 수 (A~E 슬롯). 1장 = 5,000원. */
export const SLIP_GAMES = 5;
export const SLIP_PRICE_KRW = SLIP_GAMES * COST_PER_GAME;
/** 자율 추천 예산 범위 (5,000원 단위) = 5게임(1장) ~ 50게임(10장) */
export const BUDGET_MIN_KRW = 5000;
export const BUDGET_MAX_KRW = 50000;
export const BUDGET_STEP_KRW = 5000;
/** 한 번에 생성할 수 있는 최대 게임 수 */
export const MAX_TOTAL_GAMES = 50;
export const SLOT_LABELS = ['A', 'B', 'C', 'D', 'E'] as const;
export const DEFAULT_MAX_ITER = 10_000;
export const DEFAULT_AC_MIN = 7;
export const DEFAULT_CONSEC_MAX = 2;
/** 장기 미출현 기준: 마지막 출현 이후 이 회차 수 이상 나오지 않은 번호 */
export const LONG_ABSENCE = 10;
/** 기본 데이터셋 경로 (public/ 기준) */
export const INITIAL_DATA_URL = '/data/lotto_initial.tsv';

/** 로또 공식 공 색상: 1~10 노랑, 11~20 파랑, 21~30 빨강, 31~40 회색, 41~45 초록 */
export function ballColor(n: number): string {
  if (n <= 10) return '#fbc400';
  if (n <= 20) return '#69c8f2';
  if (n <= 30) return '#ff7272';
  if (n <= 40) return '#aaaaaa';
  return '#b0d840';
}

export const RANK_LABEL: Record<number, string> = {
  0: '낙첨',
  1: '1등',
  2: '2등',
  3: '3등',
  4: '4등',
  5: '5등',
};

export const MODE_LABEL: Record<'A' | 'B' | 'C' | 'D', string> = {
  A: 'A. 통계 가중치 밸런스',
  B: 'B. 역발상 (Cold Number)',
  C: 'C. 마르코프 전이 확률',
  D: 'D. 적응형 피드백 앙상블',
};
