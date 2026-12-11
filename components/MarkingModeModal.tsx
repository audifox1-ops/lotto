'use client';

import { useCallback, useEffect, useState } from 'react';
import { SLOT_LABELS } from '@/lib/lotto/constants';
import { gridPosition } from '@/lib/lotto/deepAnalytics';
import { slipPriceLabel } from '@/lib/lotto/share';

/** 현장 마킹 모드에 보여 줄 용지 한 장 (최대 5게임) */
export interface MarkingSlip {
  slipIndex: number;
  /** 슬롯 위치(A~E) 순서 그대로. 비워 둔 슬롯은 null 이며 마킹 대상에서 건너뛴다. */
  games: (number[] | null)[];
}

interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

type WakeState = 'requesting' | 'active' | 'unsupported' | 'lost';

const pad = (n: number) => String(n).padStart(2, '0');

function getWakeLock(): WakeLockLike | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock ?? null;
}

/** 7×7 OMR 미니 그리드. 추천 번호 칸은 진한 빨강 타원으로 칠해 실제 용지와 1:1 로 대조하게 한다. */
function OmrGrid({ numbers }: { numbers: number[] }) {
  const chosen = new Set(numbers);
  const cells: (number | null)[][] = Array.from({ length: 7 }, () => Array<number | null>(7).fill(null));
  for (let n = 1; n <= 45; n++) {
    const { row, col } = gridPosition(n);
    cells[row][col] = n;
  }
  return (
    <div role="img" aria-label={`OMR 마킹 위치: ${numbers.map(pad).join(', ')}`} className="grid w-full max-w-xs grid-cols-7 gap-1">
      {cells.flat().map((n, i) => {
        if (n === null) return <span key={i} className="aspect-square" aria-hidden="true" />;
        const on = chosen.has(n);
        return (
          <span
            key={i}
            className={`flex aspect-square items-center justify-center rounded-[50%] border-2 text-xs font-bold tabular-nums ${
              on ? 'border-rose-800 bg-rose-600 text-white' : 'border-slate-400 bg-white text-slate-500'
            }`}
          >
            {pad(n)}
          </span>
        );
      })}
    </div>
  );
}

export function MarkingModeModal({
  open,
  round,
  slips,
  startSlipIndex,
  onClose,
  onRegisterAll,
  onShareSlip,
}: {
  open: boolean;
  round: number;
  slips: MarkingSlip[];
  /** 열릴 때 보여 줄 용지 번호 (없으면 첫 장) */
  startSlipIndex?: number | null;
  onClose: () => void;
  /** 마지막 장에서 누르는 전체 구매 등록. 없으면 마지막 장에서 '마킹 완료'로 닫는다. */
  onRegisterAll?: () => void;
  /** 현재 장의 복권 용지 이미지를 공유한다. 없으면 공유 버튼을 숨긴다. */
  onShareSlip?: (slipIndex: number) => void;
}) {
  const [current, setCurrent] = useState(0);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [wake, setWake] = useState<WakeState>('requesting');

  const total = slips.length;
  const slip = slips[Math.min(current, Math.max(total - 1, 0))];

  /* 열릴 때 시작 용지와 마킹 상태를 초기화한다. */
  useEffect(() => {
    if (!open) return;
    const idx = startSlipIndex == null ? -1 : slips.findIndex((s) => s.slipIndex === startSlipIndex);
    setCurrent(idx >= 0 ? idx : 0);
    setMarked(new Set());
    // slips 는 열린 동안 바뀌지 않는다고 가정한다 (모달을 열 때의 스냅샷).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startSlipIndex]);

  /* 화면 꺼짐 방지: 열릴 때 요청, 탭 복귀 시 재요청, 닫히거나 언마운트되면 해제. */
  useEffect(() => {
    if (!open) return;
    const lock = getWakeLock();
    if (!lock) {
      setWake('unsupported');
      return;
    }
    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const request = async () => {
      try {
        const next = await lock.request('screen');
        if (cancelled) {
          await next.release().catch(() => undefined);
          return;
        }
        sentinel = next;
        setWake('active');
        next.addEventListener('release', () => {
          if (!cancelled) setWake('lost');
        });
      } catch {
        if (!cancelled) setWake('lost');
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && (!sentinel || sentinel.released)) void request();
    };

    setWake('requesting');
    void request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel && !sentinel.released) sentinel.release().catch(() => undefined);
    };
  }, [open]);

  /* 열린 동안 뒤쪽 화면 스크롤을 막고, Esc 로 닫는다. */
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('overflow-locked');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('overflow-locked');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const toggleMark = useCallback((slipIndex: number, gameIndex: number) => {
    const key = `${slipIndex}:${gameIndex}`;
    setMarked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const goTo = useCallback((index: number) => {
    setCurrent(Math.max(0, Math.min(index, total - 1)));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }, [total]);

  if (!open || !slip) return null;

  const isLast = current === total - 1;
  const wakeBadge =
    wake === 'active'
      ? { text: '화면 꺼짐 방지 활성', tone: 'bg-emerald-500 text-white' }
      : wake === 'requesting'
        ? { text: '화면 꺼짐 방지 확인 중', tone: 'bg-slate-600 text-white' }
        : { text: '수동 화면 유지 권장 · 자동 잠금 설정을 확인하세요', tone: 'bg-amber-300 text-slate-900' };

  const activeCount = slip.games.filter((g) => g !== null).length;
  const markedInSlip = slip.games.filter((g, gi) => g !== null && marked.has(`${slip.slipIndex}:${gi}`)).length;

  return (
    <div role="dialog" aria-modal="true" aria-label="복권방 현장 마킹 모드" className="fixed inset-0 z-50 flex h-[100dvh] flex-col bg-white text-slate-950">
      <header className="border-b-4 border-slate-900 bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xl font-black tabular-nums">
              {current + 1}장 / 총 {total}장
              <span className="ml-2 text-base font-bold text-blue-200">({slipPriceLabel(activeCount)})</span>
            </p>
            <p className="text-sm font-semibold text-blue-100">{round}회 · 마킹 {markedInSlip}/{activeCount}게임 완료</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onShareSlip && (
              <button
                type="button"
                onClick={() => onShareSlip(slip.slipIndex)}
                className="min-h-[44px] touch-manipulation rounded-xl bg-amber-300 px-3 py-2 text-sm font-extrabold text-slate-900"
              >
                이 장 이미지 공유
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] touch-manipulation rounded-xl bg-white px-4 py-2 text-base font-extrabold text-slate-900"
            >
              닫기
            </button>
          </div>
        </div>
        <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-bold ${wakeBadge.tone}`} role="status">
          {wakeBadge.text}
        </p>
        <nav aria-label="용지 빠른 이동" className="mt-3 flex flex-wrap gap-2">
          {slips.map((s, i) => (
            <button
              key={s.slipIndex}
              type="button"
              onClick={() => goTo(i)}
              aria-current={i === current ? 'step' : undefined}
              className={`min-w-12 rounded-lg px-3 py-2 text-sm font-extrabold ${
                i === current ? 'bg-amber-300 text-slate-900' : 'bg-slate-700 text-white hover:bg-slate-600'
              }`}
            >
              {s.slipIndex}장
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 space-y-4 overflow-y-auto p-4">
        {slip.games.map((nums, gi) => {
          if (nums === null) {
            return (
              <section
                key={gi}
                aria-label={`${SLOT_LABELS[gi]} 빈 슬롯`}
                className="rounded-2xl border-4 border-dashed border-slate-300 bg-slate-50 p-4"
              >
                <p className="text-2xl font-black text-slate-400">{SLOT_LABELS[gi]}</p>
                <p className="mt-1 text-base font-bold text-slate-500">마킹 건너뛰기 (빈 슬롯)</p>
              </section>
            );
          }
          const checked = marked.has(`${slip.slipIndex}:${gi}`);
          return (
            <section
              key={gi}
              aria-label={`${SLOT_LABELS[gi]} 게임`}
              className={`rounded-2xl border-4 p-4 ${checked ? 'border-emerald-600 bg-emerald-50' : 'border-slate-900 bg-white'}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-3xl font-black">{SLOT_LABELS[gi]}</p>
                  <p className="text-xl font-extrabold tabular-nums tracking-wide">{nums.map(pad).join(' · ')}</p>
                </div>
                <button
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleMark(slip.slipIndex, gi)}
                  className={`min-h-[56px] touch-manipulation rounded-xl px-5 py-3 text-lg font-extrabold ${
                    checked ? 'bg-emerald-600 text-white' : 'border-2 border-slate-900 bg-white text-slate-900'
                  }`}
                >
                  {checked ? '✓ 마킹 완료' : '마킹 체크'}
                </button>
              </div>
              <div className="mt-3">
                <OmrGrid numbers={nums} />
              </div>
            </section>
          );
        })}
      </main>

      <footer className="grid grid-cols-2 gap-3 border-t-4 border-slate-900 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={() => goTo(current - 1)}
          disabled={current === 0}
          className="rounded-2xl border-4 border-slate-900 bg-white py-4 text-lg font-extrabold text-slate-900 disabled:opacity-30"
        >
          이전 장
        </button>
        {isLast ? (
          onRegisterAll ? (
            <button type="button" onClick={onRegisterAll} className="rounded-2xl bg-blue-700 py-4 text-lg font-extrabold text-white">
              전체 영수증 구매 등록
            </button>
          ) : (
            <button type="button" onClick={onClose} className="rounded-2xl bg-emerald-600 py-4 text-lg font-extrabold text-white">
              마킹 완료
            </button>
          )
        ) : (
          <button type="button" onClick={() => goTo(current + 1)} className="rounded-2xl bg-slate-900 py-4 text-lg font-extrabold text-white">
            다음 장 마킹하기
          </button>
        )}
      </footer>
    </div>
  );
}
