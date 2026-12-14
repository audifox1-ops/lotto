import { describe, expect, it } from 'vitest';
import {
  DESKTOP_ONLINE_BUY_URL,
  MOBILE_ONLINE_BUY_URL,
  ONLINE_BUY_GAME_LIMIT,
  ONLINE_BUY_PRICE_KRW,
  fitOnlineGames,
  formatOnlineGames,
  getOnlineBuyStatus,
  isMobileDevice,
  onlineBuyUrl,
  onlineLimitNote,
} from '../lib/lotto/onlineBuy';

/** KST 벽시계 시각을 Date 로 만든다 (실행 환경 시간대와 무관하게 같은 결과가 나오도록). */
const kst = (y: number, m: number, d: number, h: number, min = 0) =>
  new Date(Date.UTC(y, m - 1, d, h, min) - 9 * 60 * 60 * 1000);

describe('동행복권 온라인 구매 가능 시간 (KST)', () => {
  it('평일 06시부터 24시까지는 모바일·PC 모두 열린다', () => {
    // 2026-12-14 은 월요일
    const open = getOnlineBuyStatus(kst(2026, 12, 14, 10, 30));
    expect(open.status).toBe('open');
    expect(open.mobileOpen).toBe(true);
    expect(open.pcOpen).toBe(true);
    expect(open.label).toBe('지금 모바일 구매 가능 (평일 06~24시)');
  });

  it('평일 06:00 정각과 23:59 는 열려 있고 05:59 는 아직 닫혀 있다', () => {
    expect(getOnlineBuyStatus(kst(2026, 12, 14, 6, 0)).status).toBe('open');
    expect(getOnlineBuyStatus(kst(2026, 12, 18, 23, 59)).status).toBe('open');

    const overnight = getOnlineBuyStatus(kst(2026, 12, 14, 5, 59));
    expect(overnight.status).toBe('overnight');
    expect(overnight.mobileOpen).toBe(false);
    expect(overnight.pcOpen).toBe(false);
    expect(overnight.label).toBe('모바일·인터넷은 오전 6시부터 구매 가능');
  });

  it('금요일 자정이 지나면 판매 시작 전으로 바뀐다', () => {
    expect(getOnlineBuyStatus(kst(2026, 12, 19, 0, 0)).status).toBe('weekend');
    expect(getOnlineBuyStatus(kst(2026, 12, 19, 5, 59)).status).toBe('weekend');
  });

  it('토요일은 모바일 불가, PC는 20시까지 구매할 수 있다', () => {
    const satMorning = getOnlineBuyStatus(kst(2026, 12, 12, 10, 0));
    expect(satMorning.status).toBe('weekend');
    expect(satMorning.mobileOpen).toBe(false);
    expect(satMorning.pcOpen).toBe(true);
    expect(satMorning.label).toBe('토요일엔 모바일 불가 · PC는 20시까지');

    // 20:00 정각부터는 PC 도 마감
    const satNight = getOnlineBuyStatus(kst(2026, 12, 12, 20, 0));
    expect(satNight.status).toBe('weekend');
    expect(satNight.mobileOpen).toBe(false);
    expect(satNight.pcOpen).toBe(false);
    expect(satNight.label).toBe('주말엔 모바일 불가 · PC는 오전 6시부터');
  });

  it('일요일은 모바일 불가, PC는 06시부터 24시까지 열린다', () => {
    const sun = getOnlineBuyStatus(kst(2026, 12, 13, 14, 0));
    expect(sun.status).toBe('weekend');
    expect(sun.mobileOpen).toBe(false);
    expect(sun.pcOpen).toBe(true);
    expect(sun.label).toBe('일요일엔 모바일 불가 · PC 또는 판매점');

    const sunDawn = getOnlineBuyStatus(kst(2026, 12, 13, 3, 0));
    expect(sunDawn.status).toBe('weekend');
    expect(sunDawn.pcOpen).toBe(false);
  });

  it('UTC 시각으로 줘도 한국 시간으로 판정한다', () => {
    // 2026-12-14T02:00Z = 월요일 11:00 KST
    expect(getOnlineBuyStatus(new Date('2026-12-14T02:00:00Z')).status).toBe('open');
    // 2026-12-13T16:00Z = 월요일 01:00 KST
    expect(getOnlineBuyStatus(new Date('2026-12-13T16:00:00Z')).status).toBe('overnight');
  });
});

describe('온라인 5게임(5,000원) 한도', () => {
  it('한도 금액은 5게임 × 1,000원이다', () => {
    expect(ONLINE_BUY_GAME_LIMIT).toBe(5);
    expect(ONLINE_BUY_PRICE_KRW).toBe(5000);
  });

  it('5게임 이하는 안내를 붙이지 않고, 넘으면 한 줄만 붙인다', () => {
    expect(onlineLimitNote(3)).toBeNull();
    expect(onlineLimitNote(5)).toBeNull();
    expect(onlineLimitNote(6)).toBe('온라인은 회차당 5게임(5,000원)까지 가능');
  });

  it('앞에서 5게임만 덜어 낸다', () => {
    const games = [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18], [19, 20, 21, 22, 23, 24], [25, 26, 27, 28, 29, 30], [31, 32, 33, 34, 35, 36], [37, 38, 39, 40, 41, 42]];
    const fitted = fitOnlineGames(games);
    expect(fitted).toHaveLength(5);
    expect(fitted[0]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(fitted[4]).toEqual([25, 26, 27, 28, 29, 30]);
    expect(games).toHaveLength(7); // 원본은 그대로 둔다
  });

  it('복사용 번호는 한 게임에 한 줄, 두 자리로 채운다', () => {
    const text = formatOnlineGames(fitOnlineGames([[3, 9, 11, 22, 36, 41], [1, 2, 3, 4, 5, 45]]));
    expect(text).toBe('03 09 11 22 36 41\n01 02 03 04 05 45');
    expect(text.split('\n')).toHaveLength(2);
  });
});

describe('구매 입구 URL', () => {
  it('휴대폰은 모바일 구매 화면, PC 는 공식 홈으로 보낸다', () => {
    expect(onlineBuyUrl(true)).toBe(MOBILE_ONLINE_BUY_URL);
    expect(onlineBuyUrl(false)).toBe(DESKTOP_ONLINE_BUY_URL);
    expect(MOBILE_ONLINE_BUY_URL.startsWith('https://')).toBe(true);
    expect(mobileHttps(MOBILE_ONLINE_BUY_URL)).toBe(true);
  });

  it('UA 로 휴대폰을 가른다', () => {
    expect(isMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(false);
  });
});

function mobileHttps(url: string): boolean {
  return url.startsWith('https://ol.dhlottery.co.kr/');
}
