import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * 개인정보처리방침·이용약관처럼 읽기 위한 정적 문서의 공통 틀.
 * 앱 헤더와 같은 네이비 그라데이션을 쓰고, 본문은 카드 한 장 안에 담아 모바일에서도 읽기 쉽게 한다.
 */
export function LegalPage({
  title,
  subtitle,
  effectiveDate,
  related,
  children,
}: {
  title: string;
  subtitle: string;
  effectiveDate: string;
  /** 같은 성격의 다른 문서 (개인정보처리방침 ↔ 이용약관) */
  related: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <nav aria-label="위치" className="mb-3 text-sm">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 font-semibold text-slate-600 transition hover:bg-white hover:text-navy-700"
        >
          <span aria-hidden="true">←</span>
          Lotto Quant Lab
        </Link>
      </nav>

      <header className="rounded-xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 p-5 text-white shadow-card sm:p-6">
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-blue-100">{subtitle}</p>
        <p className="mt-3 inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-blue-50 ring-1 ring-inset ring-white/20">
          시행일 {effectiveDate}
        </p>
      </header>

      <article className="mt-4 space-y-6 rounded-xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-card sm:p-7 sm:text-[15px]">
        {children}
      </article>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-navy-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-navy-800"
        >
          메인으로 돌아가기
        </Link>
        <Link
          href={related.href}
          className="inline-flex min-h-[44px] items-center rounded-xl bg-white px-4 py-2 font-semibold text-navy-900 shadow-sm ring-1 ring-inset ring-slate-200 transition hover:bg-blue-50"
        >
          {related.label}
        </Link>
      </div>
    </main>
  );
}

/** 문서 안의 한 조항. 제목과 본문을 묶어 스크린리더·검색에서도 조항 단위로 읽힌다. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-bold text-slate-900 sm:text-lg">{title}</h2>
      <div className="space-y-2 break-keep">{children}</div>
    </section>
  );
}

/** 조항 안의 글머리 목록 */
export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-slate-400">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
