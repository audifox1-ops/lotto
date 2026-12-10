/** 도메인 타입 정의. */

export type Mode = 'A' | 'B' | 'C';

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
