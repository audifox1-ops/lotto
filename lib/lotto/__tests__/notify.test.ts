import { describe, expect, it } from 'vitest';
import {
  buildDrawNotification,
  buildSaturdayReminderNotification,
  notifySupport,
  notifyUnsupportedMessage,
  saturdayReminderKey,
} from '../notify';

describe('notifySupport: 알림을 켤 수 있는 환경인지', () => {
  it('보안 연결 + Notification API 가 있으면 supported', () => {
    expect(notifySupport({ hasNotificationApi: true, isSecureContext: true })).toBe('supported');
  });

  it('보안 연결이 아니면 insecure, API 가 없으면 unsupported', () => {
    expect(notifySupport({ hasNotificationApi: true, isSecureContext: false })).toBe('insecure');
    expect(notifySupport({ hasNotificationApi: false, isSecureContext: true })).toBe('unsupported');
  });
});

describe('notifyUnsupportedMessage: 켤 수 없을 때의 안내', () => {
  it('아이폰 사파리 탭이면 스토어 앱 버전과 캘린더 알림을 안내한다', () => {
    const message = notifyUnsupportedMessage('unsupported', { isIos: true, isStandalone: false });
    expect(message).toContain('아이폰 사파리');
    expect(message).toContain('스토어 앱 버전');
    expect(message).toContain('.ics');
  });

  it('그 밖의 브라우저와 보안 연결 문제도 이유를 밝힌다', () => {
    expect(notifyUnsupportedMessage('unsupported', { isIos: false, isStandalone: false })).toContain('지원하지 않습니다');
    expect(notifyUnsupportedMessage('insecure', { isIos: false, isStandalone: false })).toContain('보안 연결');
  });
});

describe('saturdayReminderKey: 토요일 결과 확인 시간대', () => {
  it('토요일 21:05 이후에는 그날 날짜를 돌려준다', () => {
    // 2026-12-12(토) 21:05 KST = 12:05 UTC
    expect(saturdayReminderKey(new Date('2026-12-12T12:05:00Z'))).toBe('2026-12-12');
    expect(saturdayReminderKey(new Date('2026-12-12T14:59:00Z'))).toBe('2026-12-12');
  });

  it('토요일이라도 결과 확인 시간 전이거나 다른 요일이면 null', () => {
    expect(saturdayReminderKey(new Date('2026-12-12T12:04:00Z'))).toBeNull();
    expect(saturdayReminderKey(new Date('2026-12-13T12:30:00Z'))).toBeNull();
    // 한국 시간 일요일 00:30 (UTC 토요일 15:30) → 요일 판정은 한국 시간 기준
    expect(saturdayReminderKey(new Date('2026-12-12T15:30:00Z'))).toBeNull();
  });
});

describe('buildDrawNotification: 새 회차 반영 알림', () => {
  it('당첨 게임이 있으면 당첨 수와 총 당첨금을 보여 준다', () => {
    const payload = buildDrawNotification({ round: 1254, totalGames: 5, winningGames: 1, totalPrize: 5000 });
    expect(payload.title).toContain('1254회');
    expect(payload.body).toContain('1게임 당첨');
    expect(payload.body).toContain('5,000원');
  });

  it('미당첨이면 게임 수만 알린다', () => {
    const payload = buildDrawNotification({ round: 1254, totalGames: 5, winningGames: 0, totalPrize: 0 });
    expect(payload.body).toContain('5게임 자동 채점 완료');
    expect(payload.body).toContain('미당첨');
  });

  it('구매 기록이 없으면 결과 확인을 안내한다', () => {
    const payload = buildDrawNotification({ round: 1254, totalGames: 0, winningGames: 0, totalPrize: 0 });
    expect(payload.body).toContain('구매 복기');
  });
});

describe('buildSaturdayReminderNotification: 토요일 알림', () => {
  it('동기화하면 자동 채점된다는 점을 알려 준다', () => {
    const payload = buildSaturdayReminderNotification();
    expect(payload.title).toContain('토요일');
    expect(payload.body).toContain('자동으로 채점');
  });
});
