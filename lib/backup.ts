import { makeDraw, validateManualDraw } from './lotto/parser';
import type { Draw, FeedbackLog, LearningSettings, PlayType, PurchaseTicket, SavedPick } from './lotto/types';
import { MAX_PRESETS, validatePresetInput, type NumberPreset } from './lotto/presets';
import { MONTHLY_BUDGET_MIN_KRW, normalizeMonthlyBudget } from './lotto/ledger';

/**
 * 베타 테스터용 전체 데이터 백업(JSON) 형식과 검증.
 * 브라우저 저장 모드에서 캐시를 지우거나 기기를 옮겨도 데이터를 되살릴 수 있도록 모든 사용자 데이터를 한 파일에 담는다.
 * 복원은 같은 항목을 두 번 넣지 않도록 내용 기준으로 중복을 걸러낸다 (id 는 저장소가 새로 만든다).
 */

export const BACKUP_FORMAT = 'lotto-analyzer-backup';
export const BACKUP_VERSION = 1;

const PICK_COUNT = 6;
const NUM_MIN = 1;
const NUM_MAX = 45;

export interface BackupData {
  draws: Draw[];
  purchase_tickets: PurchaseTicket[];
  feedback_logs: FeedbackLog[];
  saved_picks: SavedPick[];
  learning_settings: LearningSettings;
  /** 스마트 프리셋 (사용자 커스텀 번호 프리셋). 구버전 파일에는 없으므로 undefined 일 수 있다. */
  number_presets?: NumberPreset[];
  /** 월간 예산 상한(원). null 은 상한 해제. 구버전 파일에는 없으므로 undefined 일 수 있다. */
  monthly_budget?: number | null;
}

export type BackupParseResult = { ok: true; value: BackupData } | { ok: false; error: string };

class BackupInvalid extends Error {}

function invalid(where: string, reason: string): never {
  throw new BackupInvalid(`${where}: ${reason}`);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function arrayField(obj: Record<string, unknown>, key: string): unknown[] {
  const v = obj[key];
  if (v === undefined) return [];
  if (!Array.isArray(v)) invalid(key, '목록 형식이 아닙니다');
  return v;
}

/** 여섯 개의 서로 다른 1~45 번호인지 확인하고, 원래 순서를 유지해 돌려준다. */
function checkGame(where: string, g: unknown): number[] {
  if (
    !Array.isArray(g) ||
    g.length !== PICK_COUNT ||
    !g.every((n) => isInt(n) && n >= NUM_MIN && n <= NUM_MAX) ||
    new Set(g).size !== PICK_COUNT
  ) {
    invalid(where, `번호 ${PICK_COUNT}개(${NUM_MIN}~${NUM_MAX}, 중복 없음)가 아닙니다`);
  }
  return g as number[];
}

function nullableNumberList(where: string, v: unknown, length: number): (number | null)[] {
  if (!Array.isArray(v) || v.length !== length) invalid(where, `${length}개짜리 목록이 아닙니다`);
  return (v as unknown[]).map((x) => {
    if (x === null) return null;
    if (!isFiniteNum(x)) invalid(where, '숫자 또는 null 이어야 합니다');
    return x;
  });
}

function parseDraw(raw: unknown, i: number): Draw {
  const where = `회차 ${i + 1}번째 항목`;
  if (!isObj(raw)) invalid(where, '형식이 올바르지 않습니다');
  const { round, numbers, bonus } = raw;
  if (!isInt(round) || round <= 0) invalid(where, '회차 번호가 올바르지 않습니다');
  if (!Array.isArray(numbers)) invalid(where, '번호 목록이 없습니다');
  const problems = validateManualDraw(round, numbers as number[], bonus as number);
  if (problems.length > 0) invalid(where, problems[0]);
  const date = raw.date ?? null;
  if (date !== null && typeof date !== 'string') invalid(where, '추첨일 형식이 올바르지 않습니다');
  const totalSales = raw.totalSales ?? null;
  if (totalSales !== null && !isFiniteNum(totalSales)) invalid(where, '총판매금액 형식이 올바르지 않습니다');
  const optionalCount = (key: 'autoWinners' | 'manualWinners' | 'semiAutoWinners'): number | null | undefined => {
    const v = raw[key];
    if (v === undefined || v === null) return v;
    if (!isFiniteNum(v)) invalid(where, `${key} 형식이 올바르지 않습니다`);
    return v;
  };
  return makeDraw({
    round,
    date: date as string | null,
    numbers: numbers as number[],
    bonus: bonus as number,
    winAmounts: nullableNumberList(where, raw.winAmounts, 5),
    winners: nullableNumberList(where, raw.winners, 5),
    totalSales: totalSales as number | null,
    autoWinners: optionalCount('autoWinners'),
    manualWinners: optionalCount('manualWinners'),
    semiAutoWinners: optionalCount('semiAutoWinners'),
  });
}

function parseTicket(raw: unknown, i: number): PurchaseTicket {
  const where = `구매 내역 ${i + 1}번째 항목`;
  if (!isObj(raw)) invalid(where, '형식이 올바르지 않습니다');
  if (!isInt(raw.round) || raw.round <= 0) invalid(where, '회차 번호가 올바르지 않습니다');
  if (typeof raw.source !== 'string') invalid(where, '입력 방식이 없습니다');
  if (!Array.isArray(raw.games) || raw.games.length === 0) invalid(where, '게임 목록이 비어 있습니다');
  const games = (raw.games as unknown[]).map((g, j) => checkGame(`${where} 게임 ${j + 1}`, g));
  if (!isFiniteNum(raw.cost) || raw.cost < 0) invalid(where, '구매 비용이 올바르지 않습니다');
  if (typeof raw.createdAt !== 'string') invalid(where, '저장 시각이 없습니다');
  const gameSources = raw.gameSources ?? null;
  if (gameSources !== null && !(Array.isArray(gameSources) && gameSources.every((s) => typeof s === 'string'))) {
    invalid(where, '게임 출처 형식이 올바르지 않습니다');
  }
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    round: raw.round,
    source: raw.source as PurchaseTicket['source'],
    games,
    gameSources: gameSources as PurchaseTicket['gameSources'],
    cost: raw.cost,
    memo: typeof raw.memo === 'string' ? raw.memo : '',
    createdAt: raw.createdAt,
    ...parsePlayTypes(where, raw.playTypes, games.length),
  };
}

const PLAY_TYPES: PlayType[] = ['auto', 'manual', 'semi'];

/** 게임별 구매 방식. 필드가 없으면 빈 객체(필드 자체가 없음)를 돌려주고, 있으면 게임 수와 값을 검사한다. */
function parsePlayTypes(where: string, v: unknown, gameCount: number): { playTypes?: PlayType[] } {
  if (v === undefined || v === null) return {};
  if (!Array.isArray(v) || v.length !== gameCount || !v.every((x) => PLAY_TYPES.includes(x as PlayType))) {
    invalid(where, '게임별 구매 방식(자동·수동·반자동) 형식이 올바르지 않습니다');
  }
  return { playTypes: [...(v as PlayType[])] };
}

function parsePick(raw: unknown, i: number): SavedPick {
  const where = `보관함 ${i + 1}번째 항목`;
  if (!isObj(raw)) invalid(where, '형식이 올바르지 않습니다');
  if (!isInt(raw.targetRound) || raw.targetRound <= 0) invalid(where, '대상 회차가 올바르지 않습니다');
  if (typeof raw.mode !== 'string') invalid(where, '모드가 없습니다');
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    targetRound: raw.targetRound,
    mode: raw.mode as SavedPick['mode'],
    numbers: checkGame(where, raw.numbers),
    memo: typeof raw.memo === 'string' ? raw.memo : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
  };
}

function parseFeedbackLog(raw: unknown, i: number): FeedbackLog {
  const where = `복기 기록 ${i + 1}번째 항목`;
  if (!isObj(raw)) invalid(where, '형식이 올바르지 않습니다');
  if (!isInt(raw.round) || raw.round <= 0) invalid(where, '회차 번호가 올바르지 않습니다');
  if (typeof raw.id !== 'string') invalid(where, 'id 가 없습니다');
  if (!isInt(raw.ticketCount) || !isInt(raw.totalGames)) invalid(where, '구매 집계가 올바르지 않습니다');
  if (!isObj(raw.hitSummary) || !isObj(raw.deviations)) invalid(where, '분석 결과 형식이 올바르지 않습니다');
  if (!Array.isArray(raw.failureTags) || !Array.isArray(raw.diagnosisSummary)) {
    invalid(where, '진단 결과 형식이 올바르지 않습니다');
  }
  if (raw.appliedProfile !== null && raw.appliedProfile !== undefined && !isObj(raw.appliedProfile)) {
    invalid(where, '보정 프로필 형식이 올바르지 않습니다');
  }
  if (typeof raw.updatedAt !== 'string') invalid(where, '갱신 시각이 없습니다');
  return {
    id: raw.id,
    round: raw.round,
    ticketCount: raw.ticketCount,
    totalGames: raw.totalGames,
    hitSummary: raw.hitSummary as unknown as FeedbackLog['hitSummary'],
    failureTags: raw.failureTags as FeedbackLog['failureTags'],
    deviations: raw.deviations as unknown as FeedbackLog['deviations'],
    diagnosisSummary: raw.diagnosisSummary as FeedbackLog['diagnosisSummary'],
    appliedProfile: (raw.appliedProfile ?? null) as FeedbackLog['appliedProfile'],
    updatedAt: raw.updatedAt,
  };
}

function parseLearning(raw: unknown): LearningSettings {
  if (raw === undefined || raw === null) return { learningStrength: 0.5, resetAfterRound: 0 };
  if (!isObj(raw)) invalid('학습 설정', '형식이 올바르지 않습니다');
  const strength = isFiniteNum(raw.learningStrength) ? raw.learningStrength : 0.5;
  const reset = isInt(raw.resetAfterRound) && raw.resetAfterRound > 0 ? raw.resetAfterRound : 0;
  return { learningStrength: Math.min(1, Math.max(0, strength)), resetAfterRound: reset };
}

/** 백업의 번호 프리셋 목록. 한 항목이라도 잘못되면 파일 전체를 거부한다. */
function parseNumberPresets(v: unknown): NumberPreset[] {
  if (!Array.isArray(v)) invalid('번호 프리셋', '목록 형식이 아닙니다');
  if (v.length > MAX_PRESETS) invalid('번호 프리셋', `최대 ${MAX_PRESETS}개까지 저장할 수 있습니다`);
  const names = new Set<string>();
  return v.map((raw, i) => {
    const where = `번호 프리셋 ${i + 1}번째 항목`;
    if (!isObj(raw)) invalid(where, '형식이 올바르지 않습니다');
    if (typeof raw.id !== 'string' || typeof raw.name !== 'string' || typeof raw.createdAt !== 'string') {
      invalid(where, 'id·이름·저장 시각이 필요합니다');
    }
    if (!Array.isArray(raw.fixed) || !Array.isArray(raw.excluded)) invalid(where, '고정수·제외수 목록이 필요합니다');
    const name = raw.name.trim();
    const fixed = [...(raw.fixed as number[])].sort((a, b) => a - b);
    const excluded = [...(raw.excluded as number[])].sort((a, b) => a - b);
    const problem = validatePresetInput({ name, fixed, excluded });
    if (problem) invalid(where, problem);
    if (names.has(name)) invalid(where, '같은 이름의 프리셋이 두 번 들어 있습니다');
    names.add(name);
    return { id: raw.id, name, fixed, excluded, createdAt: raw.createdAt };
  });
}

/** 백업의 월간 예산 상한. 없으면 undefined, null(해제)이나 최소 금액 이상의 숫자만 통과한다. */
function parseMonthlyBudgetField(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  const normalized = normalizeMonthlyBudget(v);
  if (normalized === undefined) {
    invalid('월간 예산 상한', `${MONTHLY_BUDGET_MIN_KRW.toLocaleString('ko-KR')}원 이상의 숫자 또는 null 이어야 합니다`);
  }
  return normalized;
}

/** 현재 데이터를 백업 JSON 문자열로 만든다. */
export function buildBackupJson(data: BackupData, exportedAt: string): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, data });
}

/**
 * 백업 JSON 을 읽고 모든 항목을 검증한다.
 * 한 항목이라도 잘못되면 파일 전체를 거부한다 (일부만 반영되어 데이터가 어긋나는 것을 막기 위해).
 */
export function parseBackupJson(text: string): BackupParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON 파일을 읽을 수 없습니다. 백업 파일이 손상되었는지 확인해 주세요.' };
  }
  try {
    if (!isObj(raw) || raw.format !== BACKUP_FORMAT) invalid('파일', '로또 분석기 백업 파일이 아닙니다');
    if (raw.version !== BACKUP_VERSION) invalid('파일', `지원하지 않는 백업 버전입니다 (${String(raw.version)})`);
    if (!isObj(raw.data)) invalid('파일', '데이터 항목이 없습니다');
    const data = raw.data;
    const value: BackupData = {
      draws: arrayField(data, 'draws').map(parseDraw),
      purchase_tickets: arrayField(data, 'purchase_tickets').map(parseTicket),
      feedback_logs: arrayField(data, 'feedback_logs').map(parseFeedbackLog),
      saved_picks: arrayField(data, 'saved_picks').map(parsePick),
      learning_settings: parseLearning(data.learning_settings),
      // 구버전 파일에는 이 두 항목이 없다. 없으면 필드 자체를 만들지 않아 현재 설정을 건드리지 않는다.
      ...(data.number_presets !== undefined ? { number_presets: parseNumberPresets(data.number_presets) } : {}),
      ...(data.monthly_budget !== undefined ? { monthly_budget: parseMonthlyBudgetField(data.monthly_budget) } : {}),
    };
    return { ok: true, value };
  } catch (e) {
    if (e instanceof BackupInvalid) return { ok: false, error: `백업 파일을 복원할 수 없습니다. ${e.message}` };
    return { ok: false, error: '백업 파일을 확인하는 중 오류가 발생했습니다.' };
  }
}

/** 구매 내역의 내용 기준 식별자. 같은 회차·같은 입력 방식·같은 금액·같은 게임이면 같은 항목이다. */
export function ticketKey(t: Pick<PurchaseTicket, 'round' | 'source' | 'cost' | 'games'>): string {
  return `${t.round}|${t.source}|${t.cost}|${t.games.map((g) => g.join('-')).join(';')}`;
}

/** 보관함 항목의 내용 기준 식별자 */
export function pickKey(p: Pick<SavedPick, 'targetRound' | 'mode' | 'numbers' | 'memo'>): string {
  return `${p.targetRound}|${p.mode}|${p.numbers.join('-')}|${p.memo}`;
}

/** 저장소에 아직 없는 구매 내역만 고른다. 백업 안에서 겹치는 항목도 한 번만 남긴다. */
export function selectNewTickets(existing: PurchaseTicket[], incoming: PurchaseTicket[]): PurchaseTicket[] {
  const seen = new Set(existing.map(ticketKey));
  const out: PurchaseTicket[] = [];
  for (const t of incoming) {
    const key = ticketKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** 저장소에 아직 없는 보관함 항목만 고른다. */
export function selectNewPicks(existing: SavedPick[], incoming: SavedPick[]): SavedPick[] {
  const seen = new Set(existing.map(pickKey));
  const out: SavedPick[] = [];
  for (const p of incoming) {
    const key = pickKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
