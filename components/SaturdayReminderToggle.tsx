'use client';

import { useCallback, useEffect, useState } from 'react';
import { downloadSaturdayReminderIcs } from '@/lib/lotto/calendar';
import {
  NOTIFY_ENABLED_KEY,
  NOTIFY_LAST_ROUND_KEY,
  NOTIFY_LAST_SATURDAY_KEY,
  NOTIFY_BLOCKED_MESSAGE,
  NOTIFY_LOCAL_ONLY_NOTE,
  buildDrawNotification,
  buildSaturdayReminderNotification,
  notifySupport,
  notifyUnsupportedMessage,
  saturdayReminderKey,
  type NotifySupport,
} from '@/lib/lotto/notify';
import { buildWeeklyResultSummary } from '@/lib/lotto/weekly';
import { isIosUserAgent } from '@/lib/platform';
import { useData } from './DataProvider';
import { Button } from './ui';

/**
 * 브라우저 알림을 띄운다. 안드로이드 크롬처럼 new Notification 을 막는 브라우저에서는 false 를 돌려준다.
 * (그런 브라우저는 서비스 워커 등록이 있어야 알림을 띄울 수 있는데, 이 앱은 아직 서비스 워커를 쓰지 않는다.)
 */
function sendNotification(title: string, body: string, tag: string): boolean {
  try {
    new Notification(title, { body, tag, icon: '/icon.svg' });
    return true;
  } catch {
    return false;
  }
}

/**
 * 토요일 추첨 알림 켜기/끄기.
 * 브라우저 알림(Notification API)은 앱을 열어 둔 동안에만 쓸 수 있고, 지원되지 않는 브라우저(아이폰 사파리 탭 등)에서는
 * 이유를 정확히 알려 준 뒤 대신 캘린더 알림(.ics)을 권한다.
 */
export function SaturdayReminderToggle() {
  const { latestRound, drawsByRound, tickets } = useData();
  const [mounted, setMounted] = useState(false);
  const [support, setSupport] = useState<NotifySupport>('unsupported');
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [message, setMessage] = useState<string | null>(null);
  const [isIosTab, setIsIosTab] = useState(false);

  useEffect(() => {
    const hasNotificationApi = typeof window !== 'undefined' && 'Notification' in window;
    setSupport(notifySupport({ hasNotificationApi, isSecureContext: window.isSecureContext }));
    setEnabled(window.localStorage.getItem(NOTIFY_ENABLED_KEY) === '1');
    setPermission(hasNotificationApi ? Notification.permission : 'denied');
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsIosTab(isIosUserAgent(window.navigator.userAgent) && !standalone);
    setMounted(true);
  }, []);

  // 새 회차가 반영되면 한 번 알린다 (앱을 열어 둔 상태에서 동기화·자동 동기화가 끝났을 때).
  useEffect(() => {
    if (!mounted || support !== 'supported' || !enabled || permission !== 'granted' || latestRound <= 0) return;
    const last = Number(window.localStorage.getItem(NOTIFY_LAST_ROUND_KEY) ?? '0');
    if (Number.isFinite(last) && last >= latestRound) return;
    const draw = drawsByRound.get(latestRound);
    const summary = draw ? buildWeeklyResultSummary(tickets, draw) : null;
    const payload = buildDrawNotification({
      round: latestRound,
      totalGames: summary?.gameCount ?? 0,
      winningGames: summary ? summary.gameCount - summary.rankCounts[0] : 0,
      totalPrize: summary?.totalPrize ?? 0,
    });
    if (!sendNotification(payload.title, payload.body, `lotto-round-${latestRound}`)) {
      // 표시가 막힌 브라우저면 켜 둔 상태를 유지하지 않고 이유를 알려 준다.
      window.localStorage.setItem(NOTIFY_ENABLED_KEY, '0');
      setEnabled(false);
      setMessage(NOTIFY_BLOCKED_MESSAGE);
      return;
    }
    window.localStorage.setItem(NOTIFY_LAST_ROUND_KEY, String(latestRound));
  }, [mounted, support, enabled, permission, latestRound, drawsByRound, tickets]);

  // 토요일 21:05 결과 확인 알림 (앱을 열어 둔 동안, 하루 한 번)
  useEffect(() => {
    if (!mounted || support !== 'supported' || !enabled || permission !== 'granted') return;
    const check = () => {
      const key = saturdayReminderKey(new Date());
      if (!key) return;
      if (window.localStorage.getItem(NOTIFY_LAST_SATURDAY_KEY) === key) return;
      const payload = buildSaturdayReminderNotification();
      if (!sendNotification(payload.title, payload.body, `lotto-saturday-${key}`)) return;
      window.localStorage.setItem(NOTIFY_LAST_SATURDAY_KEY, key);
    };
    check();
    const id = window.setInterval(check, 60_000);
    return () => window.clearInterval(id);
  }, [mounted, support, enabled, permission]);

  const toggle = useCallback(async () => {
    if (enabled) {
      window.localStorage.setItem(NOTIFY_ENABLED_KEY, '0');
      setEnabled(false);
      setMessage('토요일 추첨 알림을 껐습니다.');
      return;
    }
    if (!('Notification' in window)) return;
    try {
      const result = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setMessage('브라우저에서 알림을 차단했습니다. 주소창 옆 사이트 설정에서 알림을 허용한 뒤 다시 눌러 주세요.');
        return;
      }
      // 이 브라우저가 실제로 알림을 띄울 수 있는지 한 번 확인한다 (안드로이드 크롬은 new Notification 을 막는다).
      if (!sendNotification('토요일 추첨 알림을 켰습니다', '새 회차가 반영되면 이렇게 알려 드립니다.', 'lotto-test')) {
        window.localStorage.setItem(NOTIFY_ENABLED_KEY, '0');
        setEnabled(false);
        setMessage(NOTIFY_BLOCKED_MESSAGE);
        return;
      }
      window.localStorage.setItem(NOTIFY_ENABLED_KEY, '1');
      // 이미 반영된 회차로는 알림을 보내지 않는다. 다음 회차부터 알린다.
      if (latestRound > 0) window.localStorage.setItem(NOTIFY_LAST_ROUND_KEY, String(latestRound));
      setEnabled(true);
      setMessage('토요일 추첨 알림을 켰습니다. 앱을 열어 둔 상태에서 새 회차가 반영되면 알려 드립니다.');
    } catch {
      setMessage('알림 권한을 요청하지 못했습니다. 브라우저 설정을 확인해 주세요.');
    }
  }, [enabled, latestRound]);

  if (!mounted) return null;

  const description =
    support === 'supported'
      ? `${enabled ? '켜짐 · ' : '꺼짐 · '}새 회차가 반영되면 알림을 보내고, 토요일 21:05 에도 결과 확인 알림을 보냅니다. ${NOTIFY_LOCAL_ONLY_NOTE}`
      : notifyUnsupportedMessage(support, { isIos: isIosTab, isStandalone: false });

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
            <span aria-hidden="true">🔔</span>
            토요일 추첨 알림
            {support === 'supported' && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                }`}
              >
                {enabled ? '켜짐' : '꺼짐'}
              </span>
            )}
          </p>
          <p className="mt-1 break-keep text-xs leading-relaxed text-slate-600">{description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {support === 'supported' ? (
            <Button variant={enabled ? 'ghost' : 'primary'} onClick={toggle}>
              {enabled ? '알림 끄기' : '알림 켜기'}
            </Button>
          ) : (
            <Button onClick={() => downloadSaturdayReminderIcs()}>캘린더 알림(.ics) 받기</Button>
          )}
        </div>
      </div>
      {message && (
        <p role="status" className="mt-2 break-keep text-xs font-semibold text-blue-800">
          {message}
        </p>
      )}
    </div>
  );
}
