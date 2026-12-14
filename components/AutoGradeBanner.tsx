'use client';

import { useMemo, useState } from 'react';
import { RANK_LABEL } from '@/lib/lotto/constants';
import { buildWeeklyResultSummary } from '@/lib/lotto/weekly';
import { useData } from './DataProvider';
import { SaturdayReminderToggle } from './SaturdayReminderToggle';
import { GradedBallRow, Button } from './ui';

/** 배너를 닫았다는 표시. 회차·게임 수·당첨금이 바뀌면 다시 보여 준다. */
const DISMISS_KEY = 'lotto.v2.autoGradeBannerDismissed';

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;

/**
 * 홈 화면 상단의 자동 채점 배너.
 * 최신 추첨 회차에 구매 기록이 있으면 그 회차 결과를 자동으로 계산해 한 줄로 알려 준다.
 * (상세 내역은 구매 복기 & 학습 탭의 주간 결과 카드에서 본다.)
 */
export function AutoGradeBanner({ onOpenFeedback }: { onOpenFeedback: () => void }) {
  const { status, latestRound, drawsByRound, tickets } = useData();
  const [dismissed, setDismissed] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });

  const summary = useMemo(() => {
    if (status !== 'ready' || latestRound <= 0) return null;
    const draw = drawsByRound.get(latestRound);
    if (!draw) return null;
    const result = buildWeeklyResultSummary(tickets, draw);
    return result.gameCount > 0 ? result : null;
  }, [status, latestRound, drawsByRound, tickets]);

  if (!summary) return null;

  const signature = `${summary.round}:${summary.gameCount}:${summary.totalPrize}`;
  if (dismissed === signature) return null;

  const winningGames = summary.gameCount - summary.rankCounts[0];
  const isWin = winningGames > 0;
  const rankRows = [1, 2, 3, 4, 5].filter((rank) => summary.rankCounts[rank] > 0);

  function dismiss() {
    setDismissed(signature);
    try {
      window.localStorage.setItem(DISMISS_KEY, signature);
    } catch {
      // 저장에 실패해도 이번 화면에서는 닫힌 상태를 유지한다.
    }
  }

  return (
    <section
      aria-label="자동 채점 결과"
      className={`rounded-xl border p-4 shadow-card sm:p-5 ${
        isWin ? 'border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50 to-white' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          {isWin ? (
            <>
              <p className="break-keep text-base font-extrabold text-amber-900 sm:text-lg">
                🎉 {summary.round}회 자동 채점 결과: {winningGames}게임 당첨! (총 {won(summary.totalPrize)})
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {rankRows.map((rank) => (
                  <span
                    key={rank}
                    className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900"
                  >
                    {RANK_LABEL[rank]} {summary.rankCounts[rank]}게임
                  </span>
                ))}
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                  낙첨 {summary.rankCounts[0]}게임
                </span>
              </div>
              {summary.best && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-amber-900">
                    베스트 {summary.best.matches}개 일치
                    {summary.best.bonusHit ? ' + 보너스' : ''}
                  </span>
                  <GradedBallRow numbers={summary.best.numbers} draw={drawsByRound.get(summary.round)} size="sm" />
                </div>
              )}
            </>
          ) : (
            <>
              <p className="break-keep text-sm font-bold text-slate-800 sm:text-base">
                {summary.round}회 자동 채점 완료 · {summary.gameCount}게임 확인 (이번 회차는 미당첨)
              </p>
              {summary.best && summary.best.matches > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">최고 {summary.best.matches}개 일치</span>
                  <GradedBallRow numbers={summary.best.numbers} draw={drawsByRound.get(summary.round)} size="sm" />
                </div>
              )}
            </>
          )}
          <p className="text-xs text-slate-500">
            구매 {summary.gameCount}게임 · 구매 금액 {won(summary.totalCost)} · 순손익{' '}
            <span className={summary.netProfit >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-600'}>
              {summary.netProfit >= 0 ? '+' : '−'}
              {won(Math.abs(summary.netProfit))}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={isWin ? 'primary' : 'ghost'} onClick={onOpenFeedback}>
            복기 탭에서 자세히 보기
          </Button>
          <Button onClick={dismiss} aria-label="자동 채점 배너 닫기">
            닫기
          </Button>
        </div>
      </div>

      <SaturdayReminderToggle />
    </section>
  );
}
