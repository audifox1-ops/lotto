'use client';

import { useEffect } from 'react';
import type { ExplainStage } from '@/lib/lotto/extractionExplain';
import type { PickProof } from '@/lib/lotto/proof';
import { Button } from './ui';

export interface ExtractionExplainModalProps {
  open: boolean;
  onClose: () => void;
  stages: ExplainStage[];
  proof: PickProof | null;
}

/** 추천 추출 원리 4단계. 모바일은 하단 시트, 데스크톱은 가운데 대화상자로 열린다. */
export function ExtractionExplainModal({ open, onClose, stages, proof }: ExtractionExplainModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="extraction-explain-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="extraction-explain-title" className="text-lg font-extrabold text-slate-900">
              어떻게 추출됐나요?
            </h2>
            <p className="mt-1 text-xs text-slate-500">추천이 만들어지기까지의 근거를 4단계로 보여 줍니다.</p>
          </div>
          <Button onClick={onClose} aria-label="닫기">
            닫기
          </Button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {stages.map((stage) => (
            <section key={stage.id} className="rounded-xl border border-slate-200 p-4">
              <h3 className="text-sm font-bold text-slate-900">
                {stage.id}단계 · {stage.title}
              </h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
                {stage.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ))}

          {proof && (
            <div className="rounded-xl bg-slate-900 p-4 text-white">
              <p className="text-xs text-slate-300">무결성 코드 · 생성 시각 {proof.createdAtKst}</p>
              <p className="mt-1 font-mono text-xl font-extrabold tracking-wider">{proof.code}</p>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                같은 회차·시각·조합이면 같은 코드가 나옵니다. 공유 텍스트에도 이 코드가 함께 들어가므로 나중에 변경 여부를 대조할 수 있습니다.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
