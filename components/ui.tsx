'use client';

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ballColor } from '@/lib/lotto/constants';

export function Ball({ n, size = 'md', dim = false }: { n: number; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
  const dims = size === 'sm' ? 'h-7 w-7 text-xs' : size === 'lg' ? 'h-14 w-14 text-xl' : 'h-10 w-10 text-sm sm:h-11 sm:w-11 sm:text-base';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-slate-900 shadow-inner ${dims}`}
      style={{ backgroundColor: ballColor(n), opacity: dim ? 0.35 : 1 }}
    >
      {String(n).padStart(2, '0')}
    </span>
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

export function Card({
  title,
  action,
  children,
  className = '',
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold text-slate-900 sm:text-lg">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-blue-100 text-blue-800',
  red: 'bg-rose-100 text-rose-700',
  green: 'bg-emerald-100 text-emerald-800',
} as const;

export function Badge({ tone = 'slate', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

type ButtonVariant = 'primary' | 'ghost' | 'danger';

export function Button({
  variant = 'ghost',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const base =
    'inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40';
  const styles: Record<ButtonVariant, string> = {
    primary: 'bg-blue-600 text-white shadow hover:bg-blue-700',
    ghost: 'border border-slate-300 bg-white text-slate-700 hover:border-blue-500 hover:text-blue-700',
    danger: 'border border-rose-300 bg-white text-rose-600 hover:bg-rose-50',
  };
  return <button type="button" className={`${base} ${styles[variant]} ${className}`} {...props} />;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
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
export function useToast(): [ReactNode, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((msg: string) => {
    setMessage(msg);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 2200);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const node = message ? (
    <div
      role="status"
      className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg"
    >
      {message}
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
