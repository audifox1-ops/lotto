'use client';

import { useEffect, useMemo, useState } from 'react';
import { SLOT_LABELS } from '@/lib/lotto/constants';
import {
  buildSlipShareData,
  formatSlipCopyText,
  renderLottoSlipCard,
  shareOrDownloadSlipImage,
  slipShareFileName,
  type SlipShareData,
} from '@/lib/lotto/slipShare';
import { Button, copyText, downloadBlob } from './ui';

/** 용지 한 장의 원본: A~E 순서의 번호 배열(빈 슬롯은 null) */
export interface SlipShareSource {
  slipNumber: number;
  slots: (number[] | null)[];
}

interface RenderedSlip {
  forData: SlipShareData;
  url: string;
  blob: Blob;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
}

/**
 * 추천 결과의 용지를 PNG 로 미리 보고 공유·저장·텍스트 복사하는 모달.
 * 모바일에서는 하단 시트, 넓은 화면에서는 가운데 모달로 열린다.
 * 현장 마킹 모달 위에 떠도 Esc 가 마킹 모달까지 닫지 않도록 캡처 단계에서 막는다.
 */
export function SlipShareModal({
  open,
  round,
  slips,
  startSlipNumber,
  generatedAtKst,
  onClose,
}: {
  open: boolean;
  round: number;
  slips: SlipShareSource[];
  /** 열릴 때 보여 줄 용지 번호 (없거나 목록에 없으면 첫 장) */
  startSlipNumber?: number | null;
  generatedAtKst?: string | null;
  onClose: () => void;
}) {
  const [activeSlip, setActiveSlip] = useState<number | null>(null);
  const [rendered, setRendered] = useState<RenderedSlip | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => [...slips].sort((a, b) => a.slipNumber - b.slipNumber), [slips]);

  /* 열릴 때 시작 용지를 고르고 메시지를 비운다. */
  useEffect(() => {
    if (!open) return;
    const hit = startSlipNumber != null && sorted.some((s) => s.slipNumber === startSlipNumber);
    setActiveSlip(hit ? (startSlipNumber as number) : (sorted[0]?.slipNumber ?? null));
    setNotice(null);
    // 열린 동안 목록 스냅샷을 쓴다 (부모가 모달을 열 때 고정한 값).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startSlipNumber]);

  const current = sorted.find((s) => s.slipNumber === activeSlip) ?? sorted[0] ?? null;

  const built = useMemo<{ data: SlipShareData | null; error: string | null }>(() => {
    if (!open || !current) return { data: null, error: null };
    try {
      return {
        data: buildSlipShareData({
          round,
          slipNumber: current.slipNumber,
          totalSlips: Math.max(sorted.length, current.slipNumber),
          slots: current.slots.map((numbers, i) => ({ slotLabel: SLOT_LABELS[i], numbers })),
          generatedAtKst: generatedAtKst ?? undefined,
        }),
        error: null,
      };
    } catch (error) {
      return { data: null, error: messageOf(error) };
    }
  }, [open, current, round, sorted.length, generatedAtKst]);
  const data = built.data;
  const errorText = built.error ?? renderError;

  /* 미리보기 PNG 를 만든다. 다른 장으로 바뀌거나 닫히면 이전 Object URL 을 해제한다. */
  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    let url: string | null = null;
    renderLottoSlipCard(data)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setRendered({ forData: data, url, blob });
      })
      .catch((error: unknown) => {
        if (!cancelled) setRenderError(messageOf(error));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setRendered(null);
    };
  }, [data]);

  /* Esc 로 닫는다. 캡처 단계에서 멈춰 아래에 떠 있는 마킹 모달까지 닫히지 않게 한다. */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open || !current || !data) {
    if (!open) return null;
    return (
      <div role="dialog" aria-modal="true" aria-label="복권 용지 이미지 공유" className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/60 sm:items-center">
        <div className="w-full rounded-t-2xl bg-white p-4 sm:max-w-2xl sm:rounded-2xl">
          <p className="text-sm font-semibold text-rose-700">{errorText ?? '공유할 용지가 없습니다.'}</p>
          <div className="mt-3">
            <Button onClick={onClose}>닫기</Button>
          </div>
        </div>
      </div>
    );
  }

  const preview = rendered && rendered.forData === data ? rendered : null;
  const emptyCount = data.slots.filter((s) => s.numbers === null).length;

  async function onShare() {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await shareOrDownloadSlipImage(data);
      if (outcome === 'downloaded') setNotice('이 기기는 파일 공유를 지원하지 않아 PNG 를 저장했습니다.');
      if (outcome === 'shared') setNotice('공유 창을 열었습니다.');
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  function onDownload() {
    if (!preview || !data) return;
    downloadBlob(preview.blob, slipShareFileName(data.round, data.slipNumber));
    setNotice('PNG 파일을 저장했습니다.');
  }

  async function onCopy() {
    if (!data) return;
    const ok = await copyText(formatSlipCopyText(data));
    setNotice(ok ? '이 장 번호를 클립보드에 복사했습니다.' : '복사에 실패했습니다. 브라우저 권한을 확인해 주세요.');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="복권 용지 이미지 공유"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/60 sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col gap-3 overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-extrabold text-slate-900">복권 용지 이미지</p>
            <p className="text-sm font-semibold text-slate-600">
              제{round}회 · {data.slipNumber}번째 장 · {data.activeCount}게임 ({data.amountKrw.toLocaleString('ko-KR')}원)
            </p>
          </div>
          <Button onClick={onClose} className="shrink-0">
            닫기
          </Button>
        </div>

        {sorted.length > 1 && (
          <nav aria-label="용지 전환" className="flex flex-wrap gap-2">
            {sorted.map((s) => (
              <button
                key={s.slipNumber}
                type="button"
                aria-pressed={s.slipNumber === current.slipNumber}
                onClick={() => setActiveSlip(s.slipNumber)}
                className={`min-h-[44px] min-w-[56px] touch-manipulation rounded-xl px-3 text-sm font-extrabold ${
                  s.slipNumber === current.slipNumber ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {s.slipNumber}장
              </button>
            ))}
          </nav>
        )}

        <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100" style={{ aspectRatio: '1600 / 1040' }}>
          {preview ? (
            // 생성된 PNG 미리보기 (Object URL)
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt={`제${round}회 ${data.slipNumber}번째 장 복권 용지 미리보기`} className="h-full w-full object-contain" />
          ) : (
            <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-500" role="status">
              {errorText ?? '용지 이미지를 만드는 중…'}
            </div>
          )}
        </div>

        <p className="text-xs font-semibold text-slate-600">
          빈 슬롯 {emptyCount}개는 점선 박스 &lsquo;건너뛰기&rsquo;로 표시됩니다.
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button variant="primary" className="w-full py-3 text-base" disabled={busy} onClick={onShare}>
            복권 용지 이미지 공유
          </Button>
          <Button className="w-full py-3" disabled={!preview} onClick={onDownload}>
            PNG 이미지 저장
          </Button>
          <Button className="w-full py-3" onClick={onCopy}>
            이 장 번호 텍스트 복사
          </Button>
        </div>

        <p role="status" className="min-h-[1.25rem] text-sm font-semibold text-slate-700">
          {notice ?? ''}
        </p>
      </div>
    </div>
  );
}
