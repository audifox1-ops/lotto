'use client';

import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { computeWelchTTest, runBacktest, type BacktestReport } from '@/lib/lotto/validation';
import { errorMessage, useData } from './DataProvider';
import { Badge, Button, Card, ErrorText, InfoTooltip, SectionHeader, Stat } from './ui';
import { termHelp } from '@/lib/manual/content';

const K_OPTIONS = [30, 50, 100] as const;
const GAME_OPTIONS = [10, 20, 50] as const;

const SERIES_COLORS: Record<string, string> = {
  A: '#2563eb',
  B: '#7c3aed',
  C: '#10b981',
  D: '#f59e0b',
  무작위: '#94a3b8',
};

function pct(n: number, total: number): string {
  return total ? `${((n / total) * 100).toFixed(1)}%` : '-';
}

const THEORY_AVG_MATCHES = (6 * 6) / 45;

/** 6개를 고른 1게임이 정확히 k개 맞출 확률 (초기하분포) */
function exactMatchProbability(k: number): number {
  const comb = (n: number, r: number) => {
    if (r < 0 || r > n) return 0;
    let c = 1;
    for (let i = 1; i <= r; i++) c = (c * (n - r + i)) / i;
    return c;
  };
  return (comb(6, k) * comb(39, 6 - k)) / comb(45, 6);
}

const THEORY_P3_PLUS = [3, 4, 5, 6].reduce((sum, k) => sum + exactMatchProbability(k), 0);

export function Lab() {
  const { draws } = useData();
  const [K, setK] = useState<(typeof K_OPTIONS)[number]>(30);
  const [gamesPerTarget, setGamesPerTarget] = useState<(typeof GAME_OPTIONS)[number]>(20);
  const [report, setReport] = useState<BacktestReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onRun() {
    setBusy(true);
    setError(null);
    // 계산이 무거우므로 버튼 상태가 먼저 그려지도록 한 틱 뒤에 실행한다.
    setTimeout(() => {
      try {
        setReport(runBacktest(draws, K, gamesPerTarget));
      } catch (e) {
        setReport(null);
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    }, 20);
  }

  const random = report?.modes.find((m) => m.label === '무작위') ?? null;
  const chartData = report
    ? Array.from({ length: 7 }, (_, k) => {
        const row: Record<string, number | string> = { name: `${k}개` };
        for (const m of report.modes) {
          const total = m.bestMatchDist.reduce((a, b) => a + b, 0);
          row[m.label] = total ? Number(((m.bestMatchDist[k] / total) * 100).toFixed(1)) : 0;
        }
        return row;
      })
    : [];

  return (
    <div className="space-y-4">
      <SectionHeader
        title="알고리즘 검증"
        description="추천 방식이 과거에 무작위 번호보다 나았는지, 미래 데이터를 엿보지 않는 방식으로 확인합니다."
      />

      <Card
        title={
          <>
            전진 분석 백테스팅 (Walk-forward)
            <InfoTooltip title="Walk-Forward 백테스팅" text={termHelp('Walk-Forward 백테스팅')} />
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <p className="mb-1 text-sm font-semibold text-slate-700">최근 K회차 검증</p>
            <div className="flex gap-1">
              {K_OPTIONS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setK(k)}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                    K === k ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  K = {k}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold text-slate-700">회차당 게임 수</p>
            <select
              className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
              value={gamesPerTarget}
              onChange={(e) => setGamesPerTarget(Number(e.target.value) as (typeof GAME_OPTIONS)[number])}
            >
              {GAME_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}게임
                </option>
              ))}
            </select>
          </div>
          <Button variant="primary" onClick={onRun} disabled={busy || draws.length < 60}>
            {busy ? '검증 중…' : '백테스트 실행'}
          </Button>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          각 회차를 예측할 때 그보다 앞선 회차만 사용합니다 (미래 데이터 누수 없음). 같은 개수의 완전 무작위 조합과 비교합니다.
        </p>
        {draws.length < 60 && <p className="mt-2 text-xs text-amber-700">검증에는 최소 60회차 이상의 데이터가 필요합니다.</p>}
        {error && <div className="mt-2"><ErrorText>{error}</ErrorText></div>}
      </Card>

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="검증 대상"
              value={`${report.lastTargetRound - report.firstTargetRound + 1}회`}
              hint={`${report.firstTargetRound}회 ~ ${report.lastTargetRound}회 · 대상 ${report.targets}회`}
            />
            <Stat label="회차당 게임 수" value={`${report.gamesPerTarget}`} hint="모드별 동일" />
            <Stat
              label="미래 데이터 누수"
              value={report.leakageFree ? '없음' : '발견됨'}
              hint="학습 데이터는 항상 대상 회차보다 앞선 회차만 사용"
            />
            <Stat
              label="마르코프 무결성"
              value={report.markov.ok ? '통과' : '실패'}
              hint={`행 합 최대 오차 ${report.markov.rowSumMaxError.toExponential(1)} · 0 확률 셀 ${report.markov.zeroCells}개`}
            />
          </div>

          <Card title="모드별 채점 결과">
            <p className="mb-1 text-xs text-slate-500 md:hidden">← 표를 좌우로 밀어 전체 내용을 확인하세요</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">모드</th>
                    <th className="py-2 pr-3">게임 수</th>
                    <th className="py-2 pr-3">1등</th>
                    <th className="py-2 pr-3">2등</th>
                    <th className="py-2 pr-3">3등</th>
                    <th className="py-2 pr-3">4등</th>
                    <th className="py-2 pr-3">5등</th>
                    <th className="py-2 pr-3">평균 적중 번호</th>
                    <th className="py-2 pr-3">조건 완화 비율</th>
                    <th className="py-2 pr-3">엔트로피</th>
                  </tr>
                </thead>
                <tbody>
                  {report.modes.map((m) => {
                    const wins = m.rankCounts.slice(1).reduce((a, b) => a + b, 0);
                    return (
                      <tr key={m.label} className="border-b border-slate-100">
                        <td className="py-2 pr-3 font-semibold">
                          <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: SERIES_COLORS[m.label] }} />
                          {m.label === '무작위' ? '무작위 기준선' : `모드 ${m.label}`}
                        </td>
                        <td className="py-2 pr-3">{m.games.toLocaleString('ko-KR')}</td>
                        <td className="py-2 pr-3">{m.rankCounts[1]}</td>
                        <td className="py-2 pr-3">{m.rankCounts[2]}</td>
                        <td className="py-2 pr-3">{m.rankCounts[3]}</td>
                        <td className="py-2 pr-3">{m.rankCounts[4]}</td>
                        <td className="py-2 pr-3">{m.rankCounts[5]}</td>
                        <td className="py-2 pr-3">
                          {m.avgMatches.toFixed(3)}
                          {random && m.label !== '무작위' && (
                            <span className={`ml-1 text-xs ${m.avgMatches - random.avgMatches >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              ({m.avgMatches - random.avgMatches >= 0 ? '+' : ''}
                              {(m.avgMatches - random.avgMatches).toFixed(3)})
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{m.label === '무작위' ? '-' : `${m.relaxedRate.toFixed(1)}%`}</td>
                        <td className="py-2 pr-3">{m.entropy.toFixed(4)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              5등 이상(3개 이상 적중) 건수 비율: {report.modes.map((m) => `${m.label === '무작위' ? '무작위' : m.label} ${pct(m.rankCounts.slice(1).reduce((a, b) => a + b, 0), m.games)}`).join(' · ')}
            </p>
          </Card>

          <Card title="이론 기준선 · Welch 검정 (무작위 대조군 대비)">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Stat label="이론 평균 적중 번호 (6×6/45)" value={THEORY_AVG_MATCHES.toFixed(2)} hint="균등 무작위 1게임의 기대값" />
              <Stat label="이론 3개 이상 적중 확률" value={`${(THEORY_P3_PLUS * 100).toFixed(3)}%`} hint="초기하분포로 정확히 계산" />
              <Stat label="이론 엔트로피 (정규화)" value="1.0000" hint="균등 분포일 때의 최댓값" />
            </div>
            {random && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">모드</th>
                      <th className="py-2 pr-3">표본 수</th>
                      <th className="py-2 pr-3">평균 차 (모드 − 무작위)</th>
                      <th className="py-2 pr-3">t</th>
                      <th className="py-2 pr-3">자유도</th>
                      <th className="py-2 pr-3">p-value (양측)</th>
                      <th className="py-2 pr-3">판정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.modes
                      .filter((m) => m.label !== '무작위')
                      .map((m) => {
                        const ok = (m.matchSamples?.length ?? 0) >= 2 && (random.matchSamples?.length ?? 0) >= 2;
                        const w = ok ? computeWelchTTest(m.matchSamples!, random.matchSamples!) : null;
                        return (
                          <tr key={m.label} className="border-b border-slate-100 tabular-nums">
                            <td className="py-2 pr-3 font-semibold">모드 {m.label}</td>
                            <td className="py-2 pr-3">{(m.matchSamples?.length ?? 0).toLocaleString('ko-KR')}</td>
                            <td className="py-2 pr-3">{w ? (w.diff >= 0 ? '+' : '') + w.diff.toFixed(4) : '-'}</td>
                            <td className="py-2 pr-3">{w ? w.t.toFixed(2) : '-'}</td>
                            <td className="py-2 pr-3">{w ? w.df.toFixed(1) : '-'}</td>
                            <td className="py-2 pr-3">{w ? (w.pValue < 0.0001 ? '< 0.0001' : w.pValue.toFixed(4)) : '-'}</td>
                            <td className="py-2 pr-3">
                              {w ? (
                                <Badge tone={w.significant ? 'amber' : 'slate'}>{w.significant ? '무작위와 차이 있음 (p<0.05)' : '무작위와 차이 없음'}</Badge>
                              ) : (
                                <span className="text-slate-500">표본 부족</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Welch 검정은 분산이 다른 두 표본의 평균 차이를 봅니다. 모드를 여러 개 동시에 비교하므로 p 값은 참고용이며 다중 비교 보정은 하지 않았습니다.
              p 값이 0.05 보다 크다는 것은 “차이가 없다”는 증명이 아니라 “이 표본으로는 차이를 확인하지 못했다”는 뜻입니다.
            </p>
          </Card>

          <Card title="회차별 최고 적중 개수 분포 (%)">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={36} />
                  <Tooltip />
                  <Legend />
                  {report.modes.map((m) => (
                    <Bar key={m.label} dataKey={m.label} name={m.label === '무작위' ? '무작위' : `모드 ${m.label}`} fill={SERIES_COLORS[m.label]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              각 회차에서 생성한 게임 중 가장 많이 맞은 개수의 분포입니다. 모드가 무작위 기준선과 크게 다르지 않다면 과거 데이터에 예측력이 있다는 근거는 약합니다.
            </p>
          </Card>

          <Card title="해석 가이드">
            <div className="space-y-2 text-sm text-slate-700">
              <p>
                <Badge tone="blue">핵심</Badge> 로또는 매 회차 독립 무작위 추첨입니다. 이 검증은 “과거 패턴이 미래를 예측하는가”를 확인하는 장치이며, 대부분의 경우 무작위 기준선과 큰 차이가 없습니다.
              </p>
              <p>
                <Badge tone="amber">엔트로피</Badge> 생성된 번호가 얼마나 고르게 분산되었는지 나타냅니다 (0~1). 1에 가까울수록 특정 번호에 치우치지 않았습니다.
              </p>
              <p>
                <Badge tone="slate">완화 비율</Badge> max_iter 안에서 조건을 만족하지 못해 필터를 완화한 게임의 비율입니다. 높으면 조건이 과도하게 엄격하다는 뜻입니다.
              </p>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
