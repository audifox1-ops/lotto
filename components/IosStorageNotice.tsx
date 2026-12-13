'use client';

import { useEffect, useState } from 'react';
import { IOS_STORAGE_NOTICE_COPY, IOS_STORAGE_NOTICE_DISMISSED_KEY, shouldShowIosStorageNotice } from '@/lib/platform';

interface IosStorageNoticeProps {
  /** [설치 안내]: 매뉴얼의 홈 화면 설치 안내(4장)를 바로 연다 */
  onOpenInstallGuide: () => void;
}

/**
 * iPhone 브라우저 탭에서만 보이는 저장 기한 안내.
 * 서버에서 그리지 않고 마운트 후 판별하므로, 설치된 앱이나 다른 기기에서는 깜빡임 없이 숨겨진다.
 * 첫 화면을 밀어내지 않도록 기본은 한 줄 안내이고, 문구를 누르면 전체 설명이 펼쳐진다.
 */
export function IosStorageNotice({ onOpenInstallGuide }: IosStorageNoticeProps) {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(IOS_STORAGE_NOTICE_DISMISSED_KEY) === '1';
    } catch {
      // 저장소를 읽을 수 없으면 안내를 보여 준다.
    }
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setVisible(shouldShowIosStorageNotice({ userAgent: navigator.userAgent, isStandalone, dismissed }));
  }, []);

  function dismiss() {
    try {
      window.localStorage.setItem(IOS_STORAGE_NOTICE_DISMISSED_KEY, '1');
    } catch {
      // 저장할 수 없으면 이번 화면에서만 닫힌다.
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="status"
      className="mb-3 flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900 shadow-card sm:mb-4 sm:px-4 sm:py-2 sm:text-sm"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className={`min-w-0 flex-1 rounded-md text-left leading-snug transition hover:text-sky-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          expanded ? 'whitespace-normal' : 'truncate'
        }`}
        title={expanded ? undefined : '안내 자세히 보기'}
      >
        {IOS_STORAGE_NOTICE_COPY}
      </button>
      <button
        type="button"
        onClick={onOpenInstallGuide}
        className="inline-flex min-h-[32px] shrink-0 items-center rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        설치 안내
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="7일 저장 안내 닫기"
        className="-mr-1 inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-lg text-base font-bold leading-none text-sky-700 transition hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
