import { useMemo } from 'react';
import type { Draw } from '@/lib/lotto/types';
import { buildLatestDrawSummary, formatKrwShort, WIN_TYPE_LABEL, type WinTypeKey } from '@/lib/lotto/latestDrawSummary';
import { ballGradient, ballPalette } from '@/lib/lotto/intro';

/** 비율 막대 색: 자동(딥 블루) · 수동(앰버) · 반자동(에메랄드) */
const SEGMENT_CLASS: Record<WinTypeKey, string> = {
  auto: 'bg-blue-800',
  manual: 'bg-amber-500',
  semi: 'bg-emerald-600',
};

function Ball({ n, size = 'md' }: { n: number; size?: 'md' | 'bonus' }) {
  const palette = ballPalette(n);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-extrabold shadow-inner ${
        size === 'bonus' ? 'ring-2 ring-slate-300 ring-offset-1' : ''
      } h-9 w-9 text-sm sm:h-11 sm:w-11 sm:text-base`}
      style={{ background: ballGradient(palette), color: palette.text }}
    >
      {n}
    </span>
  );
}

function Metric({ label, value, lines }: { label: string; value: string; lines: string[] }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-3">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 break-words text-base font-extrabold text-slate-900 sm:text-lg">{value}</p>
      {lines.map((line) => (
        <p key={line} className="mt-0.5 break-words text-xs text-slate-600">
          {line}
        </p>
      ))}
    </div>
  );
}

interface LatestDrawHeroProps {
  draws: Draw[];
  /** 판매 마감 카운트다운 문구 (AppShell 에서 주기적으로 갱신해 넘긴다) */
  countdownLabel: string | null;
  /** 최신 회차의 자동·수동 집계를 백그라운드에서 조회하는 중이면 true */
  winTypeChecking: boolean;
}

/** 입장 직후 메인 상단의 최신 회차 당첨 요약 카드. */
export function LatestDrawHero({ draws, countdownLabel, winTypeChecking }: LatestDrawHeroProps) {
  const summary = useMemo(() => buildLatestDrawSummary(draws), [draws]);
  if (!summary) return null;

  const { firstPrizeGross, firstPrizeNet } = summary;
  const prizeLines: string[] = [];
  if (firstPrizeGross !== null) prizeLines.push(`정확히 ${firstPrizeGross.toLocaleString('ko-KR')}원`);
  if (firstPrizeNet) {
    prizeLines.push(
      firstPrizeNet.taxable
        ? `세후 예상 약 ${formatKrwShort(firstPrizeNet.net)} (참고 추정)`
        : '200만 원 이하 비과세',
    );
  }

  const winnersLines: string[] = [];
  if (summary.totalSales !== null) winnersLines.push(`총 판매액 ${formatKrwShort(summary.totalSales)}`);

  return (
    <section aria-labelledby="latest-draw-title" className="rounded-xl border border-slate-200 bg-white p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="latest-draw-title" className="flex flex-wrap items-baseline gap-x-2 text-base font-extrabold text-slate-900 sm:text-lg">
          제 {summary.round.toLocaleString('ko-KR')}회 당첨 결과
          {summary.date && <span className="text-xs font-semibold text-slate-500">{summary.date}</span>}
        </h2>
        {countdownLabel && (
          <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-200">
            {countdownLabel}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-center justify-center gap-1 sm:gap-2" aria-label={`당첨번호 ${summary.numbers.join(', ')} 보너스 ${summary.bonus}`}>
        {summary.numbers.map((n) => (
          <Ball key={n} n={n} />
        ))}
        <span aria-hidden="true" className="px-0.5 text-lg font-bold text-slate-400">
          +
        </span>
        <Ball n={summary.bonus} size="bonus" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3">
        <Metric
          label="1등 1인당 당첨금"
          value={firstPrizeGross !== null ? `약 ${formatKrwShort(firstPrizeGross)}` : '미집계'}
          lines={prizeLines}
        />
        <Metric
          label="1등 당첨 인원"
          value={summary.firstWinners !== null ? `${summary.firstWinners.toLocaleString('ko-KR')}명` : '미집계'}
          lines={winnersLines}
        />
      </div>

      <div className="mt-4 space-y-2">
        <p className="text-sm font-bold text-slate-800">1등 배출 방식</p>
        {summary.hasWinTypeBreakdown ? (
          <>
            <div
              role="img"
              aria-label={summary.winTypes.map((t) => `${t.label} ${t.percent.toFixed(1)}%`).join(', ')}
              className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200"
            >
              {summary.winTypes
                .filter((t) => t.count > 0)
                .map((t) => (
                  <div key={t.key} className={SEGMENT_CLASS[t.key]} style={{ width: `${t.percent}%` }} />
                ))}
            </div>
            <p className="text-xs font-semibold text-slate-700">
              {summary.winTypes.map((t) => `${t.label} ${t.count.toLocaleString('ko-KR')}명 (${t.percent.toFixed(1)}%)`).join(' · ')}
            </p>
          </>
        ) : winTypeChecking ? (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3" role="status" aria-live="polite">
            <div className="h-3 w-full animate-pulse rounded-full bg-slate-200" />
            <p className="text-xs font-semibold text-slate-600">자동·수동 집계 확인 중...</p>
          </div>
        ) : (
          <div className="space-y-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-700">동행복권 자동·수동 집계 반영 대기 중</p>
            {summary.historicalAverage && (
              <p className="text-xs text-slate-600">
                역대 평균 {WIN_TYPE_LABEL.auto} {summary.historicalAverage.autoPercent.toFixed(1)}% · {WIN_TYPE_LABEL.manual}{' '}
                {summary.historicalAverage.manualPercent.toFixed(1)}% ({summary.historicalAverage.rounds}회 집계)
              </p>
            )}
          </div>
        )}
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        세후 금액은 단순 모델(200만 원 초과분에 22%·3억 원 초과분 33%, 구입금 1,000원 차감)로 계산한 참고 추정치이며 실제 원천징수와 다를 수 있습니다.
      </p>
    </section>
  );
}
