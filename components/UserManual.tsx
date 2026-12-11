'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  FAQ,
  GLOSSARY,
  REAL_WORLD_STEPS,
  QUICK_START_STEPS,
  SCREEN_GUIDE,
  searchGlossary,
  type ScreenKey,
} from '@/lib/manual/content';
import { Badge, Button } from './ui';

type ChapterKey = 'start' | 'screens' | 'glossary' | 'faq';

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
}

/**
 * 헤더의 [사용 가이드] 버튼으로 여는 슬라이드 오버 매뉴얼.
 * 뒤의 화면은 그대로 유지되므로 입력 중인 내용이 사라지지 않는다.
 */
export function UserManual({ open, onClose, onNavigate, onReopenQuickStart }: UserManualProps) {
  const [chapter, setChapter] = useState<ChapterKey>('start');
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
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="매뉴얼 닫기" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-title"
        className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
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
              className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold transition ${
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
            <section className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Badge tone="blue">브라우저 저장</Badge>
                <Badge tone="amber">당첨 확률은 그대로</Badge>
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
