'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  analyzeCooccurrence,
  analyzeCrowdDilution,
  analyzeRandomnessDiagnostics,
  analyzeStructuralDeep,
  comboFeatures,
  gridPosition,
  partnersOf,
  scoreAntiCrowd,
  type ComboFeatures,
  type CrowdGroup,
  type EraFilter,
} from '@/lib/lotto/deepAnalytics';
import { NUM_MAX, PICK_COUNT } from '@/lib/lotto/constants';
import type { Draw } from '@/lib/lotto/types';
import { useData } from './DataProvider';
import { Badge, BallRow, Card, InfoTooltip, Stat } from './ui';
import { termHelp } from '@/lib/manual/content';
import { CombinationDiagnosticCard, DilutionExplorerCard, OrderStatCard } from './NotebookPanels';

export type DeepView = 'structure' | 'randomness' | 'dilution';

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
const fmt = (v: number | null | undefined, digits = 2) => (v === null || v === undefined || Number.isNaN(v) ? '-' : v.toFixed(digits));

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-xs leading-relaxed text-slate-500">{children}</p>;
}

function ChartBox({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <h3 className="mb-2 text-sm font-semibold text-slate-700">{title}</h3>
      <div className="h-52 w-full">{children}</div>
      {note && <Note>{note}</Note>}
    </div>
  );
}

function distChart(dist: number[], label: (k: number) => string, color: string) {
  const total = dist.reduce((a, b) => a + b, 0) || 1;
  return dist.map((c, k) => ({ name: label(k), pct: +((c / total) * 100).toFixed(1), count: c, color }));
}

/* ------------------------------------------------------------------ 구조 심화 */

function StructureView({ draws }: { draws: Draw[] }) {
  const cooc = useMemo(() => analyzeCooccurrence(draws), [draws]);
  const s = useMemo(() => analyzeStructuralDeep(draws), [draws]);
  const [picked, setPicked] = useState<number | null>(null);
  const partners = useMemo(() => (picked ? partnersOf(cooc, picked) : null), [cooc, picked]);
  const significant = cooc.pairs.filter((p) => p.qValue < 0.05).length;

  const carryData = distChart(s.carryover.dist, (k) => `${k}개`, '#2563eb');
  const neighborData = distChart(s.neighbor.dist, (k) => `${k}개`, '#7c3aed');
  const primeData = distChart(s.primes.dist, (k) => `${k}개`, '#0ea5e9');
  const mult3Data = distChart(s.multiplesOf3.dist, (k) => `${k}개`, '#f59e0b');
  const recentCarry = s.carryover.recent;

  return (
    <div className="space-y-4">
      <Card title="동반 출현 · 향상도 (Lift)">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="분석 회차" value={cooc.draws.toLocaleString('ko-KR')} />
          <Stat label="FDR 5% 유의 쌍 (보정 후)" value={`${significant}쌍 / 990쌍`} hint="BH q값 < 0.05" />
          <Stat label="기대 동반 출현 (쌍당)" value={fmt(cooc.pairs[0]?.expected, 1)} hint="N·(6/45)·(5/44)" />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <PairTable title="향상도 Top 20 (함께 자주 나온 쌍)" rows={cooc.topLift} />
          <PairTable title="향상도 Bottom 20 (함께 드문 쌍)" rows={cooc.bottomLift} />
        </div>
        <div className="mt-4">
          <h4 className="mb-2 text-sm font-semibold">번호 선택 → 동반 출현 파트너</h4>
          <div className="flex flex-wrap gap-1">
            {Array.from({ length: NUM_MAX }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPicked(n)}
                className={`h-8 w-8 rounded-full text-xs font-semibold ${
                  picked === n ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          {partners && (
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <PartnerList title={`${picked}번과 가장 자주 나온 번호 Top 10`} rows={partners.mostFrequent} />
              <PartnerList title={`${picked}번과 가장 드물게 나온 번호 Bottom 10`} rows={partners.rarest} />
            </div>
          )}
        </div>
      </Card>

      <Card title="이월수 · 이웃수 · 수론 패턴">
        <div className="grid gap-4 md:grid-cols-2">
          <ChartBox
            title="이월수 분포 (직전 회차 번호가 다시 나온 개수)"
            note={`평균 ${fmt(s.carryover.mean)}개 · 무작위 기대치 ${fmt(s.carryover.expectedMean, 1)}개 (6×6/45)`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={carryData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="pct" name="비율" fill="#2563eb" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox
            title="이웃수 분포 (직전 번호의 ±1 인접 번호, 이월수 제외)"
            note={`평균 ${fmt(s.neighbor.mean)}개`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={neighborData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="pct" name="비율" fill="#7c3aed" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox title="소수 개수 분포" note={`평균 ${fmt(s.primes.mean)}개 (소수는 14개 중 6개를 고르는 확률 기준)`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={primeData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="pct" name="비율" fill="#0ea5e9" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox title="3의 배수 개수 분포" note={`평균 ${fmt(s.multiplesOf3.mean)}개`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mult3Data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="pct" name="비율" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Stat label="Span (최대−최소) 평균 · σ" value={`${fmt(s.span.mean, 1)} · ${fmt(s.span.std, 1)}`} />
          <Stat label="끝수 합 평균 · σ" value={`${fmt(s.endingSum.mean, 1)} · ${fmt(s.endingSum.std, 1)}`} hint="각 번호의 일의 자리 합" />
        </div>
        {recentCarry.length > 0 && (
          <p className="mt-3 text-xs text-slate-600">
            최근 {recentCarry.length}회차 이월수:{' '}
            {recentCarry.map((r) => `${r.round}회 ${r.count}개`).join(' · ')}
          </p>
        )}
      </Card>

      <Card title="7×7 복권 용지 공간 패턴">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h4 className="mb-2 text-sm font-semibold">출현 밀도 히트맵 (번호 1~45 · 전체 출현 대비 비율)</h4>
            <Heatmap grid={s.geometry.grid} />
            <Note>46~49 자리는 번호가 없어 비어 있습니다. 진한 칸일수록 자주 나온 번호입니다.</Note>
          </div>
          <div className="space-y-3 text-sm">
            <Stat
              label="가장자리(외곽) 출현 비율"
              value={pct(s.geometry.outerShare)}
              hint={`무작위 기대치 ${pct(s.geometry.expectedOuterShare)} (가장자리 번호 20개 / 45)`}
            />
            <div>
              <p className="mb-1 font-semibold text-slate-700">행별 출현 비율</p>
              <p className="text-xs text-slate-600">{s.geometry.rowShare.map((v, r) => `${r + 1}행 ${pct(v)}`).join(' · ')}</p>
            </div>
            <div>
              <p className="mb-1 font-semibold text-slate-700">열별 출현 비율</p>
              <p className="text-xs text-slate-600">{s.geometry.colShare.map((v, c) => `${c + 1}열 ${pct(v)}`).join(' · ')}</p>
            </div>
            <div>
              <p className="mb-1 font-semibold text-slate-700">회차마다 같은 행에 몰린 최대 개수</p>
              <p className="text-xs text-slate-600">
                {s.geometry.maxRowConcentration
                  .map((c, k) => (c > 0 ? `${k}개: ${c}회차` : null))
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function PairTable({ title, rows }: { title: string; rows: { a: number; b: number; observed: number; expected: number; lift: number; pValue: number; qValue: number }[] }) {
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold">{title}</h4>
      <p className="mb-1 text-xs text-slate-500 md:hidden">← 표를 좌우로 밀어 전체 내용을 확인하세요</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] text-left text-xs">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-1 pr-2">쌍</th>
              <th className="py-1 pr-2">실제</th>
              <th className="py-1 pr-2">기대</th>
              <th className="py-1 pr-2">향상도</th>
              <th className="py-1 pr-2">p</th>
              <th className="py-1 pr-2">q</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.a}-${r.b}`} className="border-b border-slate-100">
                <td className="py-1 pr-2 font-semibold">
                  {r.a}–{r.b}
                </td>
                <td className="py-1 pr-2">{r.observed}</td>
                <td className="py-1 pr-2">{fmt(r.expected, 1)}</td>
                <td className="py-1 pr-2">{fmt(r.lift)}</td>
                <td className="py-1 pr-2">{fmt(r.pValue, 4)}</td>
                <td className="py-1 pr-2">{fmt(r.qValue, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PartnerList({ title, rows }: { title: string; rows: { number: number; observed: number; lift: number; qValue: number }[] }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold text-slate-700">{title}</p>
      <ul className="space-y-1 text-xs">
        {rows.map((r) => (
          <li key={r.number} className="flex items-center gap-2">
            <BallRow numbers={[r.number]} size="sm" />
            <span className="text-slate-600">
              {r.observed}회 · 향상도 {fmt(r.lift)} · q {fmt(r.qValue, 3)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Heatmap({ grid }: { grid: number[][] }) {
  const max = Math.max(...grid.flat(), 1e-9);
  return (
    <div className="grid grid-cols-7 gap-1">
      {grid.flatMap((row, r) =>
        row.map((share, c) => {
          const n = r * 7 + c + 1;
          if (n > NUM_MAX) return <div key={`${r}-${c}`} className="aspect-square rounded bg-transparent" />;
          const alpha = Math.max(0.08, share / max);
          return (
            <div
              key={`${r}-${c}`}
              title={`${n}번 · ${pct(share, 2)}`}
              className="flex aspect-square flex-col items-center justify-center rounded text-[10px] font-semibold"
              style={{ background: `rgba(37, 99, 235, ${alpha.toFixed(3)})`, color: alpha > 0.55 ? '#fff' : '#0f172a' }}
            >
              <span>{n}</span>
              <span className="font-normal">{pct(share, 1)}</span>
            </div>
          );
        }),
      )}
    </div>
  );
}

/* ------------------------------------------------------------ 무작위성 검정 */

function RandomnessView({ draws }: { draws: Draw[] }) {
  const r = useMemo(() => analyzeRandomnessDiagnostics(draws), [draws]);
  const rare = r.waiting.rows.filter((row) => row.grade !== '정상').slice(0, 15);
  const seriesEntries = [
    { key: 'sum', label: '회차별 총합', diag: r.series.sum },
    { key: 'odd', label: '홀수 개수', diag: r.series.odd },
    { key: 'high', label: '고번호(23 이상) 개수', diag: r.series.high },
  ] as const;

  return (
    <div className="space-y-4">
      <OrderStatCard draws={draws} />
      <Card
        title={
          <>
            카이제곱 적합도 검정 (번호 1~45 출현 빈도)
            <InfoTooltip title="카이제곱(χ²) 무작위성 검정" text={termHelp('카이제곱(χ²) 무작위성 검정')} />
            <InfoTooltip title="p-value (p값)" text={termHelp('p-value (p값)')} />
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="χ²" value={fmt(r.chiSquare.statistic, 2)} />
          <Stat label="자유도 (df)" value={String(r.chiSquare.df)} />
          <Stat label="p-value" value={r.chiSquare.pValue < 0.001 ? '< 0.001' : fmt(r.chiSquare.pValue, 4)} />
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs text-slate-500">판정</p>
            <Badge tone={r.chiSquare.pValue >= 0.05 ? 'green' : 'red'}>{r.chiSquare.pValue >= 0.05 ? '정상 변동' : '편향 의심'}</Badge>
          </div>
        </div>
        <Note>{r.chiSquare.verdict}</Note>
      </Card>

      <Card title="미출현 주기 · 기하 분포 생존 확률">
        <p className="text-sm text-slate-700">
          각 번호가 매 회차 6/45 확률로 나온다고 보면, 현재 미출현 기간 g 회차가 지날 확률은 (1 − 6/45)<sup>g</sup> 입니다.
          생존 확률이 5% 이하면 <b>희귀(상위 5%)</b>, 15% 이하면 <b>주의(상위 15%)</b> 로 표시합니다.
        </p>
        <p className="mt-3 mb-1 text-xs text-slate-500 md:hidden">← 표를 좌우로 밀어 전체 내용을 확인하세요</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[360px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-3">번호</th>
                <th className="py-2 pr-3">미출현 회차</th>
                <th className="py-2 pr-3">생존 확률</th>
                <th className="py-2 pr-3">등급</th>
              </tr>
            </thead>
            <tbody>
              {rare.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-xs text-slate-500">
                    현재 희귀·주의 등급 번호가 없습니다.
                  </td>
                </tr>
              ) : (
                rare.map((row) => (
                  <tr key={row.number} className="border-b border-slate-100">
                    <td className="py-2 pr-3">
                      <BallRow numbers={[row.number]} size="sm" />
                    </td>
                    <td className="py-2 pr-3">{row.gap}회</td>
                    <td className="py-2 pr-3">{pct(row.survival, 2)}</td>
                    <td className="py-2 pr-3">
                      <Badge tone={row.grade.startsWith('희귀') ? 'red' : 'amber'}>{row.grade}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="시계열 자기상관 (ACF) · Wald-Wolfowitz 런 검정">
        <div className="grid gap-4 md:grid-cols-3">
          {seriesEntries.map((entry) => (
            <div key={entry.key} className="space-y-2">
              <ChartBox title={`${entry.label} · Lag 1~10`} note={`점선은 95% 신뢰 경계 ±${fmt(entry.diag.acf[0]?.bound ?? 0, 3)}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={entry.diag.acf.map((p) => ({ name: `L${p.lag}`, r: +p.r.toFixed(3) }))}
                    margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={36} domain={[-1, 1]} />
                    <Tooltip />
                    <ReferenceLine y={entry.diag.acf[0]?.bound} stroke="#e11d48" strokeDasharray="4 4" />
                    <ReferenceLine y={-(entry.diag.acf[0]?.bound ?? 0)} stroke="#e11d48" strokeDasharray="4 4" />
                    <Bar dataKey="r" name="자기상관" fill="#64748b" />
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
              <p className="text-xs text-slate-700">
                런 검정: 런 {entry.diag.runs.runs}개 (기대 {fmt(entry.diag.runs.expectedRuns, 1)}) · z {fmt(entry.diag.runs.z)} ·{' '}
                p {entry.diag.runs.pValue < 0.001 ? '< 0.001' : fmt(entry.diag.runs.pValue, 3)}
              </p>
            </div>
          ))}
        </div>
        <Note>
          자기상관이 신뢰 경계 안에 있으면 회차 사이에 의미 있는 순서 의존성이 없다고 봅니다. 런 검정은 중앙값 위·아래의 연속 구간 수를 봅니다.
          여러 검정을 동시에 보면 우연히 낮은 p값이 나올 수 있으므로, 결과는 참고용입니다.
        </Note>
      </Card>

      <Card title="다중 검정 해석 가이드">
        <p className="text-sm text-slate-700">
          동반 출현 990쌍을 동시에 검정하면 우연히 유의해 보이는 쌍이 많이 나옵니다. 그래서 Benjamini-Hochberg 방식으로 <b>FDR(거짓 발견율)</b> 을
          보정한 q값을 함께 보여줍니다. q &lt; 0.05 는 "유의한 쌍 중 5% 이하만 우연일 것으로 기대됨"을 뜻합니다. 이 분석은 과거 패턴을 설명할 뿐
          다음 회차 당첨을 예측하지 않습니다.
        </p>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------- 당첨금 희석 · 자동·수동 */

const FEATURE_LABEL: { key: keyof ComboFeatures; label: string }[] = [
  { key: 'birthday', label: '1~31 생일 번호 개수' },
  { key: 'odd', label: '홀수 개수' },
  { key: 'sum', label: '합계' },
  { key: 'ac', label: 'AC값' },
  { key: 'consecutive', label: '연번 쌍 수' },
  { key: 'fives', label: '5의 배수 개수' },
  { key: 'lineMax', label: '용지 같은 행·열 최대 개수' },
];

function FeatureCompare({ columns }: { columns: { title: string; group: CrowdGroup }[] }) {
  return (
    <div>
      <p className="mb-1 text-xs text-slate-500 md:hidden">← 표를 좌우로 밀어 전체 내용을 확인하세요</p>
      <div className="overflow-x-auto">
      <table className="w-full min-w-[360px] text-left text-xs">
        <thead className="border-b border-slate-200 text-slate-500">
          <tr>
            <th className="py-1 pr-2">특성 (평균)</th>
            {columns.map((c) => (
              <th key={c.title} className="py-1 pr-2">
                {c.title} <span className="font-normal">({c.group.count}회)</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FEATURE_LABEL.map((f) => (
            <tr key={f.key} className="border-b border-slate-100">
              <td className="py-1 pr-2">{f.label}</td>
              {columns.map((c) => (
                <td key={c.title} className="py-1 pr-2">
                  {c.group.avgFeatures ? fmt(c.group.avgFeatures[f.key], f.key === 'sum' ? 1 : 2) : '-'}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className="py-1 pr-2">평균 편중 지수 (3등)</td>
            {columns.map((c) => (
              <td key={c.title} className="py-1 pr-2">
                {fmt(c.group.avgCrowdIndex3rd, 3)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  );
}

function DilutionView({ draws }: { draws: Draw[] }) {
  const [era, setEra] = useState<EraFilter>('all');
  const crowd = useMemo(() => analyzeCrowdDilution(draws, era), [draws, era]);
  const { latestRound } = useData();
  const latestNumbers = draws.length ? draws[draws.length - 1].numbers : [];
  const [inputs, setInputs] = useState<string[]>(['', '', '', '', '', '']);
  const [tested, setTested] = useState<ReturnType<typeof scoreAntiCrowd> | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const series = crowd.rows
    .filter((row) => row.crowdIndex3rd !== null)
    .map((row) => ({ round: row.round, index: +(row.crowdIndex3rd as number).toFixed(3) }));

  function runTest() {
    const nums = inputs.map((v) => Number(v));
    if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > NUM_MAX)) {
      setTestError('1~45 사이의 정수 6개를 입력하세요.');
      setTested(null);
      return;
    }
    if (new Set(nums).size !== PICK_COUNT) {
      setTestError('서로 다른 번호 6개를 입력하세요.');
      setTested(null);
      return;
    }
    setTestError(null);
    setTested(scoreAntiCrowd(nums, latestNumbers));
  }

  return (
    <div className="space-y-4">
      <Card title="분석 시기 (제도 구간)">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'all', label: '전체' },
              { key: 'since88', label: '88회~ (1,000원 시대)' },
              { key: 'since401', label: '401회~ (4등 고정 시대)' },
            ] as { key: EraFilter; label: string }[]
          ).map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setEra(o.key)}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                era === o.key ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          1~87회차는 게임당 2,000원, 88회차부터 1,000원입니다. 편중 지수는 가격을 반영해 계산합니다. 1등 당첨자가 0명인 이월 회차는 제외합니다.
        </p>
      </Card>

      <Card
        title={
          <>
            편중 지수 추이 (3등 실제 ÷ 기대)
            <InfoTooltip title="Crowd Index (편중 지수)" text={termHelp('Crowd Index (편중 지수)')} />
          </>
        }
      >
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="round" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} width={40} />
              <Tooltip />
              <ReferenceLine y={1} stroke="#64748b" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="index" name="3등 편중 지수" stroke="#2563eb" dot={false} strokeWidth={1.5} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <Note>지수가 1보다 크면 기대보다 많이 당첨되었다는 뜻입니다. 그만큼 당첨금이 나뉠 가능성이 높았다는 참고 지표입니다.</Note>
      </Card>

      <Card title="인기 편중 회차 vs 희소 고액 회차">
        <FeatureCompare
          columns={[
            { title: '인기 편중(상위)', group: crowd.crowded },
            { title: '희소 고액(하위)', group: crowd.rare },
          ]}
        />
        <Note>상위 회차는 편중 지수가 가장 높은 회차이고, 하위 회차는 가장 낮은 회차입니다. 조합 특성 차이는 참고용입니다.</Note>
      </Card>

      <Card title="자동·수동 1등 배출 교차 분석">
        {!crowd.manual.available ? (
          <p className="text-sm text-slate-700">
            아직 1등 배출 방식(자동·수동·반자동) 데이터가 없습니다. 로컬에서{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">npm run enrich:wintypes</code> 를 실행하면 동행복권 상세 페이지에서 모아 채웁니다.
          </p>
        ) : (
          <>
            <p className="mb-3 text-xs text-slate-600">
              배출 방식 데이터가 있는 회차 {crowd.manual.withData.toLocaleString('ko-KR')}개 기준. 수동 비율 ≥ 50% 회차와 자동 비율 ≥ 50% 회차를 비교합니다.
            </p>
            <FeatureCompare
              columns={[
                { title: '수동 편중', group: crowd.manual.manualHeavy },
                { title: '자동 편중', group: crowd.manual.autoHeavy },
              ]}
            />
          </>
        )}
      </Card>

      <Card title="내 조합 희석 위험 진단기">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {inputs.map((v, i) => (
              <input
                key={i}
                type="number" inputMode="numeric"
                min={1}
                max={45}
                value={v}
                onChange={(e) => setInputs((arr) => arr.map((x, j) => (j === i ? e.target.value : x)))}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm"
                aria-label={`번호 ${i + 1}`}
              />
            ))}
            <button
              type="button"
              onClick={runTest}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white"
            >
              진단하기
            </button>
          </div>
          {testError && <p className="text-sm font-semibold text-rose-600">{testError}</p>}
          {tested && (
            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xl font-bold">{tested.score}점</span>
                <Badge tone={tested.grade === '희소 우수' ? 'green' : tested.grade === '보통' ? 'slate' : 'red'}>{tested.grade}</Badge>
                <span className="text-xs text-slate-500">
                  AC {comboFeatures(inputs.map(Number)).ac} · 연번 {comboFeatures(inputs.map(Number)).consecutive}쌍
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {tested.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          <Note>
            최신 회차 {latestRound}회 기준으로 직전 회차 중복도 확인합니다. 점수가 높을수록 많은 사람과 겹칠 가능성이 낮습니다. 당첨 확률을 바꾸지는 않습니다.
          </Note>
        </div>
      </Card>
      <DilutionExplorerCard draws={draws} />
      <CombinationDiagnosticCard draws={draws} />
    </div>
  );
}

/* ------------------------------------------------------------ 진입점 */

export function DeepPanels({ view }: { view: DeepView }) {
  const { draws } = useData();
  if (draws.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">분석할 회차 데이터가 없습니다.</p>;
  }
  if (view === 'structure') return <StructureView draws={draws} />;
  if (view === 'randomness') return <RandomnessView draws={draws} />;
  return <DilutionView draws={draws} />;
}
