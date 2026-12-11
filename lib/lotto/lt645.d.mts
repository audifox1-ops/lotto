/** lt645.mjs 의 타입 선언 (TypeScript 에서 가져오기 위함). */

export interface WinTypeCounts {
  autoWinners: number;
  manualWinners: number;
  semiAutoWinners: number;
}

export interface Lt645Record {
  round: number;
  /** YYYY-MM-DD */
  date: string | null;
  numbers: number[];
  bonus: number;
  winAmounts: (number | null)[];
  winners: (number | null)[];
  totalSales: number | null;
  winType: WinTypeCounts | null;
  winTypeReason: string | null;
}

export interface HttpInfo {
  status?: number;
  location?: string | null;
  contentType?: string | null;
  bodyLength?: number;
}

export const LT645_API_URL: string;
export const LT645_REFERER: string;
export const LT645_USER_AGENT: string;
export function lt645Url(round: number): string;
export function readWinType(item: Record<string, unknown>): { winType: WinTypeCounts | null; reason?: string };
export function parseLt645Payload(
  payload: unknown,
  round: number,
): { kind: 'ok'; record: Lt645Record } | { kind: 'not_drawn' } | { kind: 'error'; reason: string };
export function fetchLt645Round(
  round: number,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<
  | { kind: 'ok'; record: Lt645Record; http: HttpInfo }
  | { kind: 'not_drawn'; http: HttpInfo }
  | { kind: 'error'; reason: string; timeout: boolean; http: HttpInfo }
>;
