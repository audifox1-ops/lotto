/**
 * 토요일 추첨 이후 앱을 열었을 때 신규 회차를 자동으로 가져올지 판단하는 순수 함수 모음.
 * 로또 추첨은 토요일 20:35(KST)에 진행되므로, 그 이후 여유를 두고 21:00 KST 부터 확인한다.
 */

/** 브라우저 세션당 자동 동기화를 한 번만 시도하기 위한 sessionStorage 키 */
export const AUTO_SYNC_SESSION_KEY = 'lotto.v2.autoSyncAttempted';

const CHECK_HOUR_KST = 21;
const KST_OFFSET_HOURS = 9;

/**
 * 마지막 회차의 추첨일(YYYY-MM-DD)로부터 7일 뒤 21:00 KST 의 epoch ms.
 * 추첨일이 없거나 형식이 맞지 않으면 null.
 */
export function nextDrawCheckAt(latestDate: string | null): number | null {
  if (latestDate === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(latestDate);
  if (!m) return null;
  // KST 21:00 은 UTC 12:00 이다. Date.UTC 는 날짜 overflow(예: 12월 33일)를 자동으로 넘긴다.
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 7, CHECK_HOUR_KST - KST_OFFSET_HOURS);
}

/** 지금 신규 회차를 확인해도 되는지 판단한다. */
export function shouldAutoSync(latestDate: string | null, nowMs: number): boolean {
  const at = nextDrawCheckAt(latestDate);
  return at !== null && nowMs >= at;
}
