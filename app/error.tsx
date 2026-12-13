'use client';

import Link from 'next/link';
import { useEffect } from 'react';

/**
 * 화면을 그리다 예상치 못한 오류가 났을 때 보여 주는 복구 화면.
 * reset() 은 이 구간을 다시 렌더하므로, 일시적인 오류는 여기서 바로 되살릴 수 있다.
 * 저장된 데이터(이 기기 브라우저)는 건드리지 않는다.
 */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // 개발자 도구·모니터링에서 원인을 찾을 수 있게 남긴다. 사용자에게는 아래 안내만 보여 준다.
    console.error('[Lotto Quant Lab] 화면 렌더 오류', error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
      <header className="rounded-xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 p-6 text-white shadow-card sm:p-8">
        <p className="text-sm font-semibold text-blue-200">일시적인 오류</p>
        <h1 className="mt-2 break-keep text-2xl font-extrabold tracking-tight sm:text-3xl">화면을 불러오는 중 문제가 생겼어요</h1>
        <p className="mt-3 break-keep text-sm leading-relaxed text-blue-100 sm:text-[15px]">
          잠시 뒤 다시 시도하면 대부분 바로 돌아옵니다. 계속 같은 화면이 나오면 브라우저를 새로 열어 주세요.
        </p>
      </header>

      <section className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-card sm:p-7">
        <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 break-keep">
          저장한 보관함·구매 내역·회차 데이터는 이 기기의 브라우저에 그대로 남아 있습니다. 다시 시도해도 같은 문제가 나오면
          데이터 관리 탭에서 백업을 받아 두는 것이 안전합니다.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-navy-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700 focus-visible:ring-offset-2"
          >
            다시 시도
          </button>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm ring-1 ring-inset ring-slate-200 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700 focus-visible:ring-offset-2"
          >
            홈으로 돌아가기
          </Link>
        </div>

        {error.digest && (
          <p className="font-mono text-xs text-slate-400">오류 코드: {error.digest}</p>
        )}
      </section>

      <p className="mt-6 text-center text-xs text-slate-500 break-keep">Lotto Quant Lab · 로또 데이터 분석 &amp; 자율 추천</p>
    </main>
  );
}
