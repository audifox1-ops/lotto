/**
 * 토요일 마감·추첨 알림 캘린더(.ics) 생성기.
 * - 19:30 KST: 판매 마감 30분 전 (구매 알림)
 * - 21:05 KST: 추첨 직후 당첨 결과 확인 (동기화 알림)
 * 두 일정 모두 매주 토요일에 반복된다. 시각은 UTC 로 적어 시간대 설정과 무관하게 같은 시각을 가리킨다.
 */

/** 19:30 KST = 10:30 UTC */
const DEADLINE_UTC = { hour: 10, minute: 30 };
/** 21:05 KST = 12:05 UTC */
const RESULT_UTC = { hour: 12, minute: 5 };

const pad = (n: number) => String(n).padStart(2, '0');

function icsStamp(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** 다음 토요일 (UTC) 날짜 중 지금 이후 가장 가까운 날을 시각과 함께 돌려준다. */
export function nextSaturdayAt(now: Date, hour: number, minute: number): Date {
  const candidate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute, 0));
  const daysUntil = (6 - candidate.getUTCDay() + 7) % 7;
  candidate.setUTCDate(candidate.getUTCDate() + daysUntil);
  if (candidate.getTime() <= now.getTime()) candidate.setUTCDate(candidate.getUTCDate() + 7);
  return candidate;
}

function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function event(uid: string, start: Date, summary: string, description: string, stamp: Date): string[] {
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@lotto-quant-lab`,
    `DTSTAMP:${icsStamp(stamp)}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    'RRULE:FREQ=WEEKLY;BYDAY=SA',
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(summary)}`,
    'TRIGGER:-PT0M',
    'END:VALARM',
    'END:VEVENT',
  ];
}

/** 토요일 알림 두 개(마감 30분 전, 당첨 결과 확인)를 담은 .ics 문자열을 만든다. CRLF 줄바꿈. */
export function buildSaturdayReminderIcs(now: Date = new Date()): string {
  const deadline = nextSaturdayAt(now, DEADLINE_UTC.hour, DEADLINE_UTC.minute);
  const result = nextSaturdayAt(now, RESULT_UTC.hour, RESULT_UTC.minute);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lotto Quant Lab//Saturday Reminder//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...event('lotto-deadline', deadline, '로또 구매 마감 30분 전 (19:30)', '토요일 판매 마감 전에 번호를 확인하고 구매하세요.', now),
    ...event('lotto-result', result, '로또 추첨 결과 확인 (21:05)', '데이터 관리 탭에서 최신 회차를 동기화하면 자동 채점이 반영됩니다.', now),
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/** 브라우저에서 .ics 파일을 내려받는다. 브라우저 밖(서버)에서는 아무 일도 하지 않는다. */
export function downloadSaturdayReminderIcs(now: Date = new Date()): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([buildSaturdayReminderIcs(now)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lotto-saturday-reminder.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
