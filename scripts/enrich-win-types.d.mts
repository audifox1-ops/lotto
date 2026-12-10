/** enrich-win-types.mjs 의 타입 선언 (테스트에서 가져오기 위함). */

export interface WinTable {
  header: string[];
  rows: string[][];
}

export interface TargetOptions {
  from?: number;
  to?: number;
  limit?: number;
  force?: boolean;
}

export interface WinCounts {
  autoWinners?: number;
  manualWinners?: number;
  semiAutoWinners?: number;
}

export const WIN_COLUMNS: string[];
export function parseTsv(text: string): WinTable;
export function ensureWinTypeColumns(table: WinTable): WinTable;
export function winColumnIndexes(table: WinTable): Record<'autoWinners' | 'manualWinners' | 'semiAutoWinners', number>;
export function roundColumnIndex(table: WinTable): number;
export function selectTargets(table: WinTable, options?: TargetOptions): { round: number; rowIndex: number }[];
export function applyWinType(table: WinTable, rowIndex: number, counts: WinCounts): boolean;
export function serializeTsv(table: WinTable): string;
export function writeAtomic(file: string, text: string): Promise<void>;
export function fetchWithRetry(
  round: number,
  options?: { retries?: number; delayMs?: number; fetchImpl?: typeof fetch },
): Promise<{ counts: WinCounts; ok: boolean }>;
export function main(argv?: string[]): Promise<void>;
export function parseWinTypeFromHtml(html: string): WinCounts;
export function winTypeUrl(round: number): string;
