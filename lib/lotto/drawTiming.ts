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

export const AWAITING_RESULT_MESSAGE = '추첨 직후라 결과가 아직 올라오지 않았을 수 있습니다. 몇 분 뒤 다시 눌러 주세요.';

/**
 * 직전 추첨이 끝난 지 30분이 안 됐는데 저장된 최신 회차가 아직 그 추첨 전 회차라면 true.
 * 이때 새 회차가 없다는 응답은 "최신"이 아니라 결과 대기 상태다.
 */
export function isAwaitingDrawResult(now: Date, latestDrawDate: string | null): boolean {
  if (latestDrawDate === null) return false;
  const prev = previousDrawAt(now);
  if (now.getTime() - prev.getTime() >= SETTLE_MS) return false;
  return latestDrawDate < kstDateString(prev);
}

/**
 * 추천을 만든 시각이 "목표 회차 추첨 전"인지 판정한다.
 * 생성 시각 직전 추첨 날짜가 저장된 최신 회차 날짜보다 늦으면 목표 회차는 이미 추첨된 뒤다.
 */
export function generatedBeforeTargetDraw(generatedAt: Date, latestDrawDate: string | null): boolean {
  if (latestDrawDate === null) return true;
  return kstDateString(previousDrawAt(generatedAt)) <= latestDrawDate;
}

export interface SyncErrorInput {
  errorKind?: 'upstream' | 'server';
  httpStatus?: number;
  /** 서버나 동행복권이 돌려준 원래 사유 */
  error?: string;
  now: Date;
  latestDrawDate: string | null;
}

/**
 * 동기화 실패를 원인별로 안내한다.
 * - 동행복권 사이트 응답 실패(upstream): 추첨 직후면 결과 미게시일 수 있음을 함께 알린다.
 * - 앱 서버 오류(server): 결과 미게시와 다른 문제이므로 그 사실을 분명히 적는다.
 */
export function syncErrorGuidance(input: SyncErrorInput): { message: string; detail: string } {
  if (input.errorKind === 'upstream') {
    const awaiting = isAwaitingDrawResult(input.now, input.latestDrawDate);
    return {
      message: awaiting
        ? '동행복권 사이트가 아직 응답하지 않았습니다. 추첨 직후라 결과가 아직 올라오지 않았을 수 있으니 5~10분 뒤 다시 눌러 주세요.'
        : '동행복권 사이트가 응답하지 않았습니다. 잠시 뒤 다시 눌러 주세요.',
      detail: `동행복권 응답: ${input.error ?? '사유를 알 수 없음'}`,
    };
  }
  return {
    message:
      '앱 서버가 오류를 돌려줬습니다. 추첨 결과가 아직 없는 것과는 다른 문제라서 기다려도 해결되지 않을 수 있습니다. 같은 오류가 반복되면 아래 상세 내용을 알려 주세요.',
    detail: `앱 서버 HTTP ${input.httpStatus ?? '알 수 없음'}${input.error ? ` · ${input.error}` : ''}`,
  };
}

/**
 * 동기화가 실패했을 때 보여 줄 안내 문구.
 * 추첨 전이나 추첨 직후에는 서버 고장이 아니라 결과 대기일 가능성이 높으므로 그 사실을 알린다.
 * 해당하지 않으면 null 을 돌려 주고, 호출하는 쪽이 일반 오류 문구를 쓴다.
 */
export function syncFailureHint(now: Date, latestDrawDate: string | null): string | null {
  if (latestDrawDate === null) return null;
  if (isAwaitingDrawResult(now, latestDrawDate)) return AWAITING_RESULT_MESSAGE;
  const prev = previousDrawAt(now);
  const prevDate = kstDateString(prev);
  const next = nextDrawAt(now);
  if (latestDrawDate < prevDate) return null;
  if (now.getTime() - prev.getTime() < SETTLE_MS) return AWAITING_RESULT_MESSAGE;
  return `아직 추첨 전입니다. 다음 추첨은 ${formatKst(next)}입니다. 추첨 뒤에 다시 눌러 주세요.`;
}
