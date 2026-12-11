import { MAX_EXCLUDED, MAX_FIXED, NUM_MAX, NUM_MIN } from './constants';
import type { Draw } from './types';

/**
 * 고정수·제외수 스마트 프리셋 (순수 로직 + localStorage 저장).
 * - 내장 프리셋은 당첨 데이터에서 자동으로 제외수를 뽑는다.
 * - 사용자 프리셋은 최대 MAX_PRESETS 개까지 이름과 함께 저장한다.
 */

export const PRESET_STORAGE_KEY = 'lotto_number_presets';
export const PRESETS_CHANGED_EVENT = 'lotto:presets-changed';
export const MAX_PRESETS = 5;
export const PRESET_NAME_MAX = 20;
export const HOT_TOP_N = 10;
export const RECENT_DRAW_COUNT = 3;

export interface NumberPreset {
  id: string;
  name: string;
  /** 고정수 (오름차순, 최대 MAX_FIXED) */
  fixed: number[];
  /** 제외수 (오름차순, 최대 MAX_EXCLUDED) */
  excluded: number[];
  createdAt: string;
}

export interface PresetInput {
  name: string;
  fixed: number[];
  excluded: number[];
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

/** 가장 최근 RECENT_DRAW_COUNT 회차의 당첨번호(보너스 제외)를 제외수로 돌려준다. */
export function recent3DrawsExclude(draws: Draw[]): number[] {
  const latest = [...draws].sort((a, b) => b.round - a.round).slice(0, RECENT_DRAW_COUNT);
  return uniqueSorted(latest.flatMap((d) => d.numbers));
}

/** 역대 출현 횟수가 가장 많은 HOT_TOP_N 개 번호를 제외수로 돌려준다. 동률이면 작은 번호를 앞세운다. */
export function top10HotExclude(draws: Draw[]): number[] {
  const counts = new Map<number, number>();
  for (const d of draws) for (const n of d.numbers) counts.set(n, (counts.get(n) ?? 0) + 1);
  const all: number[] = [];
  for (let n = NUM_MIN; n <= NUM_MAX; n++) all.push(n);
  const top = [...all].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a - b).slice(0, HOT_TOP_N);
  return uniqueSorted(top);
}

function isValidNumberList(values: number[], max: number): boolean {
  if (values.length > max) return false;
  if (values.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) return false;
  return new Set(values).size === values.length;
}

/** 저장 전 입력 검증. 문제가 없으면 null, 있으면 사용자에게 보여 줄 한국어 메시지. */
export function validatePresetInput(input: PresetInput): string | null {
  const name = input.name.trim();
  if (name.length === 0) return '프리셋 이름을 입력해 주세요.';
  if (name.length > PRESET_NAME_MAX) return `프리셋 이름은 ${PRESET_NAME_MAX}자 이하로 입력해 주세요.`;
  if (!isValidNumberList(input.fixed, MAX_FIXED)) return `고정수는 ${MAX_FIXED}개 이하, 1~45 사이의 서로 다른 번호여야 합니다.`;
  if (!isValidNumberList(input.excluded, MAX_EXCLUDED)) return `제외수는 ${MAX_EXCLUDED}개 이하, 1~45 사이의 서로 다른 번호여야 합니다.`;
  const excluded = new Set(input.excluded);
  if (input.fixed.some((n) => excluded.has(n))) return '같은 번호를 고정수와 제외수에 동시에 넣을 수 없습니다.';
  return null;
}

/** 프리셋 목록에 새 항목을 더한다. 실패하면 목록은 그대로 두고 error 를 돌려준다. */
export function addPreset(
  list: NumberPreset[],
  input: PresetInput,
  options: { now?: Date; makeId?: () => string } = {},
): { list: NumberPreset[]; error: string | null } {
  const error = validatePresetInput(input);
  if (error) return { list, error };
  const name = input.name.trim();
  if (list.length >= MAX_PRESETS) {
    return { list, error: `프리셋은 최대 ${MAX_PRESETS}개까지 저장할 수 있습니다. 하나를 삭제한 뒤 저장해 주세요.` };
  }
  if (list.some((p) => p.name === name)) return { list, error: '같은 이름의 프리셋이 이미 있습니다.' };
  const now = options.now ?? new Date();
  const makeId = options.makeId ?? (() => `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const preset: NumberPreset = {
    id: makeId(),
    name,
    fixed: uniqueSorted(input.fixed),
    excluded: uniqueSorted(input.excluded),
    createdAt: now.toISOString(),
  };
  return { list: [...list, preset], error: null };
}

export function removePreset(list: NumberPreset[], id: string): NumberPreset[] {
  return list.filter((p) => p.id !== id);
}

/**
 * 이미 JSON 으로 읽은 값에서 형식이 맞는 프리셋만 골라낸다.
 * 이름·id 가 겹치는 항목과 최대 개수를 넘는 항목은 버린다.
 */
export function sanitizePresetItems(parsed: unknown): NumberPreset[] {
  if (!Array.isArray(parsed)) return [];
  const out: NumberPreset[] = [];
  for (const item of parsed) {
    if (out.length >= MAX_PRESETS) break;
    if (typeof item !== 'object' || item === null) continue;
    const p = item as Record<string, unknown>;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.createdAt !== 'string') continue;
    if (!Array.isArray(p.fixed) || !Array.isArray(p.excluded)) continue;
    const id: string = p.id;
    const name: string = p.name.trim();
    const createdAt: string = p.createdAt;
    const fixed = uniqueSorted(p.fixed as number[]);
    const excluded = uniqueSorted(p.excluded as number[]);
    if (validatePresetInput({ name, fixed, excluded }) !== null) continue;
    if (out.some((o) => o.id === id || o.name === name)) continue;
    out.push({ id, name, fixed, excluded, createdAt });
  }
  return out;
}

/** 저장된 JSON 문자열을 읽는다. 깨진 JSON 이면 빈 목록. */
export function parsePresetList(raw: string | null): NumberPreset[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  return sanitizePresetItems(parsed);
}

export function serializePresetList(list: NumberPreset[]): string {
  return JSON.stringify(list);
}

/**
 * 백업에서 읽은 프리셋을 현재 목록에 합친다. 같은 이름은 건너뛰고, 최대 개수를 넘지 않는다.
 * 현재 목록의 항목은 그대로 두며, id 가 겹치면 새 id 를 붙인다.
 */
export function mergePresetsForRestore(
  existing: NumberPreset[],
  incoming: NumberPreset[],
): { list: NumberPreset[]; added: number } {
  const list = [...existing];
  const names = new Set(list.map((p) => p.name));
  const ids = new Set(list.map((p) => p.id));
  let added = 0;
  for (const p of incoming) {
    if (list.length >= MAX_PRESETS) break;
    if (names.has(p.name)) continue;
    const id = ids.has(p.id) ? `${p.id}-r${added}` : p.id;
    list.push({ ...p, id });
    names.add(p.name);
    ids.add(id);
    added += 1;
  }
  return { list, added };
}

/* ------------------------------------------------------------ 되돌리기 · 초기화 상태 전환 (순수 함수) */

export const BUILTIN_PRESET_RECENT3 = 'builtin:recent3';
export const BUILTIN_PRESET_TOP10 = 'builtin:top10';

/** 고정수·제외수 입력란의 한 시점 값. 입력란 문자열 그대로 보관한다. */
export interface NumberFilterSnapshot {
  fixed: string;
  excluded: string;
  /** 지금 적용 중인 프리셋 id. 내장은 BUILTIN_PRESET_*, 사용자 프리셋은 프리셋 id. 직접 수정하면 null. */
  activePresetId: string | null;
}

/** 현재 값과, 되돌리기로 돌아갈 직전 상태를 함께 든다. */
export interface NumberFilterState {
  current: NumberFilterSnapshot;
  prevSnapshot: NumberFilterSnapshot | null;
}

export const EMPTY_NUMBER_FILTER_SNAPSHOT: NumberFilterSnapshot = { fixed: '', excluded: '', activePresetId: null };

export function createNumberFilterState(): NumberFilterState {
  return { current: EMPTY_NUMBER_FILTER_SNAPSHOT, prevSnapshot: null };
}

/** 고정수나 제외수 입력란에 무엇이든 들어 있으면 true. */
export function hasNumberFilterValues(state: NumberFilterState): boolean {
  return state.current.fixed.trim() !== '' || state.current.excluded.trim() !== '';
}

/**
 * 프리셋 칩을 탭했을 때의 상태 전환.
 * - 이미 활성인 칩을 다시 탭하면 해제한다. 직전 상태가 있으면 그 상태로, 없으면 빈 값으로 돌아간다.
 *   해제 직전 상태(프리셋이 적용된 값)는 prevSnapshot 에 남겨, 되돌리기로 다시 적용할 수 있게 한다.
 * - 다른 프리셋을 탭하면 현재 상태를 prevSnapshot 에 저장하고 새 값을 적용한다.
 */
export function applyPresetWithHistory(
  state: NumberFilterState,
  presetId: string,
  nextFixed: string,
  nextExcluded: string,
): NumberFilterState {
  const { current, prevSnapshot } = state;
  if (current.activePresetId === presetId) {
    return { current: prevSnapshot ?? EMPTY_NUMBER_FILTER_SNAPSHOT, prevSnapshot: current };
  }
  return {
    current: { fixed: nextFixed, excluded: nextExcluded, activePresetId: presetId },
    prevSnapshot: current,
  };
}

/** 입력란을 모두 비운다. 이미 비어 있으면 상태를 그대로 돌려준다. 비우기 전 값은 prevSnapshot 에 저장한다. */
export function clearNumbersWithHistory(state: NumberFilterState): NumberFilterState {
  if (!hasNumberFilterValues(state)) return state;
  return { current: EMPTY_NUMBER_FILTER_SNAPSHOT, prevSnapshot: state.current };
}

/** 직전 상태(prevSnapshot)로 정확히 복원하고, prevSnapshot 은 비운다. 되돌릴 상태가 없으면 그대로. */
export function undoNumberFilter(state: NumberFilterState): NumberFilterState {
  if (state.prevSnapshot === null) return state;
  return { current: state.prevSnapshot, prevSnapshot: null };
}

/** 입력란을 직접 고쳤을 때. 프리셋 활성 표시를 해제해 칩과 실제 값이 어긋나지 않게 한다. 직전 상태는 그대로 둔다. */
export function editNumberFilterManually(state: NumberFilterState, fixed: string, excluded: string): NumberFilterState {
  if (state.current.fixed === fixed && state.current.excluded === excluded) return state;
  return { current: { fixed, excluded, activePresetId: null }, prevSnapshot: state.prevSnapshot };
}

/* ------------------------------------------------------------ localStorage */

export function loadPresets(): NumberPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    return parsePresetList(window.localStorage.getItem(PRESET_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** 저장하고 같은 화면의 구독자(프리셋 바 등)에게 바뀌었다고 알린다. */
export function savePresets(list: NumberPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, serializePresetList(list));
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 유지된다.
  }
  window.dispatchEvent(new Event(PRESETS_CHANGED_EVENT));
}

/** 프리셋이 바뀔 때마다 호출된다. 구독을 끊는 함수를 돌려준다. */
export function subscribePresets(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(PRESETS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(PRESETS_CHANGED_EVENT, listener);
}
