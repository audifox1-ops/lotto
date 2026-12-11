import type { SpaceEstimate } from '@/lib/lotto/spaceEstimator';
import { termHelp } from '@/lib/manual/content';
import { InfoTooltip } from './ui';

const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');

/** 조건을 적용하면 남는 조합 공간을 한 줄로 보여 주는 바. estimate 가 null 이면(입력 오류 등) 아무것도 그리지 않는다. */
export function SpaceExplorerBar({ estimate }: { estimate: SpaceEstimate | null }) {
  if (!estimate) return null;
  const exact = estimate.exact;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
      <span className="font-bold text-slate-800">조합 공간 탐색기</span>
      <span className="tabular-nums">
        전체 {fmt(estimate.total)}
        <span aria-hidden="true"> → </span>
        고정·제외 후 {fmt(estimate.afterFixedExcluded)}
        <span aria-hidden="true"> → </span>
        현재 조건 통과 {exact ? '' : '약 '}
        {fmt(estimate.estimatedPass)} ({estimate.sharePercent.toFixed(estimate.sharePercent < 1 ? 3 : 2)}%)
      </span>
      <span className="text-slate-500">
        {exact ? '정확 계산' : `표본 ${fmt(estimate.sampleSize)}개 추정 · 표준오차 ±${estimate.standardErrorPercent.toFixed(2)}%p`}
      </span>
      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
        필터링의 오류 (Filtering Fallacy)
        <InfoTooltip title="필터링의 오류 (Filtering Fallacy)" text={termHelp('필터링의 오류 (Filtering Fallacy)')} />
      </span>
    </div>
  );
}
