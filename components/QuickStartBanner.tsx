'use client';

import { useEffect, useState } from 'react';
import { ONBOARDING_KEY, QUICK_START_STEPS } from '@/lib/manual/content';
import { Button } from './ui';

interface QuickStartBannerProps {
  /** 상세 매뉴얼 드로어 열기 */
  onOpenManual: () => void;
  /** 0 이 아니고 값이 바뀌면 닫힌 카드를 이번 세션에 다시 보여 준다 (매뉴얼의 "퀵스타트 다시 보기"). */
  reopenToken: number;
}

/**
 * 처음 방문한 사용자에게 보여 주는 3단계 퀵스타트 카드.
 * localStorage 에 ONBOARDING_KEY 가 있으면(닫은 적이 있으면) 표시하지 않는다.
 * 서버에서는 저장소를 읽을 수 없으므로 마운트 후에 결정해 깜빡임과 SSR 불일치를 피한다.
 */
export function QuickStartBanner({ onOpenManual, reopenToken }: QuickStartBannerProps) {
  const [visible, setVisible] = useState<boolean | null>(null);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(ONBOARDING_KEY) !== null;
    } catch {
      // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 매번 보여 준다.
      dismissed = false;
    }
    setVisible(!dismissed);
  }, []);

  useEffect(() => {
    if (reopenToken > 0) setVisible(true);
  }, [reopenToken]);

  if (visible !== true) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(ONBOARDING_KEY, '1');
    } catch {
      // 저장에 실패해도 이번 화면에서는 닫는다.
    }
    setVisible(false);
  }

  return (
    <section
      aria-labelledby="quickstart-title"
      className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5 shadow-card sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="quickstart-title" className="text-base font-bold text-slate-900 sm:text-lg">
            처음 오셨나요? 3분 실전 사용 순서
          </h2>
          <p className="mt-1 text-sm text-slate-600">번호를 받고, 구매를 기록하고, 추첨 후 결과를 확인하는 세 단계입니다.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onOpenManual}>
            상세 매뉴얼 열기
          </Button>
          <Button onClick={dismiss}>가이드 닫기</Button>
        </div>
      </div>

      <ol className="grid gap-3 md:grid-cols-3">
        {QUICK_START_STEPS.map((s) => (
          <li key={s.step} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold tracking-wide text-blue-700">STEP {s.step}</p>
            <p className="mt-1 font-bold text-slate-900">{s.title}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
