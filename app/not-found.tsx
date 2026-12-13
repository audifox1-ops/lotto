import Link from 'next/link';

/**
 * 없는 주소로 들어왔을 때 보여 주는 404 화면.
 * 법적 문서(LegalPage)와 같은 네이비 헤더 · 흰 카드 톤을 써서 앱을 벗어난 느낌이 나지 않게 한다.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
      <header className="rounded-xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 p-6 text-white shadow-card sm:p-8">
        <p className="text-sm font-semibold text-blue-200">404 · 없는 주소</p>
        <h1 className="mt-2 break-keep text-2xl font-extrabold tracking-tight sm:text-3xl">페이지를 찾을 수 없어요</h1>
        <p className="mt-3 break-keep text-sm leading-relaxed text-blue-100 sm:text-[15px]">
          주소가 바뀌었거나 오타가 있을 수 있어요. 홈으로 돌아가면 최신 회차와 추천 화면부터 다시 시작할 수 있습니다.
        </p>
      </header>

      <section className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-card sm:p-7">
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900">이런 경우에 이 화면이 나와요</h2>
          <ul className="list-disc space-y-1.5 pl-5 break-keep marker:text-slate-400">
            <li>예전에 저장해 둔 링크의 주소가 바뀐 경우</li>
            <li>주소를 직접 입력하다 철자가 달라진 경우</li>
            <li>앱을 새로 배포하면서 화면 구성이 바뀐 경우</li>
          </ul>
        </div>

        <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 break-keep">
          저장한 보관함·구매 내역·회차 데이터는 이 기기의 브라우저에 그대로 남아 있습니다. 홈으로 돌아가면 그대로 이어서 쓸 수 있어요.
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-navy-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700 focus-visible:ring-offset-2"
          >
            홈으로 돌아가기
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm ring-1 ring-inset ring-slate-200 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700 focus-visible:ring-offset-2"
          >
            개인정보처리방침
          </Link>
        </div>
      </section>

      <p className="mt-6 text-center text-xs text-slate-500 break-keep">Lotto Quant Lab · 로또 데이터 분석 &amp; 자율 추천</p>
    </main>
  );
}
