'use client';

import { useEffect, useState } from 'react';
import { applyFontScale, nextFontScale, readFontScale, writeFontScale, type FontScale } from '@/lib/lotto/fontScale';

/**
 * 헤더의 [큰글씨] 토글. 켜면 html 에 font-large 클래스가 붙어 앱 전체 글자·버튼·공이 함께 커진다(globals.css).
 *
 * 첫 화면은 layout.tsx 의 인라인 스크립트가 이미 저장값을 적용해 두므로, 여기서는 버튼의 눌린 상태만
 * 마운트 뒤에 저장값과 맞춘다. 서버 렌더링 결과(항상 normal)와 달라지지 않도록 초기값은 normal 로 둔다.
 */
export function FontScaleToggle() {
  const [scale, setScale] = useState<FontScale>('normal');
  const large = scale === 'large';

  useEffect(() => {
    const saved = readFontScale();
    setScale(saved);
    // 인라인 스크립트가 어떤 이유로 실행되지 않았더라도 저장된 모드를 여기서 한 번 더 반영한다.
    applyFontScale(saved);
  }, []);

  function toggle() {
    const next = nextFontScale(scale);
    setScale(next);
    applyFontScale(next);
    writeFontScale(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={large}
      aria-label={large ? '큰 글씨 끄기 (기본 글씨로 보기)' : '큰 글씨 켜기'}
      title={large ? '기본 글씨로 보기' : '큰 글씨로 보기'}
      className={`inline-flex min-h-[36px] touch-manipulation items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold shadow-sm transition sm:min-h-[44px] sm:rounded-xl sm:px-3 sm:py-2 sm:text-sm ${
        large
          ? 'bg-ball-y text-navy-900 ring-2 ring-inset ring-white/70 hover:brightness-105'
          : 'bg-white text-navy-900 hover:bg-blue-50'
      }`}
    >
      <span aria-hidden="true" className="text-sm font-extrabold leading-none sm:text-base">
        {large ? '가−' : '가+'}
      </span>
      <span className="whitespace-nowrap">{large ? '기본글씨' : '큰글씨'}</span>
    </button>
  );
}
