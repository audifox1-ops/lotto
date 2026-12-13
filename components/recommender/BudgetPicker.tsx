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
        예산
        <span className="text-xs font-medium text-slate-500">5,000원 단위</span>
        {maxKrw > BUDGET_MIN_KRW && <ProTag unlocked={multiSlipOpen} />}
      </p>
      {/* 금액은 만 단위 축약(5천) 대신 실제 숫자 그대로 보여 준다. 360px 큰 글씨 모드에서
          한 줄에 5개(버튼 폭 약 48px)로는 "50,000원"(글자 폭 약 65px)이 들어가지 않아
          모바일은 3열, 태블릿은 5열, 넓은 화면은 예전처럼 10열로 둔다. */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-10">
        {BUDGET_OPTIONS.map((b) => (
          <button
            key={b}
            type="button"
            disabled={b > maxKrw}
            title={b > maxKrw ? '현재 요금제에서 사용할 수 없는 예산입니다 (Pro 전용)' : undefined}
            onClick={() => onChange(b)}
            className={`rounded-xl border px-0.5 py-2 text-xs font-semibold whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
              value === b
                ? 'border-transparent bg-gradient-to-b from-blue-600 to-indigo-600 text-white shadow-sm shadow-blue-600/25'
                : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700'
            }`}
          >
            {b.toLocaleString('ko-KR')}원
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        총 <strong className="text-sm text-slate-800">{layout.totalGames}게임</strong> · 영수증{' '}
        <strong className="text-sm text-slate-800">{layout.slips}장</strong> (한 장 5게임)
      </p>
    </div>
  );
}
