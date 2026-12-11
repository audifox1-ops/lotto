import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import { NUM_MAX, NUM_MIN, PICK_COUNT } from './constants';
import type { DataReport, Draw } from './types';

export class LottoDataError extends Error {}

export class ColumnMappingError extends LottoDataError {
  readonly missing: string[];
  readonly columns: string[];

  constructor(missing: string[], columns: string[]) {
    super(`필수 컬럼을 찾지 못했습니다: ${missing.join(', ')}`);
    this.missing = missing;
    this.columns = columns;
  }
}

const RANK_KEYS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;
const RANK_KO = ['1등', '2등', '3등', '4등', '5등'];

/** 표준 컬럼 -> 별칭 목록. 비교 시 공백·밑줄·하이픈을 무시하고 대소문자를 구분하지 않는다. */
const ALIAS_GROUPS: Record<string, string[]> = {
  round: ['회차', 'round', 'drwNo', '회차번호', '추첨회차'],
  date: ['drwNoDate', '날짜', '추첨일', '추첨일자', 'date', 'drawDate'],
  bonus: ['bonus', '보너스', '보너스번호', 'bnusNo', 'bonusNo'],
  totSellamnt: ['totSellamnt', '총판매금액', 'totalSales'],
};
for (let i = 1; i <= PICK_COUNT; i++) {
  ALIAS_GROUPS[`n${i}`] = [`n${i}`, `No${i}`, `번호${i}`, `num${i}`, `drwtNo${i}`, `${i}번`];
}
RANK_KEYS.forEach((key, idx) => {
  ALIAS_GROUPS[`${key}Winamnt`] = [`${key}Winamnt`, `${RANK_KO[idx]}당첨금`];
  ALIAS_GROUPS[`${key}PrzwnerCo`] = [`${key}PrzwnerCo`, `${RANK_KO[idx]}당첨자수`, `${RANK_KO[idx]}당첨자`];
});
/** 1등 배출 방식별 당첨자 수 (선택 컬럼). "1등 자동 당첨자" 는 이 앱이 내보내는 엑셀의 열 이름이다. */
ALIAS_GROUPS.autoWinners = ['autoWinners', 'auto_winners', '자동', '1등 자동 당첨자'];
ALIAS_GROUPS.manualWinners = ['manualWinners', 'manual_winners', '수동', '1등 수동 당첨자'];
ALIAS_GROUPS.semiAutoWinners = ['semiAutoWinners', 'semi_auto_winners', '반자동', '1등 반자동 당첨자'];

/** 배출 방식 컬럼의 표준 이름 (TSV 헤더에 기록하는 이름과 같다) */
export const WIN_TYPE_COLUMNS = ['autoWinners', 'manualWinners', 'semiAutoWinners'] as const;

export const REQUIRED_COLUMNS = ['round', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'bonus'];

export function normalizeHeader(name: string): string {
  return name.trim().replace(/[\s_-]+/g, '').toLowerCase();
}

const LOOKUP = new Map<string, string>();
for (const [std, aliases] of Object.entries(ALIAS_GROUPS)) {
  LOOKUP.set(normalizeHeader(std), std);
  for (const alias of aliases) {
    if (!LOOKUP.has(normalizeHeader(alias))) LOOKUP.set(normalizeHeader(alias), std);
  }
}

/** 원본 헤더 목록을 표준 컬럼명으로 대응시킨다. 수동 매핑이 자동 매핑보다 우선한다. */
export function resolveMapping(headers: string[], manual: Record<string, string> = {}): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const header of headers) {
    const std = LOOKUP.get(normalizeHeader(header));
    if (std !== undefined && !(std in mapping)) mapping[std] = header;
  }
  for (const [std, original] of Object.entries(manual)) {
    if (std in ALIAS_GROUPS && headers.includes(original)) mapping[std] = original;
  }
  const missing = REQUIRED_COLUMNS.filter((col) => !(col in mapping));
  if (missing.length > 0) throw new ColumnMappingError(missing, headers);
  return mapping;
}

/** 과학적 표기법(1.15E+11), 천 단위 콤마, 빈 값을 안전하게 숫자로 바꾼다. 실패하면 null. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/,/g, '').trim();
  if (cleaned === '' || cleaned === '-' || cleaned.toLowerCase() === 'nan') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : null;
}

/** 번호 6개와 보너스로 Draw 를 만든다. 번호는 오름차순으로 정렬한다. */
export function makeDraw(input: {
  round: number;
  date?: string | null;
  numbers: number[];
  bonus: number;
  winAmounts?: (number | null)[];
  winners?: (number | null)[];
  totalSales?: number | null;
  autoWinners?: number | null;
  manualWinners?: number | null;
  semiAutoWinners?: number | null;
}): Draw {
  const draw: Draw = {
    round: input.round,
    date: input.date ?? null,
    numbers: [...input.numbers].sort((a, b) => a - b),
    bonus: input.bonus,
    winAmounts: input.winAmounts ?? [null, null, null, null, null],
    winners: input.winners ?? [null, null, null, null, null],
    totalSales: input.totalSales ?? null,
  };
  // 배출 방식은 수집된 회차에만 필드를 둔다 (수집 전 회차는 필드가 없어야 기존 데이터와 동일하다).
  if (input.autoWinners !== undefined) draw.autoWinners = input.autoWinners;
  if (input.manualWinners !== undefined) draw.manualWinners = input.manualWinners;
  if (input.semiAutoWinners !== undefined) draw.semiAutoWinners = input.semiAutoWinners;
  return draw;
}

/** 원본 행 목록을 정제된 Draw 목록(회차 오름차순)으로 바꾼다. 탈락 사유는 report.dropped 에 센다. */
export function normalizeRows(
  rows: Record<string, unknown>[],
  headers: string[],
  source: string,
  manual: Record<string, string> = {},
): { draws: Draw[]; report: DataReport } {
  const mapping = resolveMapping(headers, manual);
  const dropped: Record<string, number> = {};
  const bump = (reason: string) => {
    dropped[reason] = (dropped[reason] ?? 0) + 1;
  };
  const get = (row: Record<string, unknown>, std: string): unknown =>
    mapping[std] !== undefined ? row[mapping[std]] : undefined;

  const seen = new Set<number>();
  const draws: Draw[] = [];

  for (const row of rows) {
    const roundRaw = parseNumber(get(row, 'round'));
    const numRaw = Array.from({ length: PICK_COUNT }, (_, i) => parseNumber(get(row, `n${i + 1}`)));
    const bonusRaw = parseNumber(get(row, 'bonus'));

    if (roundRaw === null || bonusRaw === null || numRaw.some((v) => v === null)) {
      bump('결측치 또는 숫자가 아닌 값');
      continue;
    }
    const values = numRaw as number[];
    if (!Number.isInteger(roundRaw) || !Number.isInteger(bonusRaw) || values.some((v) => !Number.isInteger(v))) {
      bump('정수가 아닌 값');
      continue;
    }
    if (roundRaw <= 0 || bonusRaw < NUM_MIN || bonusRaw > NUM_MAX || values.some((v) => v < NUM_MIN || v > NUM_MAX)) {
      bump(`번호 범위 초과 (${NUM_MIN}~${NUM_MAX} 아님)`);
      continue;
    }
    if (new Set(values).size !== PICK_COUNT) {
      bump('본번호 중복');
      continue;
    }
    if (values.includes(bonusRaw)) {
      bump('보너스 번호가 본번호와 중복');
      continue;
    }
    if (seen.has(roundRaw)) {
      bump('회차 중복');
      continue;
    }
    seen.add(roundRaw);

    draws.push(
      makeDraw({
        round: roundRaw,
        date: normalizeDate(get(row, 'date')),
        numbers: values,
        bonus: bonusRaw,
        winAmounts: RANK_KEYS.map((key) => parseNumber(get(row, `${key}Winamnt`))),
        winners: RANK_KEYS.map((key) => parseNumber(get(row, `${key}PrzwnerCo`))),
        totalSales: parseNumber(get(row, 'totSellamnt')),
        // 열이 파일에 없으면 undefined 로 남겨 "미수집" 상태를 유지한다.
        autoWinners: mapping.autoWinners !== undefined ? parseNumber(get(row, 'autoWinners')) : undefined,
        manualWinners: mapping.manualWinners !== undefined ? parseNumber(get(row, 'manualWinners')) : undefined,
        semiAutoWinners:
          mapping.semiAutoWinners !== undefined ? parseNumber(get(row, 'semiAutoWinners')) : undefined,
      }),
    );
  }

  if (draws.length === 0) {
    throw new LottoDataError('유효한 행이 없습니다. 컬럼 매핑과 데이터 값을 확인하세요.');
  }
  draws.sort((a, b) => a.round - b.round);
  return {
    draws,
    report: { source, sourceRows: rows.length, validRows: draws.length, dropped, mapping },
  };
}

/** UTF-8 을 먼저 시도하고, 실패하면 EUC-KR 라벨로 디코딩한다. (브라우저의 euc-kr 은 CP949 를 포함) */
export function decodeBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

export function detectDelimiter(line: string): string {
  const candidates = ['\t', ',', ';', '|'];
  let best = ',';
  let bestCount = 0;
  for (const sep of candidates) {
    const count = line.split(sep).length - 1;
    if (count > bestCount) {
      best = sep;
      bestCount = count;
    }
  }
  return best;
}

export function parseDelimitedText(
  text: string,
  source: string,
  manual: Record<string, string> = {},
): { draws: Draw[]; report: DataReport } {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? '';
  const delimiter = detectDelimiter(firstLine);
  const result = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    delimiter,
    skipEmptyLines: true,
    transformHeader: (header: string) => header.trim(),
  });
  const headers = result.meta.fields ?? [];
  return normalizeRows(result.data, headers, source, manual);
}

/** exceljs 셀 값을 파서가 이해하는 기본형(숫자·문자열·Date·null)으로 바꾼다. 수식은 계산된 결과를 쓴다. */
function cellPlainValue(value: ExcelJS.CellValue | undefined): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('formula' in value) return cellPlainValue(value.result);
    if ('text' in value) return String(value.text);
    return null;
  }
  return value;
}

/** .xlsx / .xlsm 첫 번째 시트를 읽는다. 첫 행은 열 이름이고, 값이 하나도 없는 행은 건너뛴다. */
export async function parseWorkbook(
  data: ArrayBuffer,
  source: string,
  manual: Record<string, string> = {},
): Promise<{ draws: Draw[]; report: DataReport }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data);
  } catch {
    throw new LottoDataError('엑셀 파일을 읽을 수 없습니다. 파일이 손상되었거나 .xlsx 형식이 아닙니다.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new LottoDataError('엑셀 파일에 시트가 없습니다.');

  const columns: { index: number; key: string }[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, index) => {
    const key = String(cellPlainValue(cell.value) ?? '').trim();
    if (key !== '') columns.push({ index, key });
  });
  if (columns.length === 0) throw new LottoDataError('엑셀 파일의 첫 행에 열 이름이 없습니다.');

  const rows: Record<string, unknown>[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const record: Record<string, unknown> = {};
    let hasValue = false;
    for (const { index, key } of columns) {
      const value = cellPlainValue(row.getCell(index).value);
      record[key] = value;
      if (value !== null && value !== '') hasValue = true;
    }
    if (hasValue) rows.push(record);
  }
  if (rows.length === 0) throw new LottoDataError('엑셀 파일에 데이터 행이 없습니다.');
  return normalizeRows(rows, columns.map((c) => c.key), source, manual);
}

/** 파일 이름의 확장자로 형식을 정해 파싱한다. */
export async function parseLottoFile(
  name: string,
  data: ArrayBuffer,
  manual: Record<string, string> = {},
): Promise<{ draws: Draw[]; report: DataReport }> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'xls') {
    throw new LottoDataError('구형 .xls 파일은 지원하지 않습니다. 엑셀에서 .xlsx 로 저장한 뒤 다시 올려 주세요.');
  }
  if (ext === 'xlsx' || ext === 'xlsm') return parseWorkbook(data, name, manual);
  if (ext !== 'csv' && ext !== 'tsv' && ext !== 'txt') {
    throw new LottoDataError(`지원하지 않는 파일 형식입니다: .${ext}`);
  }
  return parseDelimitedText(decodeBytes(new Uint8Array(data)), name, manual);
}

/** 같은 회차는 overrides 가 이긴다. 결과는 회차 오름차순. */
export function mergeDraws(base: Draw[], overrides: Draw[]): Draw[] {
  const map = new Map<number, Draw>();
  for (const draw of base) map.set(draw.round, draw);
  for (const draw of overrides) map.set(draw.round, keepKnownWinTypes(map.get(draw.round), draw));
  return [...map.values()].sort((a, b) => a.round - b.round);
}

/**
 * 덮어쓰는 회차에 배출 방식 값이 없으면(구버전 캐시처럼 미수집) 기존 값을 살린다.
 * 나머지 필드는 덮어쓴 값을 그대로 쓴다.
 */
function keepKnownWinTypes(prev: Draw | undefined, next: Draw): Draw {
  if (!prev) return next;
  const out: Draw = { ...next };
  for (const key of WIN_TYPE_COLUMNS) {
    if (typeof next[key] !== 'number' && typeof prev[key] === 'number') out[key] = prev[key];
  }
  return out;
}

/** 자동·수동 집계가 모두 숫자로 있으면 true (반자동은 없을 수 있다) */
export function hasWinTypeBreakdown(d: Pick<Draw, 'autoWinners' | 'manualWinners'> | undefined): boolean {
  return !!d && typeof d.autoWinners === 'number' && typeof d.manualWinners === 'number';
}

/**
 * 저장된 회차(overrides)에 배출 방식이 빠져 있는데 병합 결과(merged)에는 값이 있는 회차.
 * 이 회차만 저장소에 다시 써서 구버전 캐시를 고친다.
 */
export function winTypeHealTargets(overrides: Draw[], merged: Draw[]): Draw[] {
  const byRound = new Map(overrides.map((d) => [d.round, d]));
  return merged.filter((m) => {
    const o = byRound.get(m.round);
    return o !== undefined && WIN_TYPE_COLUMNS.some((k) => o[k] !== m[k]);
  });
}

/** 직접 입력한 회차의 유효성 검사. 오류 메시지 목록을 반환한다 (빈 배열이면 통과). */
export function validateManualDraw(round: number, numbers: number[], bonus: number): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(round) || round <= 0) errors.push('회차는 1 이상의 정수여야 합니다.');
  if (numbers.length !== PICK_COUNT) errors.push('본번호는 6개여야 합니다.');
  if (numbers.some((n) => !Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX)) {
    errors.push(`번호는 ${NUM_MIN}~${NUM_MAX} 사이의 정수여야 합니다.`);
  }
  if (new Set(numbers).size !== numbers.length) errors.push('본번호에 중복이 있습니다.');
  if (!Number.isInteger(bonus) || bonus < NUM_MIN || bonus > NUM_MAX) {
    errors.push(`보너스 번호는 ${NUM_MIN}~${NUM_MAX} 사이의 정수여야 합니다.`);
  } else if (numbers.includes(bonus)) {
    errors.push('보너스 번호가 본번호와 중복됩니다.');
  }
  return errors;
}

export function parseLottoText(text: string, source: string, manual: Record<string, string> = {}) {
  return parseDelimitedText(text, source, manual);
}
