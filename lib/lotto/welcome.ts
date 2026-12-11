/**
 * 첫 방문 소개 화면(WelcomeLanding) 노출 규칙.
 *
 * - 저장소에 "다음 방문부터 바로 열기" 표시(ONBOARDING 과 별도 키)가 없고, 공유 링크(?r=…&g=…)가 아니면 보여 준다.
 * - 공유 링크로 들어오면 소개 화면을 건너뛰고 공유 진단 배너로 바로 들어간다.
 */

export const WELCOME_DISMISSED_KEY = 'lotto_welcome_dismissed';

/** 공유 링크 파라미터(r = 회차, g = 게임)가 함께 있는지 */
export function hasShareParams(search: string): boolean {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  return params.has('r') && params.has('g');
}

export function shouldShowWelcome(input: { dismissed: boolean; search: string }): boolean {
  if (input.dismissed) return false;
  if (hasShareParams(input.search)) return false;
  return true;
}
