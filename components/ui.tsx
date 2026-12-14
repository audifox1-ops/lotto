'use client';

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { ballColor } from '@/lib/lotto/constants';
import { gradeMarks, GRADE_MARK_LABEL, type GradeMark } from '@/lib/lotto/graded';
import type { Draw } from '@/lib/lotto/types';

/**
 * 공 표면: 왼쪽 위 광택(스페큘러 하이라이트)과 아래쪽 명암을 겹쳐 실제 로또 공처럼 보이게 한다.
 * Ball 과 BigBallRow 가 같은 표면을 쓴다.
 */
const BALL_SURFACE: CSSProperties = {
  backgroundImage:
    'radial-gradient(circle at 30% 22%, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.28) 16%, rgba(255,255,255,0) 38%), radial-gradient(circle at 72% 84%, rgba(15,23,42,0.24) 0%, rgba(15,23,42,0) 54%), linear-gradient(180deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 45%, rgba(15,23,42,0.10) 100%)',
  boxShadow:
    'inset 0 1px 1px rgba(255,255,255,0.7), inset 0 -3px 5px rgba(15,23,42,0.20), 0 1px 2px rgba(15,23,42,0.16), 0 3px 8px -2px rgba(15,23,42,0.24)',
};

/**
 * 공 한 개. 공식 색을 바탕으로 왼쪽 위 광택(스페큘러 하이라이트)과 아래쪽 명암을 겹쳐
 * 실제 로또 공처럼 둥글게 보이도록 한다. 색은 배경색으로 먼저 깔아 두어
 * 그라디언트를 지원하지 않는 환경에서도 번호가 읽히게 한다.
 */
export function Ball({ n, size = 'md', dim = false }: { n: number; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
  const dims = size === 'sm' ? 'h-7 w-7 text-xs' : size === 'lg' ? 'h-14 w-14 text-xl' : 'h-10 w-10 text-sm sm:h-11 sm:w-11 sm:text-base';
  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold text-slate-900 ${dims}`}
      style={{ ...BALL_SURFACE, backgroundColor: ballColor(n), opacity: dim ? 0.32 : 1 }}
    >
      {String(n).padStart(2, '0')}
    </span>
  );
}

/**
 * 마킹용 큰 번호 줄. 6개가 항상 한 줄에 들어가도록 폭을 균등하게 나눈다.
 * 360px 좁은 화면·큰 글씨 모드에서도 줄바꿈 없이 40px 안팎의 공이 유지되어,
 * 복권 용지를 손에 들고 숫자를 대조하기 쉽다.
 */
export function BigBallRow({ numbers, className = '' }: { numbers: number[]; className?: string }) {
  const label = numbers.map((n) => String(n).padStart(2, '0')).join(', ');
  return (
    <div role="list" aria-label={`번호 ${label}`} className={`grid w-full max-w-[26rem] grid-cols-6 gap-[3px] ${className}`}>
      {numbers.map((n) => (
        <span
          key={n}
          role="listitem"
          aria-label={`${n}번`}
          className="flex aspect-square w-full select-none items-center justify-center rounded-full text-[clamp(16px,5.2vw,20px)] font-black tabular-nums leading-none text-slate-900 sm:text-2xl"
          style={{ ...BALL_SURFACE, backgroundColor: ballColor(n) }}
        >
          {String(n).padStart(2, '0')}
        </span>
      ))}
    </div>
  );
}

export function BallRow({ numbers, size, dimNumbers }: { numbers: number[]; size?: 'sm' | 'md' | 'lg'; dimNumbers?: number[] }) {
  return (
    <div className="ball-row">
      {numbers.map((n) => (
        <Ball key={n} n={n} size={size} dim={dimNumbers ? !dimNumbers.includes(n) : false} />
      ))}
    </div>
  );
}

/**
 * 채점 표시별 장식. 테두리 대신 ring/outline 을 써서 공 크기가 그대로 유지되게 한다
 * (한 줄에 6개가 들어가야 모바일에서 읽기 편하다).
 */
const GRADE_STYLE: Record<GradeMark, string> = {
  exact: 'ring-2 ring-emerald-500 ring-offset-1 ring-offset-white',
  bonus: 'ring-2 ring-blue-500 ring-offset-1 ring-offset-white',
  near: 'outline outline-2 outline-dashed outline-offset-2 outline-orange-400 opacity-70',
  none: 'opacity-35 grayscale',
};

/**
 * 채점된 게임의 번호 줄. 추첨 결과가 있으면 당첨 본번호·보너스는 또렷하게 두고
 * 나머지 번호는 흐리게(grayscale + 낮은 불투명도) 그려 어떤 숫자가 맞았는지 한눈에 보이게 한다.
 * 추첨 전(draw 없음)에는 평소처럼 밝은 공으로 그린다.
 */
export function GradedBallRow({
  numbers,
  draw,
  near,
  size = 'sm',
  nowrap = false,
  className = '',
}: {
  numbers: number[];
  draw?: Draw | null;
  near?: number[];
  size?: 'sm' | 'md' | 'lg';
  /** 좁은 표 칸처럼 줄바꿈하지 않고 한 줄로 유지해야 할 때 (표는 가로 스크롤로 본다) */
  nowrap?: boolean;
  className?: string;
}) {
  if (!draw) return <BallRow numbers={numbers} size={size} />;
  return (
    <div
      className={`ball-row ${className}`}
      style={{ gap: '0.25rem', ...(nowrap ? { flexWrap: 'nowrap' as const } : {}) }}
      role="list"
    >
      {gradeMarks(numbers, draw, near).map(({ n, mark }) => (
        <span
          key={n}
          role="listitem"
          aria-label={`${n}번 ${GRADE_MARK_LABEL[mark]}`}
          title={`${n}번 · ${GRADE_MARK_LABEL[mark]}`}
          className={`inline-flex shrink-0 rounded-full ${GRADE_STYLE[mark]}`}
        >
          <Ball n={n} size={size} />
        </span>
      ))}
    </div>
  );
}

/** 정보 아이콘 (?). 호버(마우스)·클릭(터치 포함)으로 쉬운 설명을 띄우고, 바깥을 누르거나 Esc 로 닫는다. */
export function InfoTooltip({ title, text, className = '' }: { title?: string; text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const visible = open || hover;
  return (
    <span
      ref={wrapRef}
      className={`relative inline-flex items-center align-middle ${className}`}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
    >
      <button
        type="button"
        aria-label={`${title ?? '용어'} 설명 보기`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-400 text-[11px] font-bold leading-none text-slate-600 transition hover:border-blue-600 hover:text-blue-700"
      >
        ?
      </button>
      {visible && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-full z-30 mt-2 w-64 max-w-[80vw] -translate-x-1/2 rounded-xl bg-slate-900 p-3 text-left text-xs font-normal leading-relaxed text-white shadow-lg"
        >
          {title && <span className="mb-1 block font-bold">{title}</span>}
          {text}
        </span>
      )}
    </span>
  );
}

/** 섹션 제목 줄: 제목 · 선택적 설명 · 선택적 정보 아이콘 · 우측 액션 */
export function SectionHeader({
  title,
  description,
  info,
  action,
}: {
  title: string;
  description?: ReactNode;
  info?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center text-base font-bold text-slate-900 sm:text-lg">
          {title}
          {info && <InfoTooltip title={title} text={info} />}
        </h2>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}

const TRUST_TONES = {
  verified: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  independent: 'bg-blue-50 text-blue-800 ring-blue-200',
  fresh: 'bg-slate-100 text-slate-700 ring-slate-200',
  caution: 'bg-amber-50 text-amber-800 ring-amber-200',
} as const;

/** 신뢰 상태 배지: 검증됨 · 독립시행 기준 · 최신 상태 · 주의 */
export function TrustBadge({ kind = 'verified', children }: { kind?: keyof typeof TRUST_TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${TRUST_TONES[kind]}`}>
      <span aria-hidden="true">●</span>
      {children}
    </span>
  );
}

export function Card({
  title,
  action,
  children,
  className = '',
  id,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** 화면 안에서 카드를 가리킬 이름 (예: 결과로 스크롤할 때) */
  id?: string;
}) {
  return (
    <section
      id={id}
      className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.07)] sm:p-6 ${className}`}
    >
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="flex flex-wrap items-center text-base font-bold text-slate-900 sm:text-lg">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700',
  amber: 'bg-amber-50 text-amber-800',
  blue: 'bg-blue-50 text-blue-800',
  red: 'bg-rose-50 text-rose-700',
  green: 'bg-emerald-50 text-emerald-800',
} as const;

export function Badge({ tone = 'slate', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

/**
 * 확장 기능 표시 태그. 베타 기간에는 잠기지 않으므로 'PRO'만 보이고,
 * 등급이 부족한 상태(unlocked=false)에서만 '잠금'을 덧붙인다.
 */
export function ProTag({ unlocked = true }: { unlocked?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-px text-[10px] font-bold tracking-wide ring-1 ring-inset ${
        unlocked ? 'bg-navy-900 text-amber-200 ring-navy-700' : 'bg-slate-100 text-slate-500 ring-slate-300'
      }`}
    >
      {unlocked ? 'PRO' : 'PRO 잠금'}
    </span>
  );
}

type ButtonVariant = 'primary' | 'ghost' | 'danger';

export function Button({
  variant = 'ghost',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const base =
    'inline-flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100';
  const styles: Record<ButtonVariant, string> = {
    primary:
      'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/25 hover:from-blue-700 hover:to-indigo-700 disabled:bg-none disabled:bg-slate-200 disabled:text-slate-500 disabled:opacity-100 disabled:shadow-none',
    ghost: 'border border-slate-300 bg-white text-slate-700 hover:border-blue-500 hover:text-blue-700',
    danger: 'border border-rose-300 bg-white text-rose-600 hover:bg-rose-50',
  };
  return <button type="button" className={`${base} ${styles[variant]} ${className}`} {...props} />;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-bold text-slate-900 sm:text-xl">{value}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-sm font-semibold text-rose-600">{children}</p>;
}

/** 짧은 알림 토스트. show(message) 를 호출하면 2.2초간 표시된다. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** 토스트. action 을 주면 버튼이 함께 뜨고, 그 경우 조금 더 오래 보여 준다. */
export function useToast(): [ReactNode, (message: string, action?: ToastAction) => void] {
  const [toast, setToast] = useState<{ message: string; action?: ToastAction } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((msg: string, action?: ToastAction) => {
    setToast({ message: msg, action });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), action ? 5000 : 2200);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const node = toast ? (
    <div
      role="status"
      className={`fixed bottom-6 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 bg-slate-900 px-4 py-2 text-sm text-white shadow-lg ${
        toast.action ? 'rounded-2xl' : 'pointer-events-none rounded-full'
      }`}
    >
      <span className="min-w-0 break-keep">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            setToast(null);
          }}
          className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {toast.action.label}
        </button>
      )}
    </div>
  ) : null;
  return [node, show];
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
