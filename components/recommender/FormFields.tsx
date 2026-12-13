'use client';

import type { ReactNode } from 'react';

/** 설정 입력칸 공통 스타일 */
export const INPUT = 'w-20 rounded-lg border border-slate-300 px-2 py-1 text-sm';

export function RangeField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: [number, number] | null;
  fallback: [number, number];
  onChange: (v: [number, number] | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} />
        {label}
      </label>
      {value && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <input type="number" inputMode="numeric" className={INPUT} value={value[0]} onChange={(e) => onChange([Number(e.target.value), value[1]])} />
          <span>~</span>
          <input type="number" className={INPUT} value={value[1]} onChange={(e) => onChange([value[0], Number(e.target.value)])} />
        </div>
      )}
    </div>
  );
}

export function ScalarField({
  label,
  value,
  fallback,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number | null;
  fallback: number;
  min?: number;
  max?: number;
  onChange: (v: number | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} />
        {label}
      </label>
      {value !== null && (
        <input type="number" inputMode="numeric" className={`${INPUT} mt-2`} min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      )}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-bold text-slate-800">{title}</legend>
      {children}
    </fieldset>
  );
}
