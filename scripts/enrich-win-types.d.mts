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

export interface RoundFetchResult {
  counts: WinCounts;
  ok: boolean;
  kind: string;
  reason?: string;
  http: { status?: number; location?: string | null; contentType?: string | null; bodyLength?: number };
  attempts: number;
}

export const WIN_COLUMNS: string[];
export function parseTsv(text: string): WinTable;
export function ensureWinTypeColumns(table: WinTable): WinTable;
export function winColumnIndexes(table: WinTable): Record<'autoWinners' | 'manualWinners' | 'semiAutoWinners', number>;
export function roundColumnIndex(table: WinTable): number;
export function selectTargets(table: WinTable, options?: TargetOptions): { round: number; rowIndex: number }[];
export function applyWinType(table: WinTable, rowIndex: number, counts: WinCounts): boolean;
export function serializeTsv(table: WinTable): string;
export function shouldWriteTable(input: { filled: number }): boolean;
export function writeAtomic(file: string, text: string): Promise<void>;
export function fetchWithRetry(
  round: number,
  options?: { retries?: number; delayMs?: number; timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<RoundFetchResult>;
export function formatDebugLine(round: number, r: RoundFetchResult): string;
export function summarizeFailures(failures: { round: number; reason: string }[]): { reason: string; n: number }[];
export function main(argv?: string[]): Promise<void>;
export function parseWinTypeFromHtml(html: string): WinCounts;
export function winTypeUrl(round: number): string;
