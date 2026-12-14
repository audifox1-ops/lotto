import { COST_PER_GAME } from './constants';

/**
 * 동행복권 온라인(모바일·PC) 구매 안내 — 순수 함수만 둔다.
 *
 * 공식 안내 기준 (2026-12-14 dhlottery.co.kr 확인):
 *  - 인터넷 판매시간: 일~금 06:00~24:00, 토(추첨일) 06:00~20:00
 *    (로또6/45 소개 https://www.dhlottery.co.kr/lt645/intro "판매시간" — 인터넷 기준)
 *  - 모바일 구매는 토·일요일 제한: 사이트 구매 스크립트(gmUtil.goGameClsf →
 *    /selectMobPrchsCheck.do)가 주말이면 "토, 일요일에는 모바일 구매가 제한됩니다."를 띄우고
 *    PC 화면을 안내한다. 그래서 주말에는 모바일 불가 · PC 또는 판매점 이용으로 안내한다.
 *  - 온라인 구매 한도: 1인 회차당 5,000원(5게임). 같은 페이지의 "구매한도 5천 원/1회차"와
 *    모바일 구매 화면의 "이번 주 로또 구매한도 5천원을 모두 채우셨습니다" 문구로 확인.
 *
 * 한국은 서머타임이 없으므로 고정 오프셋(+9시간)으로 KST 를 계산한다 (drawTiming.ts 와 같은 방식).
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** 인터넷 판매 시작 시각 (매일 06:00) */
const OPEN_HOUR = 6;
/** 토요일 판매 마감 시각 (추첨일 20:00) */
const SATURDAY_CLOSE_HOUR = 20;

/** 모바일 구매 화면 (동행복권 게임 서버). 직접 열면 로또6/45 번호 선택 화면이 뜬다. */
export const MOBILE_ONLINE_BUY_URL = 'https://ol.dhlottery.co.kr/olotto/game_mobile/game645.do';
/** PC 구매 입구. PC 구매는 사이트 안에서 팝업·세션으로 열려 딥링크가 없어 홈으로 보낸다. */
export const DESKTOP_ONLINE_BUY_URL = 'https://www.dhlottery.co.kr/';

/** 온라인은 1인 회차당 5게임(5,000원)까지 */
export const ONLINE_BUY_GAME_LIMIT = 5;
export const ONLINE_BUY_PRICE_KRW = ONLINE_BUY_GAME_LIMIT * COST_PER_GAME;

/** 5게임을 넘을 때 결과 화면에 한 줄로 붙이는 안내 */
export const ONLINE_LIMIT_NOTE = `온라인은 회차당 ${ONLINE_BUY_GAME_LIMIT}게임(${ONLINE_BUY_PRICE_KRW.toLocaleString(
  'ko-KR',
)}원)까지 가능`;

export type OnlineBuyStatus = 'open' | 'overnight' | 'weekend';

export interface OnlineBuyState {
  status: OnlineBuyStatus;
  /** 결과 화면에 그대로 쓰는 짧은 한 줄 (글자 늘리지 않기) */
  label: string;
  /** 지금 모바일에서 바로 구매할 수 있는지 */
  mobileOpen: boolean;
  /** 지금 PC(인터넷)에서 바로 구매할 수 있는지 */
  pcOpen: boolean;
}

/** 휴대폰·태블릿인지 (UA 기준). 모바일 구매 화면과 PC 홈을 가르는 데만 쓴다. */
export function isMobileDevice(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

/** 기기에 맞는 구매 입구 */
export function onlineBuyUrl(mobile: boolean): string {
  return mobile ? MOBILE_ONLINE_BUY_URL : DESKTOP_ONLINE_BUY_URL;
}

/**
 * 지금(또는 주어진 시각) 동행복권 온라인 구매가 가능한지 KST 기준으로 판정한다.
 * - 평일 06:00~24:00: 모바일·PC 모두 가능
 * - 평일 00:00~06:00: 판매 시작 전
 * - 토요일: 모바일 불가, PC는 20:00까지
 * - 일요일: 모바일 불가, PC는 06:00부터
 */
export function getOnlineBuyStatus(now: Date = new Date()): OnlineBuyState {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const day = kst.getUTCDay(); // 0=일, 6=토
  const hour = kst.getUTCHours();
  const open = hour >= OPEN_HOUR;
  const weekday = day >= 1 && day <= 5;

  if (weekday) {
    return open
      ? { status: 'open', label: '지금 모바일 구매 가능 (평일 06~24시)', mobileOpen: true, pcOpen: true }
      : { status: 'overnight', label: '모바일·인터넷은 오전 6시부터 구매 가능', mobileOpen: false, pcOpen: false };
  }

  if (day === 6) {
    // 토요일: 모바일은 종일 불가. PC는 20:00 마감(추첨일).
    return hour < SATURDAY_CLOSE_HOUR && open
      ? { status: 'weekend', label: '토요일엔 모바일 불가 · PC는 20시까지', mobileOpen: false, pcOpen: true }
      : { status: 'weekend', label: '주말엔 모바일 불가 · PC는 오전 6시부터', mobileOpen: false, pcOpen: false };
  }

  // 일요일: 모바일 불가, PC는 06:00부터 24:00까지.
  return open
    ? { status: 'weekend', label: '일요일엔 모바일 불가 · PC 또는 판매점', mobileOpen: false, pcOpen: true }
    : { status: 'weekend', label: '주말엔 모바일 불가 · PC는 오전 6시부터', mobileOpen: false, pcOpen: false };
}

/** 추천 게임이 온라인 한도(5게임)를 넘을 때만 붙이는 한 줄. 넘지 않으면 null. */
export function onlineLimitNote(gameCount: number): string | null {
  return gameCount > ONLINE_BUY_GAME_LIMIT ? ONLINE_LIMIT_NOTE : null;
}

/** 온라인으로 살 수 있는 만큼(앞에서 5게임)만 덜어 낸다. */
export function fitOnlineGames<T>(games: T[], limit: number = ONLINE_BUY_GAME_LIMIT): T[] {
  return games.slice(0, Math.max(0, limit));
}

/** 복사용 번호 목록. 한 게임이 한 줄 (예: "03 11 22 28 36 41"). */
export function formatOnlineGames(games: number[][]): string {
  return games.map((numbers) => numbers.map((n) => String(n).padStart(2, '0')).join(' ')).join('\n');
}
