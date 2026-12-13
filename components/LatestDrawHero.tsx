'use client';

import { useMemo, useState } from 'react';
import type { Draw } from '@/lib/lotto/types';
import { buildLatestDrawSummary, formatKrwShort, WIN_TYPE_LABEL, type WinTypeKey } from '@/lib/lotto/latestDrawSummary';
import { ballPalette, ballStyle } from '@/lib/lotto/intro';
import { kstDateString } from '@/lib/lotto/drawTiming';
import type { SalesCountdown } from '@/lib/lotto/countdown';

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
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-extrabold ring-1 ring-inset ring-white/25 shadow-[inset_0_-3px_5px_rgba(15,23,42,0.18),0_1px_2px_rgba(15,23,42,0.18),0_3px_8px_-2px_rgba(15,23,42,0.28)] ${
        size === 'bonus' ? 'ring-2 ring-slate-300 ring-offset-1' : ''
      } h-[min(2rem,9vw)] w-[min(2rem,9vw)] text-xs sm:h-11 sm:w-11 sm:text-base`}
      style={{ ...ballStyle(palette), color: palette.text }}
    >
      {n}
    </span>
  );
}

function Metric({ label, value, lines }: { label: string; value: string; lines: string[] }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-2.5 sm:p-3">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-extrabold text-slate-900 sm:text-lg">{value}</p>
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
  /** 판매 마감 카운트다운 (AppShell 에서 주기적으로 갱신해 넘긴다) */
  countdown: SalesCountdown | null;
  /** 최신 회차의 자동·수동 집계를 백그라운드에서 조회하는 중이면 true */
  winTypeChecking: boolean;
}

/**
 * 상단 배지 문구. 판매 중이면 마감까지 남은 시간을 그대로 보여 준다.
 * 추첨 대기·결과 반영 중이면 이미 추첨된 회차가 아니라 "다음 회차"의 상태이므로 회차 번호를 붙인다.
 * 이번 토요일 추첨 결과가 이미 들어와 있으면 배지를 숨긴다.
 */
function badgeText(countdown: SalesCountdown | null, latestRound: number, latestDate: string | null): string | null {
  if (!countdown) return null;
  if (countdown.status === 'open') return countdown.label;
  if (latestDate !== null && latestDate >= kstDateString(countdown.deadline)) return null;
  return `제 ${(latestRound + 1).toLocaleString('ko-KR')}회 · ${countdown.label}`;
}

/**
 * 입장 직후 메인 상단의 최신 회차 당첨 요약 카드.
 *
 * 모바일 첫 화면에서 다른 내용을 밀어내지 않도록 기본은 "제목 · 카운트다운 · 공 7개 · 한 줄 요약"만 보여 주고,
 * 정확한 당첨금·세후 추정·총 판매액·자동/수동/반자동 비율 막대는 [자세히 보기]를 눌렀을 때만 펼친다.
 */
export function LatestDrawHero({ draws, countdown, winTypeChecking }: LatestDrawHeroProps) {
  const summary = useMemo(() => buildLatestDrawSummary(draws), [draws]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (!summary) return null;
  const countdownLabel = badgeText(countdown, summary.round, summary.date);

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

  // 한 줄 요약: 1등 당첨금 · 인원 (+ 자동/수동/반자동 건수)
  const grossText = firstPrizeGross !== null ? `약 ${formatKrwShort(firstPrizeGross)}` : '미집계';
  const winnersText = summary.firstWinners !== null ? `${summary.firstWinners.toLocaleString('ko-KR')}명` : '미집계';
  const winTypeSummary = summary.hasWinTypeBreakdown
    ? summary.winTypes
        .filter((t) => t.key !== 'semi' || t.count > 0)
        .map((t) => `${t.label} ${t.count.toLocaleString('ko-KR')}`)
        .join(' / ')
    : null;

  return (
    <section
      aria-labelledby="latest-draw-title"
      className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-white to-slate-50/70 p-3 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.07)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="latest-draw-title" className="flex flex-wrap items-baseline gap-x-2 text-base font-extrabold text-slate-900 sm:text-lg">
          제 {summary.round.toLocaleString('ko-KR')}회 당첨 결과
          {summary.date && <span className="text-xs font-semibold text-slate-500">{summary.date}</span>}
        </h2>
        {countdownLabel && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-200">
            <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
            {countdownLabel}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-center gap-1 sm:mt-3 sm:gap-2" aria-label={`당첨번호 ${summary.numbers.join(', ')} 보너스 ${summary.bonus}`}>
        {summary.numbers.map((n) => (
          <Ball key={n} n={n} />
        ))}
        <span aria-hidden="true" className="px-0.5 text-base font-bold text-slate-400 sm:text-lg">
          +
        </span>
        <Ball n={summary.bonus} size="bonus" />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 sm:mt-3">
        <p className="min-w-0 text-sm text-slate-600">
          <span className="font-semibold text-slate-700">1등</span>{' '}
          <span className="font-extrabold text-slate-900">{grossText}</span>
          <span aria-hidden="true" className="px-1 text-slate-300">
            ·
          </span>
          <span className="font-extrabold text-slate-900">{winnersText}</span>
          {winTypeSummary && (
            <>
              <span aria-hidden="true" className="px-1 text-slate-300">
                ·
              </span>
              <span className="text-xs font-semibold text-slate-500">{winTypeSummary}</span>
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          aria-expanded={detailsOpen}
          aria-controls="latest-draw-details"
          className="ml-auto inline-flex min-h-[32px] shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {detailsOpen ? '접기 ▴' : '자세히 보기 ▾'}
        </button>
      </div>

      <div
        id="latest-draw-details"
        className={detailsOpen ? 'mt-3 space-y-3 border-t border-slate-100 pt-3' : 'hidden'}
      >
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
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

        <div className="space-y-2">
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

        <p className="text-xs leading-relaxed text-slate-600">
          세후 금액은 단순 모델(200만 원 초과분에 22%·3억 원 초과분 33%, 구입금 1,000원 차감)로 계산한 참고 추정치이며 실제 원천징수와 다를 수 있습니다.
        </p>
      </div>
    </section>
  );
}
