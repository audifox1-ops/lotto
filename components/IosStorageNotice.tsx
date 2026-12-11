'use client';

import { useEffect, useState } from 'react';
import { IOS_STORAGE_NOTICE_COPY, IOS_STORAGE_NOTICE_DISMISSED_KEY, shouldShowIosStorageNotice } from '@/lib/platform';
import { Button } from './ui';

interface IosStorageNoticeProps {
  /** [설치 방법 보기]: 매뉴얼의 홈 화면 설치 안내(4장)를 바로 연다 */
  onOpenInstallGuide: () => void;
}

/**
 * iPhone 브라우저 탭에서만 보이는 저장 기한 안내.
 * 서버에서 그리지 않고 마운트 후 판별하므로, 설치된 앱이나 다른 기기에서는 깜빡임 없이 숨겨진다.
 */
export function IosStorageNotice({ onOpenInstallGuide }: IosStorageNoticeProps) {
  const [visible, setVisible] = useState(false);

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
      className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 shadow-card"
    >
      <p className="min-w-0 flex-1 leading-relaxed">{IOS_STORAGE_NOTICE_COPY}</p>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="primary" onClick={onOpenInstallGuide}>
          설치 방법 보기
        </Button>
        <Button variant="ghost" onClick={dismiss} aria-label="7일 저장 안내 닫기">
          닫기
        </Button>
      </div>
    </div>
  );
}
