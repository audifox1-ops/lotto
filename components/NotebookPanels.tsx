import { useMemo, useState, type ReactNode } from 'react';
import type { Draw } from '@/lib/lotto/types';
import { calculateLotteryNetPayout } from '@/lib/lotto/tax';
import { computeDilutionOutliers, computeOrderStatisticTest, type CombinationHistory } from '@/lib/lotto/deepAnalytics';
import { buildMyNumberReport, type MyNumberReport } from '@/lib/lotto/myNumberReport';
import { PICK_COUNT } from '@/lib/lotto/constants';
import { useData } from './DataProvider';
import { Badge, BallRow, Card, Stat } from './ui';

const won = (v: number) => `${Math.round(v).toLocaleString('ko-KR')}원`;
const eok = (v: number) => `${(v / 100_000_000).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억`;

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 whitespace-normal break-keep text-xs leading-relaxed text-slate-500">{children}</p>;
}

/* ------------------------------------------------------------ 순서통계량 검정 */

export function OrderStatCard({ draws }: { draws: Draw[] }) {
  const r = useMemo(() => computeOrderStatisticTest(draws), [draws]);
  const significant = r.pValue < 0.05;
  return (
    <Card title="순서통계량 무작위성 검정 (M 통계량 · χ² 자유도 6)">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="분석 회차" value={r.n.toLocaleString('ko-KR')} />
        <Stat label="검정 통계량 M" value={r.statistic.toFixed(2)} />
        <Stat label="자유도 df" value={String(r.df)} />
        <Stat label="p-value" value={r.pValue < 0.0001 ? '< 0.0001' : r.pValue.toFixed(4)} />
      </div>
      <p
        className={`mt-3 rounded-xl p-3 text-sm font-semibold leading-relaxed ${
          significant ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'
        }`}
      >
        판정: {r.verdict}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="px-2 py-1.5 text-left font-semibold">위치</th>
              <th className="px-2 py-1.5 text-right font-semibold">이론 평균</th>
              <th className="px-2 py-1.5 text-right font-semibold">실측 평균</th>
              <th className="px-2 py-1.5 text-right font-semibold">차이</th>
            </tr>
          </thead>
          <tbody>
            {r.meanByPosition.map((m, i) => (
              <tr key={i} className="border-b border-slate-100 tabular-nums">
                <td className="px-2 py-1.5 font-semibold text-slate-700">{i + 1}번째 공</td>
                <td className="px-2 py-1.5 text-right">{r.theoryByPosition[i].toFixed(2)}</td>
                <td className="px-2 py-1.5 text-right">{m.toFixed(2)}</td>
                <td className="px-2 py-1.5 text-right">{r.deviationByPosition[i].toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>
        귀무가설은 “매 회차 45개 번호에서 6개를 균등 무작위로 뽑는다”입니다. 정렬된 6개 번호의 위치별 평균은 이론값 46i/7 를 따르며, 편차의 이차형식 M 은 근사적으로 χ²(6) 을 따릅니다.
        p 값이 작아도 이는 편향의 존재 여부이지 다음 회차 예측 근거가 아닙니다.
      </Note>
    </Card>
  );
}

/* ------------------------------------------------------------ 희석 이상치 */

export function DilutionExplorerCard({ draws }: { draws: Draw[] }) {
  const r = useMemo(() => computeDilutionOutliers(draws), [draws]);
  const row1128 = r.outliers.find((o) => o.round === 1128) ?? null;
  const top = r.outliers.slice(0, 10);

  if (r.eligible === 0) {
    return (
      <Card title="희석 이상치 탐색기 (Y_proxy)">
        <p className="text-sm text-slate-600">판매액과 1등 당첨자 정보가 있는 회차가 없어 계산할 수 없습니다.</p>
      </Card>
    );
  }

  return (
    <Card title="희석 이상치 탐색기 (Y_proxy)">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="계산 회차" value={r.eligible.toLocaleString('ko-KR')} />
        <Stat label="이상치 기준" value={`Z > ${r.threshold}`} />
        <Stat label="이상치 회차" value={`${r.outliers.length}개`} />
        <Stat label="1등 독식 회차" value={`${r.solo.length}개`} />
      </div>
      <Note>
        Y_proxy = 1등 당첨자 수 ÷ 판매 장수입니다. 판매 장수는 회차 판매액을 당시 장당 가격으로 나눈 값입니다(1~87회 2,000원, 88회부터 1,000원).
        평균에서 표준편차의 {r.threshold}배 이상 벗어난 회차를 이상치로 봅니다.
      </Note>

      {row1128 && (
        <p className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm leading-relaxed text-blue-950">
          <span className="font-bold">1128회 해설.</span> 1등 {row1128.firstWinners}명, 1등 당첨금 {eok(row1128.firstPrize ?? 0)}원, 판매 {eok(row1128.totalSales)}원으로 Z = {row1128.z.toFixed(2)}를 기록했습니다.
          많은 사람이 같은 구간의 번호를 고르면 당첨금이 나뉘어 1등 당첨 한 건의 금액이 줄어듭니다. 이 회차는 그런 희석이 큰 편이었던 사례로 볼 수 있습니다.
        </p>
      )}

      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="px-2 py-1.5 text-left font-semibold">회차</th>
              <th className="px-2 py-1.5 text-right font-semibold">Z</th>
              <th className="px-2 py-1.5 text-right font-semibold">1등 명수</th>
              <th className="px-2 py-1.5 text-right font-semibold">1등 당첨금</th>
              <th className="px-2 py-1.5 text-right font-semibold">생일 번호</th>
              <th className="px-2 py-1.5 text-right font-semibold">희소 점수</th>
            </tr>
          </thead>
          <tbody>
            {top.map((o) => (
              <tr key={o.round} className="border-b border-slate-100 tabular-nums">
                <td className="px-2 py-1.5 font-semibold text-slate-700">{o.round}회</td>
                <td className="px-2 py-1.5 text-right">{o.z.toFixed(2)}</td>
                <td className="px-2 py-1.5 text-right">{o.firstWinners}</td>
                <td className="px-2 py-1.5 text-right">{o.firstPrize ? eok(o.firstPrize) : '-'}</td>
                <td className="px-2 py-1.5 text-right">{o.birthdayCount}개</td>
                <td className="px-2 py-1.5 text-right">{o.antiCrowdScore}점</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {(
          [
            ['이상치 회차', r.groups.outlier],
            ['나머지 회차', r.groups.rest],
            ['1등 독식 회차', r.groups.solo],
          ] as const
        ).map(([label, g]) => (
          <div key={label} className="rounded-xl border border-slate-200 p-3 text-xs text-slate-700">
            <p className="font-bold text-slate-800">
              {label} · {g.count}회
            </p>
            <p className="mt-1">평균 생일 번호 {g.avgBirthday.toFixed(2)}개</p>
            <p>평균 AC {g.avgAc.toFixed(2)}</p>
            <p>평균 희소 점수 {g.avgAntiCrowd.toFixed(1)}점</p>
            <p>평균 1등 당첨금 {g.avgFirstPrize === null ? '-' : eok(g.avgFirstPrize) + '원'}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ 내 번호 이력 · 세후 진단 */

function HistoryResult({ h }: { h: CombinationHistory }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((rank) => (
          <Badge key={rank} tone={h.rankCounts[rank] > 0 ? 'amber' : 'slate'}>
            {rank}등 {h.rankCounts[rank]}회
          </Badge>
        ))}
        <Badge tone="slate">최고 일치 {h.bestMatches}개</Badge>
        <Badge tone="slate">전체 {h.totalDraws.toLocaleString('ko-KR')}회 대조</Badge>
      </div>
      {h.hits.length > 0 ? (
        <ul className="space-y-1 text-xs text-slate-700">
          {h.hits.map((x) => (
            <li key={x.round}>
              {x.round}회 · {x.rank}등 ({x.matches}개 일치{x.bonusHit ? ' + 보너스' : ''})
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-600">당첨 이력이 없습니다. 과거 당첨 여부와 무관하게 다음 회차 확률은 같습니다.</p>
      )}
      {h.bestRounds.length > 0 && (
        <p className="text-xs text-slate-500">
          최고 일치 회차: {h.bestRounds.slice(0, 5).map((b) => `${b.round}회(${b.matches}개)`).join(' · ')}
        </p>
      )}
    </div>
  );
}

/**
 * 내 번호 6개를 한 번만 입력하면 세 가지를 한 카드에서 보여 준다.
 * ① 당첨금 희석(Anti-Crowd) 진단 ② 과거 역대 일치 이력 ③ 당첨 시 세후 실수령액(당첨금만 입력).
 */
export function CombinationDiagnosticCard({ draws }: { draws: Draw[] }) {
  const { latestRound } = useData();
  const [inputs, setInputs] = useState<string[]>(['', '', '', '', '', '']);
  const [gross, setGross] = useState('');
  const [report, setReport] = useState<MyNumberReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grossValue = Number(gross.replace(/,/g, ''));
  const payout = gross.trim() !== '' && Number.isFinite(grossValue) && grossValue >= 0 ? calculateLotteryNetPayout(grossValue) : null;

  function run() {
    try {
      setReport(buildMyNumberReport(inputs.map((v) => Number(v)), draws));
      setError(null);
    } catch (e) {
      setReport(null);
      setError(e instanceof Error ? e.message : '번호를 확인해 주세요.');
    }
  }

  return (
    <Card title="내 번호 종합 진단기">
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-700">내 번호 6개 (1~45)</p>
          <div className="flex flex-wrap gap-2">
            {inputs.map((v, i) => (
              <input
                key={i}
                type="number"
                inputMode="numeric"
                min={1}
                max={45}
                value={v}
                onChange={(e) => setInputs((arr) => arr.map((x, j) => (j === i ? e.target.value : x)))}
                aria-label={`번호 ${i + 1}`}
                className="min-h-[44px] w-16 rounded-lg border border-slate-300 px-2 py-2 text-center text-base sm:text-sm"
              />
            ))}
            <button
              type="button"
              onClick={run}
              className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              진단하기
            </button>
          </div>
          {error && <p className="mt-2 text-xs font-semibold text-rose-600">{error}</p>}
        </div>

        {report && (
          <section aria-label="번호 진단 결과" className="space-y-5">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">① 당첨금 희석(Anti-Crowd) 진단</h3>
              <BallRow numbers={report.numbers} size="sm" />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xl font-bold tabular-nums">{report.anti.score}점</span>
                <Badge tone={report.anti.grade === '희소 우수' ? 'green' : report.anti.grade === '보통' ? 'slate' : 'red'}>
                  {report.anti.grade}
                </Badge>
                <span className="text-xs text-slate-500 break-keep">희소 점수 0~100 · 높을수록 많은 사람과 겹칠 가능성이 낮습니다</span>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-slate-500">1~31 생일 번호</dt>
                  <dd className="font-semibold tabular-nums">
                    {report.features.birthday}개 ({Math.round((report.features.birthday / PICK_COUNT) * 100)}%)
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-slate-500">연번 쌍</dt>
                  <dd className="font-semibold tabular-nums">{report.features.consecutive}쌍</dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-slate-500 break-keep">용지 한 줄 최대 몰림</dt>
                  <dd className="font-semibold tabular-nums">{report.features.lineMax}개</dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-slate-500">AC값</dt>
                  <dd className="font-semibold tabular-nums">{report.features.ac}</dd>
                </div>
              </dl>
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-700">대중 쏠림 위험 요인</p>
                <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700 break-keep">
                  {report.anti.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
              <Note>최신 {latestRound}회 기준으로 직전 회차와 겹치는 번호도 함께 확인합니다. 희소 점수는 당첨 확률을 바꾸지 않습니다.</Note>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">② 과거 역대 일치 이력</h3>
              <HistoryResult h={report.history} />
            </div>
          </section>
        )}

        <h3 className="text-sm font-bold text-slate-900">③ 당첨 시 세후 실수령액</h3>

        <div className="rounded-xl border border-slate-200 p-3">
          <label className="block text-sm font-semibold text-slate-700" htmlFor="gross-prize">
            1등 당첨금 가정 (원, 세전)
          </label>
          <input
            id="gross-prize"
            type="text"
            inputMode="numeric"
            value={gross}
            onChange={(e) => setGross(e.target.value)}
            placeholder="예: 2000000000"
            className="mt-2 min-h-[44px] w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-base sm:text-sm"
          />
          {payout && (
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:max-w-md">
              <dt className="text-slate-500">세전 당첨금</dt>
              <dd className="text-right font-semibold tabular-nums">{won(payout.gross)}</dd>
              <dt className="text-slate-500">과세 대상 금액</dt>
              <dd className="text-right tabular-nums">{won(payout.taxBase)}</dd>
              <dt className="text-slate-500">기타소득세 (복권 당첨소득)</dt>
              <dd className="text-right tabular-nums">{won(payout.tax)}</dd>
              <dt className="text-slate-500">세후 실수령액</dt>
              <dd className="text-right font-bold text-blue-800 tabular-nums">{won(payout.net)}</dd>
              <dt className="text-slate-500">실효 세율</dt>
              <dd className="text-right tabular-nums">{(payout.effectiveTaxRate * 100).toFixed(2)}%</dd>
            </dl>
          )}
          <Note>
            당첨금 200만 원 이하는 비과세입니다. 초과분은 1게임 금액(1,000원)을 뺀 과세표준에 3억 원 이하 22%, 초과분 33%를 적용한 단순 추정이며, 실제 세금은 공제·원천징수 기준에 따라 달라질 수 있습니다.
          </Note>
        </div>
      </div>
    </Card>
  );
}
