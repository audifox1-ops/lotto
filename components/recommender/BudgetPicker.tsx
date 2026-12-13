'use client';

import { BUDGET_MAX_KRW, BUDGET_MIN_KRW, BUDGET_STEP_KRW } from '@/lib/lotto/constants';
import { budgetLayout } from '@/lib/lotto/autopilot';
import { ProTag } from '../ui';

const BUDGET_OPTIONS = Array.from({ length: (BUDGET_MAX_KRW - BUDGET_MIN_KRW) / BUDGET_STEP_KRW + 1 }, (_, i) => BUDGET_MIN_KRW + i * BUDGET_STEP_KRW);

export function BudgetPicker({
  value,
  onChange,
  maxKrw,
  multiSlipOpen,
}: {
  value: number;
  onChange: (v: number) => void;
  /** 현재 요금제에서 허용하는 최대 금액 */
  maxKrw: number;
  /** 다중 용지(5,000원 초과) 기능이 열려 있는지 */
  multiSlipOpen: boolean;
}) {
  const layout = budgetLayout(value);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
        예산 선택 (5,000원 단위)
        {maxKrw > BUDGET_MIN_KRW && <ProTag unlocked={multiSlipOpen} />}
      </p>
      <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
        {BUDGET_OPTIONS.map((b) => (
          <button
            key={b}
            type="button"
            disabled={b > maxKrw}
            title={b > maxKrw ? '현재 요금제에서 사용할 수 없는 예산입니다 (Pro 전용)' : undefined}
            onClick={() => onChange(b)}
            className={`rounded-lg border px-1 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
              value === b ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400'
            }`}
          >
            {(b / 1000).toLocaleString('ko-KR')}천
          </button>
        ))}
      </div>
      <p className="text-sm text-slate-700">
        총 <strong>{layout.totalGames}게임</strong> · 영수증 <strong>{layout.slips}장</strong> (5게임/장, A~E)
      </p>
    </div>
  );
}
