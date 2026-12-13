'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

export interface ConfirmDialogProps {
  open: boolean;
  /** 무엇을 확인하는지 한 줄로 */
  title: string;
  /** 어떤 일이 일어나는지, 되돌릴 수 있는지 설명 */
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** destructive 는 rose(삭제·초기화), primary 는 파랑(그 외 확인) 버튼 */
  tone?: 'danger' | 'primary';
  /** 확인 동작이 진행 중이면 두 버튼을 잠가 두 번 실행되지 않게 한다 */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 삭제·덮어쓰기·초기화처럼 되돌리기 어려운 동작 앞에 놓는 공용 확인 대화상자.
 *
 * 브라우저 기본 confirm() 대신 앱 안에서 같은 모양으로 묻는다. Esc·바깥 누르기로 닫히고,
 * 열릴 때 초점을 '취소'에 두어(실수로 파괴적인 버튼을 누르는 일을 줄인다) Tab 은 대화상자
 * 안에서만 돌며, 닫히면 원래 있던 자리로 초점을 돌려준다.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '확인',
  cancelLabel = '취소',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  /** 닫힐 때 초점을 돌려줄 요소 (대화상자를 연 버튼) */
  const restoreRef = useRef<HTMLElement | null>(null);
  /** 최신 콜백. 인라인 함수를 넘겨도 열림 효과가 매 렌더마다 다시 돌지 않도록 ref 로 받는다. */
  const latest = useRef({ onCancel });
  latest.current.onCancel = onCancel;

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    cancelRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // 뒤에 있는 모달까지 함께 닫히지 않도록 여기서 멈춘다.
        e.stopPropagation();
        latest.current.onCancel();
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      restoreRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) latest.current.onCancel();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="break-keep text-base font-extrabold text-slate-900">
          {title}
        </h2>
        {description && (
          <div id={descriptionId} className="mt-2 space-y-1 break-keep text-sm leading-relaxed text-slate-600">
            {description}
          </div>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => latest.current.onCancel()}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600'
                : 'bg-blue-700 hover:bg-blue-800 focus-visible:ring-blue-700'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
