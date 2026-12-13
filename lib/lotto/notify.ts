/**
 * 토요일 추첨 알림 (브라우저 Notification API) — 순수 계산 부분.
 *
 * 브라우저 알림은 https(또는 localhost)에서만, 그리고 Notification API 가 있는 브라우저에서만 쓸 수 있다.
 * 아이폰 사파리는 홈 화면에 추가한 앱(PWA)이 아닌 탭에서는 Notification 자체가 없다.
 * 그래서 화면은 지원 여부를 확인해 불가능한 이유를 정확히 알려 주고, 대신 캘린더(.ics) 알림을 권한다.
 *
 * 앱이 켜져 있을 때는 새 회차가 반영되는 순간, 그리고 토요일 21:05(결과 확인 시간)에 로컬 알림을 띄운다.
 * 앱을 닫아 둔 채로 오는 푸시는 스토어 앱 버전에서 지원할 예정이다.
 */

/** 알림 사용 여부 (localStorage '1' / '0') */
export const NOTIFY_ENABLED_KEY = 'lotto.v2.saturdayNotifyEnabled';
/** 마지막으로 알림을 보낸 회차 */
export const NOTIFY_LAST_ROUND_KEY = 'lotto.v2.saturdayNotifyLastRound';
/** 마지막으로 토요일 결과 확인 알림을 보낸 날 (YYYY-MM-DD) */
export const NOTIFY_LAST_SATURDAY_KEY = 'lotto.v2.saturdayNotifyLastSaturday';

export type NotifySupport = 'supported' | 'insecure' | 'unsupported';

/** 알림을 켤 수 있는 환경인지 판정한다. */
export function notifySupport(env: { hasNotificationApi: boolean; isSecureContext: boolean }): NotifySupport {
  if (!env.isSecureContext) return 'insecure';
  return env.hasNotificationApi ? 'supported' : 'unsupported';
}

/** 알림을 켤 수 없을 때 보여 줄 안내. 아이폰 탭이면 홈 화면 추가(PWA) 안내를 덧붙인다. */
export function notifyUnsupportedMessage(support: NotifySupport, env: { isIos: boolean; isStandalone: boolean }): string {
  if (support === 'insecure') {
    return '이 화면은 보안 연결(https)이 아니라 브라우저 알림을 켤 수 없습니다. 대신 아래 캘린더 알림(.ics)을 등록하면 토요일 19:30·21:05에 알림을 받을 수 있습니다.';
  }
  if (env.isIos && !env.isStandalone) {
    return '아이폰 사파리 탭에서는 브라우저 알림을 지원하지 않습니다. 홈 화면에 추가한 앱에서도 알림은 아직 지원되지 않으며, 앱을 닫아 둔 채로 오는 알림은 스토어 앱 버전에서 지원할 예정입니다. 대신 아래 캘린더 알림(.ics)을 등록하면 토요일 19:30·21:05에 알림을 받을 수 있습니다.';
  }
  return '이 브라우저에서는 알림을 지원하지 않습니다. 앱을 닫아 둔 채로 오는 알림은 스토어 앱 버전에서 지원할 예정이며, 대신 아래 캘린더 알림(.ics)을 등록하면 토요일 19:30·21:05에 알림을 받을 수 있습니다.';
}

/** 권한은 허용됐지만 브라우저가 알림 표시를 막을 때 (안드로이드 크롬 등) 보여 줄 안내 */
export const NOTIFY_BLOCKED_MESSAGE =
  '이 브라우저는 앱 화면 밖 알림 표시를 막습니다. 대신 아래 캘린더 알림(.ics)을 등록하면 토요일 19:30·21:05에 알림을 받을 수 있습니다.';

/** 지원되는 브라우저에서 알림이 실제로 어떻게 동작하는지 알려 주는 짧은 설명 */
export const NOTIFY_LOCAL_ONLY_NOTE =
  '앱을 열어 둔 동안에만 알림이 옵니다. 앱을 닫아도 받는 알림은 스토어 앱 버전에서 지원할 예정입니다.';

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;

export interface DrawNotificationInput {
  round: number;
  /** 이번 회차에 산 게임 수. 0이면 구매 기록 없이 결과만 알린다 */
  totalGames: number;
  /** 당첨 게임 수 (낙첨 제외) */
  winningGames: number;
  totalPrize: number;
}

/** 새 회차가 반영됐을 때 띄울 알림 내용 */
export function buildDrawNotification(input: DrawNotificationInput): { title: string; body: string } {
  const title = `🎱 ${input.round}회 추첨 결과가 반영되었습니다`;
  if (input.totalGames <= 0) {
    return { title, body: '구매 복기 & 학습 탭에서 이번 회차 결과를 확인하세요.' };
  }
  const checked = `${input.totalGames}게임 자동 채점 완료`;
  if (input.winningGames > 0) {
    return { title, body: `🎉 ${checked} · ${input.winningGames}게임 당첨 (총 ${won(input.totalPrize)})` };
  }
  return { title, body: `${checked} · 이번 회차는 미당첨입니다.` };
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** 결과 확인 알림 시각 (토요일 21:05 KST) */
const RESULT_MINUTES = 21 * 60 + 5;
/** 이 시간이 지나면 그날의 결과 확인 알림은 보내지 않는다 (토요일 23:59) */
const END_MINUTES = 24 * 60;

/**
 * 기준 시각이 토요일 결과 확인 시간대(21:05~23:59 KST)면 그날 날짜(YYYY-MM-DD)를 돌려준다.
 * 그 밖의 시간이면 null. 하루에 한 번만 알리도록 화면이 이 값을 저장해 쓴다.
 */
export function saturdayReminderKey(now: Date): string | null {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  if (kst.getUTCDay() !== 6) return null;
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  if (minutes < RESULT_MINUTES || minutes >= END_MINUTES) return null;
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 토요일 결과 확인 알림 내용 */
export function buildSaturdayReminderNotification(): { title: string; body: string } {
  return {
    title: '🎱 토요일 추첨 결과 확인 시간입니다',
    body: '앱에서 최신 회차를 동기화하면 구매한 번호가 자동으로 채점됩니다.',
  };
}
