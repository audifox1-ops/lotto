/**
 * 로또 6/45 추첨 시각 계산 (매주 토요일 20:35, 한국 시간).
 * 한국은 서머타임이 없으므로 고정 오프셋(+9시간)으로 계산한다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DRAW_HOUR = 20;
const DRAW_MINUTE = 35;
/** 추첨 직후 결과가 공식 사이트에 올라오기까지 기다리는 여유 시간 */
const SETTLE_MS = 30 * 60 * 1000;

const kstDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const kstLabelFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** 기준 시각 이후 가장 가까운 토요일 20:35 (한국 시간). 정확히 추첨 시각이면 다음 주로 넘긴다. */
export function nextDrawAt(now: Date): Date {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const daysUntilSat = (6 - kst.getUTCDay() + 7) % 7;
  let at = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + daysUntilSat, DRAW_HOUR, DRAW_MINUTE) - KST_OFFSET_MS;
  if (at <= now.getTime()) at += WEEK_MS;
  return new Date(at);
}

/** 기준 시각 이전(또는 같은) 가장 최근 추첨 시각 */
export function previousDrawAt(now: Date): Date {
  return new Date(nextDrawAt(now).getTime() - WEEK_MS);
}

/** 한국 시간 날짜 문자열 (YYYY-MM-DD). 회차의 date 필드와 같은 형식이다. */
export function kstDateString(d: Date): string {
  return kstDateFormat.format(d);
}

/** 사람이 읽는 한국 시간 표기. 예: 12. 12.(토) 20:35 */
export function formatKst(d: Date): string {
  return kstLabelFormat.format(d);
}

/**
 * 동기화가 실패했을 때 보여 줄 안내 문구.
 * 추첨 전이나 추첨 직후에는 서버 고장이 아니라 결과 대기일 가능성이 높으므로 그 사실을 알린다.
 * 해당하지 않으면 null 을 돌려 주고, 호출하는 쪽이 일반 오류 문구를 쓴다.
 */
export function syncFailureHint(now: Date, latestDrawDate: string | null): string | null {
  const prev = previousDrawAt(now);
  const prevDate = kstDateString(prev);
  const next = nextDrawAt(now);
  if (latestDrawDate === null || latestDrawDate < prevDate) return null;
  if (now.getTime() - prev.getTime() < SETTLE_MS) {
    return '추첨 직후라 결과가 아직 올라오지 않았을 수 있습니다. 몇 분 뒤 다시 눌러 주세요.';
  }
  return `아직 추첨 전입니다. 다음 추첨은 ${formatKst(next)}입니다. 추첨 뒤에 다시 눌러 주세요.`;
}
