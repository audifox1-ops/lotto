/** stores.mjs 의 타입 선언 (TypeScript 에서 가져오기 위함). */

export type StoreMethod = '자동' | '수동' | '반자동';

export interface WinningStore {
  /** 판매점 고유 번호 (ltShpId) */
  id: string;
  name: string;
  /** 도로명 주소. 인터넷 판매는 '동행복권(dhlottery.co.kr)' */
  address: string;
  phone: string | null;
  /** 시·도 (서울, 경기, 부산 …). 응답에 없으면 빈 문자열 */
  region: string;
  rank: 1 | 2;
  /** 1등 배출 방식. 2등 줄에는 없다 */
  method: StoreMethod | null;
  /** 지도에 찍을 수 있는 좌표. 없으면 null */
  lat: number | null;
  lng: number | null;
  round: number;
  /** 인터넷 복권 판매 사이트 (오프라인 방문 불가) */
  isOnline: boolean;
  /** 폐점한 판매점 */
  closed: boolean;
}

export interface AggregatedStore extends WinningStore {
  /** 최근 N회에서 1등을 배출한 횟수 (회차 기준) */
  rank1Count: number;
  /** 최근 N회에서 2등을 배출한 횟수 (회차 기준) */
  rank2Count: number;
  /** rank1Count + rank2Count */
  totalWins: number;
  /** 1·2등을 배출한 회차 (내림차순). 회차를 모르는 항목은 빠진다 */
  winningRounds: number[];
}

export interface HttpInfo {
  status?: number;
  location?: string | null;
  contentType?: string | null;
  bodyLength?: number;
}

export const WN_SHP_API_URL: string;
export const WN_SHP_REFERER: string;
export const WN_SHP_USER_AGENT: string;

export function wnShpUrl(round: number): string;
export function storeAggregateKey(store: Partial<WinningStore>): string;
export function aggregateStores(stores: WinningStore[]): AggregatedStore[];
export function compareAggregatedStores(a: AggregatedStore, b: AggregatedStore): number;
export function readStoreMethod(code: unknown, label: unknown): StoreMethod | null;
export function readCoordinates(lat: unknown, lng: unknown): { lat: number | null; lng: number | null };
export function parseWinningStoresPayload(
  payload: unknown,
  round: number,
): { kind: 'ok'; stores: WinningStore[]; rowCount: number; skipped: number } | { kind: 'error'; reason: string };
export function fetchWinningStores(
  round: number,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<
  | { kind: 'ok'; stores: WinningStore[]; rowCount: number; skipped: number; http: HttpInfo }
  | { kind: 'empty'; http: HttpInfo }
  | { kind: 'error'; reason: string; timeout: boolean; http: HttpInfo }
>;
export function latestRoundCandidate(now?: Date): number;
