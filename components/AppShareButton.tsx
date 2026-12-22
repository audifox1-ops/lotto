'use client';

import { useEffect, useRef, useState } from 'react';
import { APP_SHARE_TITLE, appShareNotice, buildAppShareText, shareTextOrCopy } from '@/lib/lotto/share';

/**
 * 헤더의 [공유] 버튼. 현재 앱 주소를 OS 공유 시트로 보내고,
 * 지원하지 않는 환경에서는 클립보드에 복사한 뒤 버튼 아래 짧은 안내를 2.5초간 보여 준다.
 */
export function AppShareButton() {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function shareApp() {
    // 주소는 클릭 시점의 브라우저에서 읽는다 (서버 렌더링 때는 window 가 없다).
    const origin = window.location.origin;
    const outcome = await shareTextOrCopy(buildAppShareText(origin), APP_SHARE_TITLE, origin);
    const message = appShareNotice(outcome);
    if (!message) return;
    setNotice(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), 2500);
  }

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={shareApp}
        aria-label="앱 공유하기"
        title="이 앱 주소를 공유합니다"
        className="inline-flex min-h-[36px] touch-manipulation items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-navy-900 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 sm:min-h-[44px] sm:rounded-xl sm:px-3 sm:py-2 sm:text-sm"
      >
        <span aria-hidden="true" className="hidden sm:inline">
          📤
        </span>
        공유
      </button>
      <span
        role="status"
        aria-live="polite"
        className={`absolute right-0 top-full z-30 mt-1 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg ${
          notice ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {notice ?? ''}
      </span>
    </span>
  );
}
