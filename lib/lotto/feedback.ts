import { computeAdaptiveProfile } from './adaptive';
import { COST_PER_GAME, NUM_MAX, NUM_MIN, PICK_COUNT } from './constants';
import { analyzeRound, coldSetBefore, type RoundEntry } from './postmortem';
import type { Draw, FeedbackLog, LearningSettings, PurchaseTicket, TicketSource } from './types';

export const MAX_GAMES_PER_TICKET = 10;

export const DEFAULT_LEARNING_SETTINGS: LearningSettings = { learningStrength: 0.5, resetAfterRound: 0 };

export const TICKET_SOURCE_LABEL: Record<TicketSource, string> = {
  manual: '수동',
  auto: '자동',
  semi_auto: '반자동',
  mode_A: '모드 A 추천',
  mode_B: '모드 B 추천',
  mode_C: '모드 C 추천',
  mixed: '혼합 (영수증)',
  mode_D: '모드 D 추천',
};

/** 구매 내역 등록 입력 (id·createdAt 은 저장소가 채운다) */
export type TicketInput = Omit<PurchaseTicket, 'id' | 'createdAt'>;

/** 구매 내역 등록 결과: 실제 저장된 게임 수와 중복으로 건너뛴 게임 수 */
export interface TicketAddResult {
  added: number;
  skipped: number;
}

/** 게임 번호 조합의 정규 키. 순서와 무관하게 같은 조합이면 같은 키다. */
export function gameKey(numbers: number[]): string {
  return [...numbers].sort((a, b) => a - b).join('-');
}

/** 해당 회차에 이미 등록된 게임 키 집합 */
export function registeredGameKeys(tickets: PurchaseTicket[], round: number): Set<string> {
  const keys = new Set<string>();
  for (const t of tickets) {
    if (t.round !== round) continue;
    for (const g of t.games) keys.add(gameKey(g));
  }
  return keys;
}

export interface GameSplit {
  /** 실제로 저장할 게임 (인덱스 원본 순서 유지) */
  fresh: number[][];
  /** fresh 각 항목의 원래 인덱스 */
  freshIndex: number[];
  /** 이미 등록되었거나 입력 안에서 중복된 게임 (원래 인덱스) */
  duplicateIndex: number[];
}

/**
 * 같은 회차에 이미 등록된 조합과 입력 내부의 중복 조합을 걸러낸다.
 * 중복 조합은 저장하지 않고 원래 인덱스만 돌려준다.
 */
export function splitDuplicateGames(tickets: PurchaseTicket[], round: number, games: number[][]): GameSplit {
  const seen = registeredGameKeys(tickets, round);
  const fresh: number[][] = [];
  const freshIndex: number[] = [];
  const duplicateIndex: number[] = [];
  games.forEach((g, i) => {
    const key = gameKey(g);
    if (seen.has(key)) {
      duplicateIndex.push(i);
    } else {
      seen.add(key);
      fresh.push(g);
      freshIndex.push(i);
    }
  });
  return { fresh, freshIndex, duplicateIndex };
}

export const TICKET_SOURCES = Object.keys(TICKET_SOURCE_LABEL) as TicketSource[];

export function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 키 순서와 무관하게 같은 값이면 같은 문자열을 만든다 (JSONB 는 키 순서를 바꿔 저장하므로 비교에 필요). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`).join(',')}}`;
}

/** 게임 하나의 유효성: 6개, 중복 없음, 1~45 정수. 문제가 없으면 null. */
export function validateGame(numbers: number[]): string | null {
  if (numbers.length !== PICK_COUNT) return `6개 번호가 필요합니다 (현재 ${numbers.length}개)`;
  if (numbers.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) {
    return `번호는 ${NUM_MIN}~${NUM_MAX} 사이의 정수여야 합니다`;
  }
  if (new Set(numbers).size !== numbers.length) return '중복된 번호가 있습니다';
  return null;
}

/** 구매 입력 게임 목록을 검증하고 오름차순으로 정렬한다. */
export function normalizeGames(games: number[][]): { games: number[][]; errors: string[] } {
  const errors: string[] = [];
  const out: number[][] = [];
  if (games.length === 0) errors.push('최소 1게임을 입력하세요.');
  if (games.length > MAX_GAMES_PER_TICKET) {
    errors.push(`한 번에 최대 ${MAX_GAMES_PER_TICKET}게임까지 입력할 수 있습니다.`);
  }
  games.forEach((g, i) => {
    const problem = validateGame(g);
    if (problem) errors.push(`${i + 1}번째 게임: ${problem}`);
    else out.push([...g].sort((a, b) => a - b));
  });
  return { games: out, errors };
}

/** 여러 줄 텍스트 붙여넣기 파싱. 한 줄이 한 게임이며 쉼표나 공백으로 구분한다. */
export function parseGamesText(text: string): { games: number[][]; errors: string[] } {
  const games: number[][] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .forEach((line, i) => {
      const nums = line
        .split(/[\s,]+/)
        .filter((s) => s.length > 0)
        .map((s) => Number(s));
      const problem = validateGame(nums);
      if (problem) errors.push(`${i + 1}번째 줄: ${problem}`);
      else games.push([...nums].sort((a, b) => a - b));
    });
  return { games, errors };
}

export interface FeedbackSyncResult {
  /** 정렬된 전체 로그 (appliedProfile 포함) */
  logs: FeedbackLog[];
  /** 새로 만들었거나 내용이 바뀌어 DB에 써야 하는 로그 */
  upserts: FeedbackLog[];
  /** 더 이상 구매 내역이 없어 삭제해야 하는 회차 */
  removedRounds: number[];
}

export interface FeedbackSyncOptions {
  /** 이 회차 이하는 학습 이력 초기화 이전이므로 무시한다 */
  minRound?: number;
}

/** 학습 프로필을 제외한 분석 내용만의 비교 키. 같은 키면 재기록할 필요가 없다. */
function contentKey(l: FeedbackLog): string {
  return stableStringify({
    round: l.round,
    ticketCount: l.ticketCount,
    totalGames: l.totalGames,
    hitSummary: l.hitSummary,
    failureTags: l.failureTags,
    deviations: l.deviations,
    diagnosisSummary: l.diagnosisSummary,
  });
}

/**
 * 구매 내역과 실제 당첨번호를 맞춰 회차별 사후 분석 로그를 만든다. 순수 함수이다.
 * - 추첨 결과가 있는 회차에 구매 내역이 있으면 분석한다 (추첨 전 회차는 대기).
 * - 구매 게임 수·내역 수가 같으면 기존 로그를 그대로 쓴다 (재계산 없음).
 * - 각 회차의 appliedProfile 은 그 회차까지의 로그로 계산하고, 값이 바뀐 회차만 upserts 에 넣는다.
 */
export function buildFeedbackLogs(
  draws: Draw[],
  tickets: PurchaseTicket[],
  existing: FeedbackLog[],
  options: FeedbackSyncOptions = {},
): FeedbackSyncResult {
  const minRound = options.minRound ?? 0;
  const sortedDraws = [...draws].sort((a, b) => a.round - b.round);
  const drawsByRound = new Map(sortedDraws.map((d) => [d.round, d]));

  const ticketsByRound = new Map<number, PurchaseTicket[]>();
  for (const t of tickets) {
    if (t.round <= minRound) continue;
    const list = ticketsByRound.get(t.round) ?? [];
    list.push(t);
    ticketsByRound.set(t.round, list);
  }

  const existingByRound = new Map(existing.filter((l) => l.round > minRound).map((l) => [l.round, l]));
  const changed = new Set<number>();
  const base = new Map<number, FeedbackLog>();

  for (const [round, list] of ticketsByRound) {
    const draw = drawsByRound.get(round);
    if (!draw) continue;
    // 구매 내역 내용이 바뀌었는지 판단하려고 매번 다시 진단하고, 결과의 내용만 비교한다.
    const cold = coldSetBefore(sortedDraws.filter((d) => d.round < round));
    const entries: RoundEntry[] = list.flatMap((t) => t.games.map((numbers) => ({ numbers, source: t.source })));
    const diagnosis = analyzeRound({ round, entries, draw, cold });
    const prev = existingByRound.get(round);
    const next: FeedbackLog = {
      ...diagnosis,
      id: prev?.id ?? makeId(),
      ticketCount: list.length,
      appliedProfile: prev?.appliedProfile ?? null,
      updatedAt: prev?.updatedAt ?? new Date().toISOString(),
    };
    if (!prev || contentKey(prev) !== contentKey(next)) {
      next.updatedAt = new Date().toISOString();
      next.appliedProfile = null;
      changed.add(round);
    }
    base.set(round, next);
  }

  const ordered = [...base.values()].sort((a, b) => a.round - b.round);
  const logs = ordered.map((log, i) => {
    const profile = computeAdaptiveProfile(ordered.slice(0, i + 1));
    const same = log.appliedProfile !== null && stableStringify(log.appliedProfile) === stableStringify(profile);
    if (same) return log;
    changed.add(log.round);
    return { ...log, appliedProfile: profile, updatedAt: log.updatedAt };
  });

  const removedRounds = existing
    .filter((l) => l.round > minRound && !base.has(l.round))
    .map((l) => l.round);

  return {
    logs,
    upserts: logs.filter((l) => changed.has(l.round)),
    removedRounds,
  };
}
