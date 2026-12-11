'use client';

import { useEffect, useMemo, useState } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import { ballColor, NUM_MAX, NUM_MIN, PICK_COUNT } from '@/lib/lotto/constants';
import { scoreAntiCrowd } from '@/lib/lotto/deepAnalytics';
import { autoFillNumbers, normalizeNumbers, validateCustomNumbers } from '@/lib/lotto/pickEditor';
import type { Draw } from '@/lib/lotto/types';
import { Badge, Ball, Button, ErrorText } from './ui';

export interface NumberPickerModalProps {
  title: string;
  /** 처음 채워 둘 번호 (수정할 때 기존 조합) */
  initialNumbers?: number[];
  /** 결과 확인용 최신 회차 번호를 얻는 데 쓴다 */
  draws: Draw[];
  submitLabel: string;
  onClose: () => void;
  /** 적용 결과의 오류 메시지를 돌려준다. null 이면 성공으로 보고 시트를 닫는다. */
  onSubmit: (numbers: number[]) => string | null;
}

/** 로또 용지 순서 그대로 1~45 를 7열로 배치한 터치 그리드 */
const GRID_NUMBERS = Array.from({ length: NUM_MAX - NUM_MIN + 1 }, (_, i) => i + NUM_MIN);

const parseTokens = (text: string): { ok: true; numbers: number[] } | { ok: false; error: string } => {
  const tokens = text.split(/[\s,]+/).filter((t) => t.length > 0);
  const numbers: number[] = [];
  for (const t of tokens) {
    const n = Number(t);
    if (!Number.isInteger(n) || n < NUM_MIN || n > NUM_MAX) return { ok: false, error: `${NUM_MIN}~${NUM_MAX} 사이 숫자만 입력할 수 있어요: "${t}"` };
    numbers.push(n);
  }
  if (numbers.length > PICK_COUNT) return { ok: false, error: `${PICK_COUNT}개까지만 고를 수 있어요.` };
  return { ok: true, numbers };
};

const formatNumbers = (numbers: number[]) => numbers.map((n) => String(n).padStart(2, '0')).join(', ');

/**
 * 내 번호 6개를 손가락으로 고르는 시트. 모바일은 하단 시트, 데스크톱은 가운데 모달이다.
 * 그리드 선택과 텍스트 입력은 항상 같은 값을 가리킨다.
 */
export function NumberPickerModal({ title, initialNumbers = [], draws, submitLabel, onClose, onSubmit }: NumberPickerModalProps) {
  const [picked, setPicked] = useState<number[]>(() => [...initialNumbers]);
  const [text, setText] = useState(() => formatNumbers(initialNumbers));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.add('overflow-locked');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('overflow-locked');
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const latest = useMemo(() => (draws.length ? draws.reduce((b, d) => (d.round > b.round ? d : b), draws[0]).numbers : null), [draws]);
  const complete = picked.length === PICK_COUNT && validateCustomNumbers(picked) === null;
  const diagnostics = useMemo(() => {
    if (!complete) return null;
    const sorted = normalizeNumbers(picked);
    return { metrics: gameMetrics(sorted), ac: scoreAntiCrowd(sorted, latest) };
  }, [complete, picked, latest]);

  function setAll(next: number[]) {
    setPicked(next);
    setText(formatNumbers(next));
    setError(null);
  }

  function toggle(n: number) {
    if (picked.includes(n)) {
      setAll(picked.filter((x) => x !== n));
      return;
    }
    if (picked.length >= PICK_COUNT) {
      setError(`${PICK_COUNT}개를 이미 골랐어요. 빼고 다시 고르거나 [초기화]를 누르세요.`);
      return;
    }
    setAll([...picked, n]);
  }

  function onTextChange(value: string) {
    setText(value);
    const parsed = parseTokens(value);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setPicked(parsed.numbers);
    setError(null);
  }

  function autoFill() {
    const fixed = picked;
    const result = autoFillNumbers(fixed);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAll(result.numbers);
  }

  function submit() {
    const problem = validateCustomNumbers(picked);
    if (problem) {
      setError(problem);
      return;
    }
    const reason = onSubmit(normalizeNumbers(picked));
    if (reason) setError(reason);
  }

  const grade = diagnostics?.ac.grade;
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-3">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-2xl sm:p-5">
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300 sm:hidden" />
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] touch-manipulation rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
            닫기 ✕
          </button>
        </div>

        <div className="mb-3 flex min-h-[40px] flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 p-2">
          <span className="mr-1 text-xs font-semibold text-slate-600">선택 {picked.length}/{PICK_COUNT}</span>
          {picked.length === 0 && <span className="text-xs text-slate-400">아래 번호를 눌러 고르세요</span>}
          {normalizeNumbers(picked).map((n) => (
            <Ball key={n} n={n} size="sm" />
          ))}
        </div>

        <label className="mb-3 block space-y-1 text-sm font-semibold text-slate-700">
          직접 입력 (공백 또는 쉼표로 구분)
          <input
            type="text"
            inputMode="numeric"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder="예: 3 14 21 27 33 42"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base"
          />
        </label>

        <div role="group" aria-label="1부터 45까지 번호 고르기" className="grid grid-cols-7 gap-1.5">
          {GRID_NUMBERS.map((n) => {
            const on = picked.includes(n);
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(n)}
                className={`min-h-[44px] touch-manipulation rounded-full border text-sm font-bold tabular-nums transition ${
                  on ? 'border-slate-900 text-slate-900 shadow-inner' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                style={on ? { backgroundColor: ballColor(n) } : undefined}
              >
                {String(n).padStart(2, '0')}
              </button>
            );
          })}
        </div>

        {diagnostics && (
          <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <p className="font-semibold text-slate-800">
              합 {diagnostics.metrics.sum} · 홀{diagnostics.metrics.odd}:짝{diagnostics.metrics.even} · 저{diagnostics.metrics.low}:고{diagnostics.metrics.high} · AC {diagnostics.metrics.ac}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={grade === '희소 우수' ? 'green' : grade === '보통' ? 'slate' : 'red'}>
                Anti-Crowd {grade} {diagnostics.ac.score}점
              </Badge>
              {diagnostics.ac.reasons.slice(0, 2).map((r) => (
                <span key={r} className="text-xs text-slate-600">
                  · {r}
                </span>
              ))}
            </div>
          </div>
        )}

        {error && <div className="mt-3"><ErrorText>{error}</ErrorText></div>}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button onClick={() => setAll([])} disabled={picked.length === 0}>
            초기화
          </Button>
          <Button onClick={autoFill} disabled={picked.length < 1 || picked.length > 5}>
            남은 칸 자동 채우기
          </Button>
          <Button variant="primary" onClick={submit} disabled={!complete} className="col-span-2 sm:ml-auto">
            {submitLabel}
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          고정하고 싶은 번호를 1~5개만 고른 뒤 [남은 칸 자동 채우기]를 누르면 나머지 번호를 무작위로 채웁니다.
        </p>
      </div>
    </div>
  );
}
