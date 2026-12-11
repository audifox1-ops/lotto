/** winTypeHtml.mjs 의 타입 선언 (TypeScript 에서 가져오기 위함). */

export interface WinTypeCounts {
  autoWinners?: number;
  manualWinners?: number;
  semiAutoWinners?: number;
}

export interface WinTypeDiagnosis {
  counts: WinTypeCounts;
  ok: boolean;
  kind: 'ok' | 'error' | 'not_drawn' | 'no_breakdown';
  reason?: string;
  http: { status?: number; location?: string | null; contentType?: string | null; bodyLength?: number };
}

export const WIN_TYPE_URL: string;
export function winTypeUrl(round: number): string;
export function decodeWinTypeHtml(bytes: Uint8Array): string;
export function parseWinTypeFromHtml(html: string): WinTypeCounts;
export function fetchWinTypeDiagnosed(
  round: number,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<WinTypeDiagnosis>;
export function fetchWinTypeSafe(
  round: number,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<WinTypeCounts>;
