import { gameMetrics } from './analytics';
import { COST_PER_GAME, MAX_TOTAL_GAMES, NUM_MAX, NUM_MIN, PICK_COUNT, SLIP_GAMES, SLOT_LABELS } from './constants';
import { scoreAntiCrowd, type AntiCrowdResult } from './deepAnalytics';
import type { Draw } from './types';

/**
 * 추천 결과 편집 (순수 함수).
 *
 * 핵심 원칙: 게임을 지우면 같은 용지의 다른 슬롯(A~E)이나 다음 용지를 앞으로 당기지 않고
 * 그 슬롯만 비운다(null). 한 용지의 다섯 슬롯이 모두 비면 그 빈 용지만 목록에서 뺀다.
 * 용지 번호(slipIndex)는 지우더라도 바뀌지 않는다.
 */

export type PickOrigin = 'recommended' | 'custom' | 'edited';
export type SlotIndex = 0 | 1 | 2 | 3 | 4;
export type SlotLabel = (typeof SLOT_LABELS)[number];

/** 편집 대상이 되는 게임이 가져야 할 최소 정보 */
export interface SlotPlaceable {
  numbers: number[];
  slipIndex: number;
  slotLabel: string;
  origin: PickOrigin;
}

/** 용지 한 장. slots 는 항상 SLIP_GAMES(5) 길이이며, 빈 슬롯은 null 이다. */
export interface Slip<G extends SlotPlaceable> {
  slipIndex: number;
  slots: (G | null)[];
}

export interface CustomGameMeta {
  numbers: number[];
  origin: 'custom' | 'edited';
  roleLabel: string;
  rationale: string;
  metrics: ReturnType<typeof gameMetrics>;
  antiCrowd: AntiCrowdResult;
}

export interface PlacementPayload {
  numbers: number[];
  slipIndex: number;
  slotIndex: SlotIndex;
  slotLabel: SlotLabel;
  meta: CustomGameMeta;
}

/** 호출하는 쪽이 배치 정보를 받아 실제 게임 객체를 만든다 (화면 전용 필드를 붙이기 위함). */
export type BuildPlaced<G> = (payload: PlacementPayload) => G;

export interface EditResult<G extends SlotPlaceable> {
  slips: Slip<G>[];
  error: string | null;
}

export interface AddResult<G extends SlotPlaceable> extends EditResult<G> {
  placed: { slipIndex: number; slotIndex: SlotIndex } | null;
}

export const SLOT_COUNT = SLIP_GAMES;

export function slotLabelOf(slotIndex: number): SlotLabel {
  return SLOT_LABELS[slotIndex];
}

/* ------------------------------------------------------------ 번호 검증 · 정규화 */

/** 사용자가 고른 6개 번호 검증. 문제가 없으면 null, 있으면 한국어 오류 메시지. */
export function validateCustomNumbers(numbers: number[]): string | null {
  if (numbers.length !== PICK_COUNT) return `번호는 정확히 ${PICK_COUNT}개를 골라 주세요. (현재 ${numbers.length}개)`;
  if (numbers.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) {
    return `${NUM_MIN}~${NUM_MAX} 사이의 번호만 고를 수 있습니다.`;
  }
  if (new Set(numbers).size !== numbers.length) return '같은 번호를 두 번 고를 수 없습니다.';
  return null;
}

/** 오름차순 복사본 */
export function normalizeNumbers(numbers: number[]): number[] {
  return [...numbers].sort((a, b) => a - b);
}

/** 조합의 동일성 키. 번호 순서와 무관하게 같은 6개면 같은 키다. */
export function comboKey(numbers: number[]): string {
  return normalizeNumbers(numbers).join('-');
}

function latestNumbersOf(draws: Draw[]): number[] | null {
  if (draws.length === 0) return null;
  return draws.reduce((best, d) => (d.round > best.round ? d : best), draws[0]).numbers;
}

/* ------------------------------------------------------------ 조합 메타데이터 */

/**
 * 직접 입력·수정한 조합의 메타데이터를 만든다. 추천 게임과 같은 통계 엔진(gameMetrics, scoreAntiCrowd)을 쓴다.
 * mode: 'custom' 은 처음부터 직접 입력, 'edited' 는 추천 번호를 고쳐 쓴 것이다.
 */
export function buildCustomGame(
  numbers: number[],
  draws: Draw[],
  mode: 'custom' | 'edited',
): { ok: true; game: CustomGameMeta } | { ok: false; error: string } {
  const error = validateCustomNumbers(numbers);
  if (error) return { ok: false, error };
  const sorted = normalizeNumbers(numbers);
  const metrics = gameMetrics(sorted);
  const antiCrowd = scoreAntiCrowd(sorted, latestNumbersOf(draws));
  const detail = `총합 ${metrics.sum} · AC ${metrics.ac}`;
  return {
    ok: true,
    game: {
      numbers: sorted,
      origin: mode,
      roleLabel: mode === 'custom' ? '내 번호 (직접 입력)' : '추천 + 직접 수정',
      rationale: mode === 'custom' ? `사용자 직접 입력 · ${detail}` : `추천 번호를 직접 수정 · ${detail}`,
      metrics,
      antiCrowd,
    },
  };
}

/* ------------------------------------------------------------ 조회 */

/** 모든 용지의 유효 게임을 용지·슬롯 순서로 펼친다. 빈 슬롯은 빠진다. */
export function flattenActiveGames<G extends SlotPlaceable>(slips: Slip<G>[]): G[] {
  const out: G[] = [];
  for (const slip of slips) for (const g of slip.slots) if (g) out.push(g);
  return out;
}

export function activeGameCount<G extends SlotPlaceable>(slips: Slip<G>[]): number {
  return flattenActiveGames(slips).length;
}

/** 빈 슬롯을 제외한 용지별 게임과 총 게임 수·금액. 영수증·가계부·공유 텍스트에 쓴다. */
export function extractActiveGamesBySlip<G extends SlotPlaceable>(slips: Slip<G>[]): {
  slips: { slipIndex: number; games: { slotIndex: number; slotLabel: string; game: G }[] }[];
  totalGames: number;
  totalCost: number;
} {
  const out: { slipIndex: number; games: { slotIndex: number; slotLabel: string; game: G }[] }[] = [];
  let totalGames = 0;
  for (const slip of slips) {
    const games: { slotIndex: number; slotLabel: string; game: G }[] = [];
    slip.slots.forEach((g, slotIndex) => {
      if (g) games.push({ slotIndex, slotLabel: slotLabelOf(slotIndex), game: g });
    });
    if (games.length === 0) continue;
    totalGames += games.length;
    out.push({ slipIndex: slip.slipIndex, games });
  }
  return { slips: out, totalGames, totalCost: totalGames * COST_PER_GAME };
}

/** 번호 조합이 이미 어느 슬롯에 있는지 찾는다. excludeAt 위치는 무시(같은 슬롯 수정 허용). */
export function findDuplicateCombo<G extends SlotPlaceable>(
  slips: Slip<G>[],
  numbers: number[],
  excludeAt?: { slipIndex: number; slotIndex: number },
): { slipIndex: number; slotIndex: number } | null {
  const key = comboKey(numbers);
  for (const slip of slips) {
    for (let s = 0; s < slip.slots.length; s++) {
      const g = slip.slots[s];
      if (!g) continue;
      if (excludeAt && excludeAt.slipIndex === slip.slipIndex && excludeAt.slotIndex === s) continue;
      if (comboKey(g.numbers) === key) return { slipIndex: slip.slipIndex, slotIndex: s };
    }
  }
  return null;
}

function duplicateMessage(at: { slipIndex: number; slotIndex: number }): string {
  return `이미 ${at.slipIndex}장 ${slotLabelOf(at.slotIndex)}줄에 같은 6개 번호가 있습니다. 다른 조합을 골라 주세요.`;
}

/* ------------------------------------------------------------ 생성 · 그룹 */

/**
 * 평평한 게임 목록(용지 번호·슬롯 라벨 포함)을 용지 단위로 묶는다.
 * 같은 용지 안에서는 슬롯 라벨 위치에 맞춰 배치하고, 빈 자리는 null 로 둔다.
 */
export function groupIntoSlips<G extends SlotPlaceable>(games: G[]): Slip<G>[] {
  const map = new Map<number, Slip<G>>();
  for (const g of games) {
    let slip = map.get(g.slipIndex);
    if (!slip) {
      slip = { slipIndex: g.slipIndex, slots: Array<G | null>(SLOT_COUNT).fill(null) };
      map.set(g.slipIndex, slip);
    }
    const slot = SLOT_LABELS.indexOf(g.slotLabel as SlotLabel);
    if (slot >= 0 && slot < SLOT_COUNT) {
      slip.slots[slot] = g;
    } else {
      const free = slip.slots.indexOf(null);
      if (free >= 0) slip.slots[free] = g;
    }
  }
  return [...map.values()].sort((a, b) => a.slipIndex - b.slipIndex);
}

/* ------------------------------------------------------------ 삭제 · 초기화 (슬롯 유지) */

/** 한 슬롯만 비운다. 다른 슬롯과 다음 용지는 그대로 둔다. 다섯 칸이 모두 비면 그 빈 용지를 뺀다. */
export function clearSlot<G extends SlotPlaceable>(slips: Slip<G>[], slipIndex: number, slotIndex: number): Slip<G>[] {
  const out: Slip<G>[] = [];
  for (const slip of slips) {
    if (slip.slipIndex !== slipIndex) {
      out.push(slip);
      continue;
    }
    const slots = slip.slots.map((g, i) => (i === slotIndex ? null : g));
    if (slots.some((g) => g !== null)) out.push({ slipIndex: slip.slipIndex, slots });
  }
  return out;
}

/** 용지 한 장을 통째로 뺀다. 남은 용지의 번호와 슬롯 배치는 그대로다. */
export function removeSlip<G extends SlotPlaceable>(slips: Slip<G>[], slipIndex: number): Slip<G>[] {
  return slips.filter((s) => s.slipIndex !== slipIndex);
}

export function clearAllSlips<G extends SlotPlaceable>(): Slip<G>[] {
  return [];
}

/* ------------------------------------------------------------ 채우기 · 수정 */

/**
 * 지정한 슬롯에 번호를 채우거나 기존 게임을 고친다.
 * 같은 6개 번호가 다른 슬롯에 있으면 차단하고, 새로 채우는 경우 활성 게임 상한(50)을 확인한다.
 */
export function setSlotGame<G extends SlotPlaceable>(
  slips: Slip<G>[],
  slipIndex: number,
  slotIndex: number,
  numbers: number[],
  draws: Draw[],
  mode: 'custom' | 'edited',
  build: BuildPlaced<G>,
): EditResult<G> {
  const slip = slips.find((s) => s.slipIndex === slipIndex);
  if (!slip || slotIndex < 0 || slotIndex >= SLOT_COUNT) {
    return { slips, error: '수정할 용지 또는 슬롯을 찾을 수 없습니다.' };
  }
  const built = buildCustomGame(numbers, draws, mode);
  if (!built.ok) return { slips, error: built.error };
  const dup = findDuplicateCombo(slips, built.game.numbers, { slipIndex, slotIndex });
  if (dup) return { slips, error: duplicateMessage(dup) };
  const isNew = slip.slots[slotIndex] === null;
  if (isNew && activeGameCount(slips) + 1 > MAX_TOTAL_GAMES) {
    return { slips, error: `활성 게임은 최대 ${MAX_TOTAL_GAMES}게임까지 저장할 수 있습니다.` };
  }
  const game = build({
    numbers: built.game.numbers,
    slipIndex,
    slotIndex: slotIndex as SlotIndex,
    slotLabel: slotLabelOf(slotIndex),
    meta: built.game,
  });
  const next = slips.map((s) => {
    if (s.slipIndex !== slipIndex) return s;
    const slots = [...s.slots];
    slots[slotIndex] = game;
    return { slipIndex: s.slipIndex, slots };
  });
  return { slips: next, error: null };
}

/**
 * [+ 내 번호 추가]: 빈 슬롯이 있으면 가장 앞선 빈 슬롯(용지 번호 오름차순, A→E)에 채우고,
 * 빈 슬롯이 없으면 새 용지를 만들어 A 슬롯에 넣는다.
 */
export function addCustomGameAutoPlace<G extends SlotPlaceable>(
  slips: Slip<G>[],
  numbers: number[],
  draws: Draw[],
  build: BuildPlaced<G>,
): AddResult<G> {
  const built = buildCustomGame(numbers, draws, 'custom');
  if (!built.ok) return { slips, error: built.error, placed: null };
  const dup = findDuplicateCombo(slips, built.game.numbers);
  if (dup) return { slips, error: duplicateMessage(dup), placed: null };
  if (activeGameCount(slips) + 1 > MAX_TOTAL_GAMES) {
    return { slips, error: `활성 게임은 최대 ${MAX_TOTAL_GAMES}게임까지 저장할 수 있습니다.`, placed: null };
  }

  const ordered = [...slips].sort((a, b) => a.slipIndex - b.slipIndex);
  for (const slip of ordered) {
    const slotIndex = slip.slots.indexOf(null);
    if (slotIndex < 0) continue;
    const game = build({
      numbers: built.game.numbers,
      slipIndex: slip.slipIndex,
      slotIndex: slotIndex as SlotIndex,
      slotLabel: slotLabelOf(slotIndex),
      meta: built.game,
    });
    const next = ordered.map((s) => {
      if (s.slipIndex !== slip.slipIndex) return s;
      const slots = [...s.slots];
      slots[slotIndex] = game;
      return { slipIndex: s.slipIndex, slots };
    });
    return { slips: next, error: null, placed: { slipIndex: slip.slipIndex, slotIndex: slotIndex as SlotIndex } };
  }

  const newSlipIndex = ordered.length === 0 ? 1 : ordered[ordered.length - 1].slipIndex + 1;
  const game = build({
    numbers: built.game.numbers,
    slipIndex: newSlipIndex,
    slotIndex: 0,
    slotLabel: slotLabelOf(0),
    meta: built.game,
  });
  const slots = Array<G | null>(SLOT_COUNT).fill(null);
  slots[0] = game;
  return {
    slips: [...ordered, { slipIndex: newSlipIndex, slots }],
    error: null,
    placed: { slipIndex: newSlipIndex, slotIndex: 0 },
  };
}

/* ------------------------------------------------------------ 자동 채우기 */

/**
 * 내가 고른 고정수 1~5개를 유지하고 나머지 번호를 무작위로 채운다. rng 는 테스트에서 고정할 수 있다.
 */
export function autoFillNumbers(
  fixed: number[],
  rng: () => number = Math.random,
): { ok: true; numbers: number[] } | { ok: false; error: string } {
  if (fixed.length < 1 || fixed.length > 5) {
    return { ok: false, error: '고정 번호는 1~5개를 고른 뒤 자동 채우기를 누르세요.' };
  }
  if (fixed.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX) || new Set(fixed).size !== fixed.length) {
    return { ok: false, error: '고정 번호는 1~45 사이의 서로 다른 번호여야 합니다.' };
  }
  const pool = Array.from({ length: NUM_MAX - NUM_MIN + 1 }, (_, i) => i + NUM_MIN).filter((n) => !fixed.includes(n));
  const picks: number[] = [...fixed];
  while (picks.length < PICK_COUNT) {
    const idx = Math.floor(rng() * pool.length);
    picks.push(pool.splice(idx, 1)[0]);
  }
  return { ok: true, numbers: normalizeNumbers(picks) };
}
