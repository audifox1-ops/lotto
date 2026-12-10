/** winTypeHtml.mjs 의 타입 선언 (TypeScript 에서 가져오기 위함). */

export interface WinTypeCounts {
  autoWinners?: number;
  manualWinners?: number;
  semiAutoWinners?: number;
}

export const WIN_TYPE_URL: string;
export function winTypeUrl(round: number): string;
export function decodeWinTypeHtml(bytes: Uint8Array): string;
export function parseWinTypeFromHtml(html: string): WinTypeCounts;
export function fetchWinTypeSafe(
  round: number,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<WinTypeCounts>;
