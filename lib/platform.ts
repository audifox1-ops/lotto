/**
 * 브라우저 환경 판별 (순수 함수). 화면 컴포넌트는 navigator·matchMedia 값을 넘겨 쓴다.
 */

export const IOS_STORAGE_NOTICE_DISMISSED_KEY = 'lotto.v2.iosStorageNoticeDismissed';

export const IOS_STORAGE_NOTICE_COPY =
  "아이폰 브라우저 탭은 7일간 방문하지 않으면 기록이 초기화될 수 있습니다. 하단 공유 버튼 → '홈 화면에 추가'로 설치해 안전하게 보관하세요.";

/** iPhone·iPad·iPod 사용자 에이전트인지 판별한다. */
export function isIosUserAgent(userAgent: string): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent);
}

/**
 * 7일 저장 기한 안내를 보여 줄지 정한다.
 * - iOS 브라우저 탭에서만 보인다 (홈 화면에 설치한 앱(standalone)에서는 보이지 않는다).
 * - 사용자가 닫기를 누른 뒤에는 다시 보이지 않는다.
 */
export function shouldShowIosStorageNotice(input: {
  userAgent: string;
  isStandalone: boolean;
  dismissed: boolean;
}): boolean {
  return isIosUserAgent(input.userAgent) && !input.isStandalone && !input.dismissed;
}
