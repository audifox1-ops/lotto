'use client';

import { useEffect, useState } from 'react';
import { MODE_LABEL } from '@/lib/lotto/constants';
import { formatKstStamp } from '@/lib/lotto/slipShare';
import { renderOmrSheet } from '@/lib/lotto/share';
import type { SavedPick } from '@/lib/lotto/types';
import { errorMessage, useData } from './DataProvider';
import { ConfirmDialog } from './ConfirmDialog';
import { BallRow, Button, downloadBlob, ErrorText } from './ui';

export interface SavedPicksModalProps {
  open: boolean;
  onClose: () => void;
}

const modeText = (mode: SavedPick['mode']) => (mode === 'manual' ? '수동' : (MODE_LABEL as Record<string, string>)[mode] ?? mode);

/**
 * 보관함 목록. 저장 날짜·대상 회차·번호를 보여 주고, 게임별로 용지 PNG 저장과 삭제를 할 수 있다.
 * 모바일은 하단 시트, 데스크톱은 가운데 대화상자로 열린다.
 */
export function SavedPicksModal({ open, onClose }: SavedPicksModalProps) {
  const { picks, store, refreshPicks } = useData();
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  /** 삭제 확인을 기다리는 보관 항목 id */
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  async function onDelete() {
    if (!store || deleteId === null) return;
    setDeleting(true);
    try {
      setError(null);
      await store.deletePick(deleteId);
      await refreshPicks();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  }

  async function onSavePng(pick: SavedPick) {
    setSavingId(pick.id);
    setError(null);
    try {
      const blob = await renderOmrSheet([pick.numbers], pick.targetRound);
      downloadBlob(blob, `lotto-pick-${pick.targetRound}-${pick.id.slice(0, 6)}.png`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-picks-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 id="saved-picks-title" className="text-base font-bold text-slate-900">
            보관함 <span className="text-slate-500">({picks.length})</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            닫기
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && <ErrorText>{error}</ErrorText>}
          {picks.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 break-keep">
              보관함이 비어 있습니다. 추천 결과에서 “보관함 저장”을 누르면 여기에 쌓입니다.
            </p>
          ) : (
            <ul className="space-y-3">
              {picks.map((pick) => (
                <li key={pick.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">{pick.targetRound}회 대상</span>
                    <span>{modeText(pick.mode)}</span>
                    <span>저장 {formatKstStamp(new Date(pick.createdAt))}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <BallRow numbers={pick.numbers} size="sm" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={() => onSavePng(pick)} disabled={savingId === pick.id}>
                      {savingId === pick.id ? '용지 만드는 중…' : '용지 PNG 저장'}
                    </Button>
                    <Button variant="danger" onClick={() => setDeleteId(pick.id)} disabled={!store}>
                      삭제
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ConfirmDialog
          open={deleteId !== null}
          title="보관 항목을 삭제할까요?"
          description="삭제하면 되돌릴 수 없습니다. 같은 번호를 다시 남기려면 추천 결과에서 보관함에 저장해야 합니다."
          confirmLabel={deleting ? '삭제 중…' : '삭제'}
          busy={deleting}
          onConfirm={onDelete}
          onCancel={() => setDeleteId(null)}
        />
      </div>
    </div>
  );
}
