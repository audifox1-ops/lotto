'use client';

import { useEffect, useState } from 'react';
import { Button } from './ui';

/** 설정하면 이 주소의 피드백 폼이 바로 열린다 (예: 구글 설문). 비워 두면 안내 창을 띄운다. */
const FEEDBACK_URL = process.env.NEXT_PUBLIC_FEEDBACK_URL;
/** 피드백 폼이 없을 때 쓰는 공개 이슈 페이지 */
const ISSUES_URL = 'https://github.com/audifox1-ops/lotto/issues';

const BUTTON_CLASS =
  'inline-flex min-h-[36px] touch-manipulation items-center rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-navy-900 shadow-sm transition hover:bg-blue-50 sm:min-h-[44px] sm:rounded-xl sm:px-3 sm:py-2 sm:text-sm';

/** 모바일에서는 헤더 한 줄에 들어가도록 짧은 라벨을 쓴다. */
function ButtonLabel() {
  return (
    <>
      <span className="sm:hidden">피드백</span>
      <span className="hidden sm:inline">베타 피드백 보내기</span>
    </>
  );
}

export function FeedbackButton() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (FEEDBACK_URL) {
    return (
      <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" className={BUTTON_CLASS}>
        <ButtonLabel />
      </a>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BUTTON_CLASS}>
        <ButtonLabel />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setOpen(false)}
        >
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-card" onClick={(e) => e.stopPropagation()}>
            <h2 id="feedback-title" className="text-lg font-bold text-slate-900">
              베타 피드백
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              불편했던 점, 이해가 안 됐던 화면, 개선 의견을 알려 주세요. 아래 내용을 함께 적어 주시면 원인을 빨리 찾을 수 있습니다.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
              <li>어떤 화면에서 무엇을 하려고 했는지</li>
              <li>기대한 결과와 실제로 본 결과</li>
              <li>사용한 기기와 브라우저 (예: 안드로이드 크롬, 윈도우 엣지)</li>
            </ul>
            <p className="mt-3 text-sm text-slate-600">
              GitHub 이슈 페이지에 남기거나, 전달받은 다른 경로로 알려 주세요. 개인 정보(이름, 전화번호, 로또 구매 정보)는 적지 않아도 됩니다.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <a
                href={ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-xl bg-blue-700 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800"
              >
                GitHub 이슈 열기
              </a>
              <Button onClick={() => setOpen(false)}>닫기</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
