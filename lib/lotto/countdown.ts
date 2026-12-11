/**
 * 토요일 판매 마감 카운트다운 (KST, UTC+9, 서머타임 없음).
 *
 * - 판매 마감: 다음 토요일 20:00.
 * - 20:00 ~ 20:45 : 추첨 대기 (판매 종료)
 * - 20:45 ~ 21:15 : 추첨 결과 반영 중
 * - 그 밖의 시간 : 다음 마감까지 남은 시간을 보여 준다.
 */

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SATURDAY = 6;
const DEADLINE_MIN = 20 * 60;
const DRAW_END_MIN = 20 * 60 + 45;
const RESULT_END_MIN = 21 * 60 + 15;

export type SalesStatus = 'open' | 'drawing' | 'result_pending';

export interface SalesCountdown {
  status: SalesStatus;
  /** 다음 마감 시각 (UTC Date). 추첨 대기 중이면 오늘 20:00 */
  deadline: Date;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  /** 화면에 그대로 쓰는 문구 */
  label: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 주어진 시각(now)의 판매 마감 상태와 카운트다운을 계산한다. 시간 의존 로직을 테스트하려고 now 를 받는다. */
export function getSalesCountdownKst(now: Date): SalesCountdown {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const dow = kst.getUTCDay();
  const minutesOfDay = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const todayStartUtc = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  const deadlineOn = (dayOffset: number) => new Date(todayStartUtc + dayOffset * DAY_MS + DEADLINE_MIN * MINUTE_MS - KST_OFFSET_MS);

  if (dow === SATURDAY && minutesOfDay >= DEADLINE_MIN && minutesOfDay < DRAW_END_MIN) {
    return {
      status: 'drawing',
      deadline: deadlineOn(0),
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      label: '추첨 대기 중 (20:00~20:45)',
    };
  }
  if (dow === SATURDAY && minutesOfDay >= DRAW_END_MIN && minutesOfDay < RESULT_END_MIN) {
    return {
      status: 'result_pending',
      deadline: deadlineOn(0),
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      label: '추첨 결과 반영 중 (20:45~21:15)',
    };
  }

  // 다음 마감: 토요일 20:00 전이면 오늘, 그 밖이면 가장 가까운 다음 토요일.
  let daysAhead = (SATURDAY - dow + 7) % 7;
  if (daysAhead === 0 && minutesOfDay >= RESULT_END_MIN) daysAhead = 7;
  const deadline = deadlineOn(daysAhead);
  const remainingMs = Math.max(0, deadline.getTime() - now.getTime());
  const days = Math.floor(remainingMs / DAY_MS);
  const hours = Math.floor((remainingMs % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((remainingMs % HOUR_MS) / MINUTE_MS);
  return {
    status: 'open',
    deadline,
    remainingMs,
    days,
    hours,
    minutes,
    label: `판매 마감까지 ${days}일 ${pad2(hours)}시간 ${pad2(minutes)}분`,
  };
}
