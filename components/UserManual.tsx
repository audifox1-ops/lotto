'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CALENDAR_REMINDER_NOTE,
  FAQ,
  FREE_ACCESS_NOTICE,
  GLOSSARY,
  PWA_INSTALL_GUIDE,
  REAL_WORLD_STEPS,
  QUICK_START_STEPS,
  SCREEN_GUIDE,
  searchGlossary,
  type ScreenKey,
} from '@/lib/manual/content';
import { downloadSaturdayReminderIcs } from '@/lib/lotto/calendar';
import { Badge, Button } from './ui';

export type ManualChapterKey = 'start' | 'screens' | 'glossary' | 'faq';
type ChapterKey = ManualChapterKey;

const CHAPTERS: { key: ChapterKey; label: string }[] = [
  { key: 'start', label: '1. 3분 따라하기' },
  { key: 'screens', label: '2. 5대 핵심 화면' },
  { key: 'glossary', label: '3. 쉬운 용어 사전' },
  { key: 'faq', label: '4. 데이터 보관 & FAQ' },
];

interface UserManualProps {
  open: boolean;
  onClose: () => void;
  /** 화면 카드의 "이 화면으로 이동" 버튼 */
  onNavigate: (screen: ScreenKey) => void;
  /** "퀵스타트 카드 다시 보기" 버튼 */
  onReopenQuickStart: () => void;
  /** 처음 열 때 보여 줄 장. 생략하면 1장(3분 따라하기)부터 연다. */
  initialChapter?: ManualChapterKey;
}

/**
 * 헤더의 [사용 가이드] 버튼으로 여는 슬라이드 오버 매뉴얼.
 * 뒤의 화면은 그대로 유지되므로 입력 중인 내용이 사라지지 않는다.
 */
export function UserManual({ open, onClose, onNavigate, onReopenQuickStart, initialChapter }: UserManualProps) {
  const [chapter, setChapter] = useState<ChapterKey>(initialChapter ?? 'start');
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchGlossary(query), [query]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('overflow-locked');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('overflow-locked');
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:justify-end">
      <button type="button" aria-label="매뉴얼 닫기" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-title"
        className="relative flex h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-2xl md:h-full md:max-w-2xl md:rounded-none"
      >
        <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-slate-300 md:hidden" />
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
          <div>
            <h2 id="manual-title" className="text-lg font-bold text-slate-900">
              사용 가이드
            </h2>
            <p className="mt-1 text-sm text-slate-600">처음이라면 1장부터, 필요한 기능이 있으면 2장이나 3장을 보세요.</p>
          </div>
          <Button onClick={onClose}>닫기 ✕</Button>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 p-2" aria-label="매뉴얼 장 선택">
          {CHAPTERS.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-current={chapter === c.key ? 'page' : undefined}
              onClick={() => setChapter(c.key)}
              className={`min-h-[44px] shrink-0 touch-manipulation rounded-lg px-3 py-2 text-sm font-semibold transition ${
                chapter === c.key ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {c.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {chapter === 'start' && (
            <>
              <section className="space-y-3">
                <h3 className="font-bold text-slate-900">세 단계로 시작하기</h3>
                <ol className="space-y-2">
                  {QUICK_START_STEPS.map((s) => (
                    <li key={s.step} className="rounded-xl border border-slate-200 p-3">
                      <p className="text-xs font-bold text-blue-700">STEP {s.step}</p>
                      <p className="font-semibold text-slate-900">{s.title}</p>
                      <p className="text-sm text-slate-600">{s.body}</p>
                    </li>
                  ))}
                </ol>
                <Button onClick={onReopenQuickStart}>퀵스타트 카드 다시 보기</Button>
              </section>
              <section className="space-y-3">
                <h3 className="font-bold text-slate-900">상황별 실전 순서</h3>
                <ul className="space-y-2 text-sm text-slate-700">
                  {REAL_WORLD_STEPS.map((s) => (
                    <li key={s.label} className="flex gap-2">
                      <span className="font-bold text-blue-700">{s.label}</span>
                      <span>{s.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {chapter === 'screens' && (
            <>
            <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
              휴대폰에서는 화면 아래 메뉴(추천 · 통계 · 복기 · 검증 · 데이터)로 다섯 화면을 오갑니다. 컴퓨터에서는 화면 위쪽 탭을 씁니다.
            </p>
            <section className="grid gap-3 sm:grid-cols-2">
              {SCREEN_GUIDE.map((s) => (
                <article key={s.key} className="flex flex-col rounded-xl border border-slate-200 p-4">
                  <h3 className="font-bold text-slate-900">{s.name}</h3>
                  <p className="mt-2 text-sm text-slate-700">{s.purpose}</p>
                  <p className="mt-2 text-xs text-slate-500">언제: {s.when}</p>
                  <div className="mt-auto pt-3">
                    <Button onClick={() => onNavigate(s.key)}>이 화면으로 이동</Button>
                  </div>
                </article>
              ))}
            </section>
            </>
          )}

          {chapter === 'glossary' && (
            <section className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-slate-700">용어 검색</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="예: AC, 카이제곱, 백테스트"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <p className="text-xs text-slate-500">
                {results.length}개 / 전체 {GLOSSARY.length}개 용어
              </p>
              {results.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">일치하는 용어가 없습니다. 다른 단어로 검색해 보세요.</p>
              ) : (
                <dl className="space-y-3">
                  {results.map((g) => (
                    <div key={g.term} className="rounded-xl border border-slate-200 p-3">
                      <dt className="font-bold text-slate-900">{g.term}</dt>
                      <dd className="mt-1 space-y-1 text-sm text-slate-700">
                        <p>{g.short}</p>
                        <p className="text-xs leading-relaxed text-slate-500">{g.body}</p>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}

          {chapter === 'faq' && (
            <section className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">{FREE_ACCESS_NOTICE}</Badge>
                <Badge tone="blue">브라우저 저장</Badge>
                <Badge tone="amber">당첨 확률은 그대로</Badge>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900">휴대폰 홈 화면에 설치하기</h3>
                <p className="text-sm text-slate-600">설치하면 주소창 없이 앱처럼 전체 화면으로 열립니다.</p>
                {PWA_INSTALL_GUIDE.map((g) => (
                  <div key={g.device} className="space-y-1">
                    <p className="text-sm font-semibold text-slate-800">{g.device}</p>
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                      {g.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900">토요일 마감·추첨 알림</h3>
                <p className="text-sm text-slate-600">{CALENDAR_REMINDER_NOTE}</p>
                <Button variant="primary" onClick={() => downloadSaturdayReminderIcs()}>
                  토요일 마감·추첨 캘린더 알림(.ics) 등록하기
                </Button>
              </div>
              {FAQ.map((f) => (
                <details key={f.question} className="rounded-xl border border-slate-200 p-3">
                  <summary className="cursor-pointer font-semibold text-slate-900">{f.question}</summary>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">{f.answer}</p>
                </details>
              ))}
              <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                로또 6/45는 매 회차 독립 추첨되는 무작위 시행입니다. 이 도구의 결과는 오락·참고용이며 당첨을 보장하지 않습니다.
              </p>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
