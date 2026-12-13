'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  calculateLottoLedger,
  currentKstMonth,
  DEFAULT_MONTHLY_BUDGET_KRW,
  evaluateMonthlyBudget,
  MONTHLY_BUDGET_MIN_KRW,
  normalizeMonthlyBudget,
  readMonthlyBudget,
  saveMonthlyBudget,
  subscribeMonthlyBudget,
} from '@/lib/lotto/ledger';
import { Button, Card, Stat } from './ui';
import { useData } from './DataProvider';

const won = (krw: number) => `${Math.round(krw).toLocaleString('ko-KR')}원`;
const signedWon = (krw: number) => `${krw >= 0 ? '+' : '−'}${Math.abs(Math.round(krw)).toLocaleString('ko-KR')}원`;

/** 누적 로또 가계부 요약 카드 + 월간 건전 예산 가드. 구매 복기 탭 최상단에 놓인다. */
export function LedgerCard() {
  const { tickets, draws } = useData();
  const ledger = useMemo(() => calculateLottoLedger(tickets, draws), [tickets, draws]);

  const [limit, setLimit] = useState<number | null>(DEFAULT_MONTHLY_BUDGET_KRW);
  const [draft, setDraft] = useState(String(DEFAULT_MONTHLY_BUDGET_KRW));
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // 저장된 예산이 바뀌면(백업 복원 포함) 다시 읽어 화면에 바로 반영한다.
    const reload = () => {
      const stored = readMonthlyBudget();
      if (stored === undefined) return;
      setLimit(stored);
      setDraft(stored === null ? '' : String(stored));
    };
    reload();
    return subscribeMonthlyBudget(reload);
  }, []);

  function saveLimit() {
    const value = Math.round(Number(draft.replace(/[,\s]/g, '')));
    const checked = normalizeMonthlyBudget(value);
    if (checked === undefined || checked === null) {
      setMessage(`월간 상한은 ${won(MONTHLY_BUDGET_MIN_KRW)} 이상으로 입력해 주세요.`);
      return;
    }
    saveMonthlyBudget(checked);
    setMessage(`월간 상한을 ${won(checked)}으로 저장했습니다.`);
  }

  function clearLimit() {
    saveMonthlyBudget(null);
    setDraft('');
    setMessage('월간 상한을 해제했습니다. 경고 없이 구매 기록만 보여 드립니다.');
  }

  const month = currentKstMonth();
  const budget = limit !== null ? evaluateMonthlyBudget(ledger, month, limit) : null;
  const recentMonths = [...ledger.monthly].reverse().slice(0, 6);
  const barTone = budget?.isExceeded ? 'bg-rose-500' : budget?.isWarning ? 'bg-amber-500' : 'bg-blue-600';
  const hasTickets = ledger.ticketCount > 0;

  return (
    <Card title="누적 로또 가계부">
      <div className="space-y-4">
        {!hasTickets && (
          <p className="text-sm text-slate-600">
            아직 구매 기록이 없습니다. 추천 받기 탭에서 구매를 등록하면 여기에 자동으로 집계됩니다. 그 전에 이번 달 예산 상한을 정해 둘 수 있습니다.
          </p>
        )}

        {hasTickets && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="누적 구매액"
                value={won(ledger.totalSpent)}
                hint={ledger.pendingSpent > 0 ? `추첨 대기 ${won(ledger.pendingSpent)} 포함` : `${ledger.gamesTotal}게임 · ${ledger.roundsParticipated}회차`}
              />
              <Stat label="누적 당첨금" value={won(ledger.totalWon)} hint={`추첨 완료 ${ledger.gradedTicketCount}건 기준`} />
              <Stat
                label="순손익"
                value={
                  ledger.gradedTicketCount === 0 ? (
                    <span className="text-slate-600">추첨 대기</span>
                  ) : (
                    <span className={ledger.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{signedWon(ledger.netProfit)}</span>
                  )
                }
                hint={
                  ledger.gradedTicketCount === 0
                    ? '추첨 결과가 나오면 계산됩니다'
                    : ledger.pendingSpent > 0
                      ? '당첨금 − 구매액 (추첨 대기 구매 포함)'
                      : '당첨금 − 구매액'
                }
              />
              <Stat
                label="회수율 (ROI, %)"
                value={ledger.gradedTicketCount === 0 ? '추첨 대기' : `${ledger.roiPercent.toFixed(1)}%`}
                hint="(당첨금 − 구매액) ÷ 구매액"
              />
            </div>
            <p className="text-xs text-slate-600">
              당첨 현황 · 1등 {ledger.wins[1]} · 2등 {ledger.wins[2]} · 3등 {ledger.wins[3]} · 4등 {ledger.wins[4]} · 5등 {ledger.wins[5]}
            </p>
          </>
        )}

        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-800">이번 달 건전 예산 ({month})</p>
            <p className="text-xs text-slate-500">예산은 이 기기에만 저장됩니다.</p>
          </div>

          {budget ? (
            <>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                <div className={`h-full ${barTone}`} style={{ width: `${Math.min(100, budget.usagePercent)}%` }} />
              </div>
              <p className="text-sm text-slate-700">
                {won(budget.spent)} / {won(budget.limit)} ({budget.usagePercent.toFixed(0)}%) · 남은 금액 {won(budget.remaining)}
              </p>
              {budget.isExceeded ? (
                <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                  이번 달 구매액이 설정한 상한을 넘었습니다. 이번 달은 구매를 멈추고 다음 달 예산을 다시 계획해 보세요.
                  로또는 독립 추첨이라 손실을 만회하려고 더 사도 당첨 확률은 달라지지 않습니다.
                </p>
              ) : budget.isWarning ? (
                <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  이번 달 구매액이 상한의 80%를 넘었습니다. 필요 이상으로 사지 않도록 한 번 점검해 보세요.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-slate-600">월간 상한이 해제되어 있습니다.</p>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold text-slate-700">
              월간 상한 (원)
              <input
                type="number"
                inputMode="numeric"
                step={10000}
                min={MONTHLY_BUDGET_MIN_KRW}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="ml-2 w-36 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
            <Button variant="primary" onClick={saveLimit}>
              상한 저장
            </Button>
            <Button onClick={clearLimit} disabled={limit === null}>
              상한 해제
            </Button>
          </div>
          {message && (
            <p role="status" className="text-xs text-slate-600">
              {message}
            </p>
          )}
        </div>

        {hasTickets && (
          <>
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold text-slate-700">월별 손익 (최근 6개월)</summary>
              {recentMonths.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">날짜를 알 수 있는 구매 기록이 없습니다.</p>
              ) : (
                <>
                <ul className="mt-2 space-y-2 sm:hidden">
                  {recentMonths.map((r) => (
                    <li key={r.month} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-800">{r.month}</p>
                        {r.gradedTickets === 0 ? (
                          <p className="text-sm font-bold text-slate-600">
                            추첨 대기 <span className="block text-xs font-normal">구매 {won(r.pendingSpent)} 포함</span>
                          </p>
                        ) : (
                          <p className={`text-sm font-bold tabular-nums ${r.net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                            순손익 {signedWon(r.net)}
                          </p>
                        )}
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-600">
                        <div>
                          <dt>구매액</dt>
                          <dd className="font-semibold tabular-nums text-slate-800">{won(r.spent)}</dd>
                        </div>
                        <div>
                          <dt>당첨금</dt>
                          <dd className="font-semibold tabular-nums text-slate-800">{won(r.won)}</dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 hidden overflow-x-auto sm:block">
                  <table className="w-full min-w-[320px] text-sm tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                        <th scope="col" className="py-2 pr-3 font-semibold">월</th>
                        <th scope="col" className="py-2 pr-3 text-right font-semibold">구매액</th>
                        <th scope="col" className="py-2 pr-3 text-right font-semibold">당첨금</th>
                        <th scope="col" className="py-2 text-right font-semibold">순손익</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentMonths.map((r) => (
                        <tr key={r.month} className="border-b border-slate-100">
                          <td className="py-2 pr-3">{r.month}</td>
                          <td className="py-2 pr-3 text-right">{won(r.spent)}</td>
                          <td className="py-2 pr-3 text-right">{won(r.won)}</td>
                          {r.gradedTickets === 0 ? (
                            <td className="py-2 text-right font-semibold text-slate-600" title={`추첨 대기 구매 ${won(r.pendingSpent)} 포함`}>
                              추첨 대기
                            </td>
                          ) : (
                            <td className={`py-2 text-right font-semibold ${r.net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {signedWon(r.net)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </details>

            <p className="text-[11px] leading-relaxed text-slate-500">
              순손익은 추첨 대기 중인 구매액도 포함해 계산합니다. 집계는 한국 시간 기준이며, 당첨금은 구매한 달에 함께 집계합니다.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
