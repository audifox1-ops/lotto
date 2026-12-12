'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  absentInRecent,
  acCounts,
  birthdayShare,
  consecutiveCounts,
  dilutionStats,
  frequency,
  gapSinceLast,
  lastDigitCounts,
  lowCounts,
  oddCounts,
  NUMBERS,
  rankNumbers,
  sameLastDigitRatio,
  summarize,
  sumStats,
} from '@/lib/lotto/analytics';
import { ballColor, LONG_ABSENCE } from '@/lib/lotto/constants';
import { useData } from './DataProvider';
import { DeepPanels, type DeepView } from './DeepPanels';
import { Badge, BallRow, Card, InfoTooltip, SectionHeader, Stat } from './ui';
import { termHelp } from '@/lib/manual/content';

type RangeKey = 'all' | '100' | '50' | '20';
const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: '100', label: '최근 100회' },
  { key: '50', label: '최근 50회' },
  { key: '20', label: '최근 20회' },
];

const pad = (n: number) => String(n).padStart(2, '0');

function ChartBox({ title, children, note }: { title: ReactNode; children: ReactNode; note?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <h3 className="mb-2 text-sm font-semibold text-slate-700">{title}</h3>
      <div className="h-56 w-full">{children}</div>
      {note && <p className="mt-2 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

function BasicDashboard() {
  const { draws } = useData();
  const [range, setRange] = useState<RangeKey>('all');
  const [withBonus, setWithBonus] = useState(false);
  const [recentN, setRecentN] = useState(15);
  const [topN, setTopN] = useState(10);

  const subset = useMemo(() => {
    const n = range === 'all' ? draws.length : Number(range);
    return draws.slice(-n);
  }, [draws, range]);

  const summary = useMemo(() => summarize(subset), [subset]);
  const freq = useMemo(() => frequency(subset, withBonus), [subset, withBonus]);
  const gap = useMemo(() => gapSinceLast(subset, withBonus), [subset, withBonus]);
  const stats = useMemo(() => sumStats(subset), [subset]);
  const absent = useMemo(() => new Set(absentInRecent(subset, recentN, withBonus)), [subset, recentN, withBonus]);
  const odd = useMemo(() => oddCounts(subset), [subset]);
  const low = useMemo(() => lowCounts(subset), [subset]);
  const ac = useMemo(() => acCounts(subset), [subset]);
  const digits = useMemo(() => lastDigitCounts(subset), [subset]);
  const cons = useMemo(() => consecutiveCounts(subset), [subset]);
  const dilution = useMemo(() => dilutionStats(subset), [subset]);
  const birthday = useMemo(() => birthdayShare(subset), [subset]);

  const freqData = NUMBERS.map((n) => ({ name: pad(n), count: freq[n - 1], fill: ballColor(n) }));
  const gapData = NUMBERS.map((n) => ({
    name: pad(n),
    gap: gap[n - 1],
    fill: absent.has(n) ? '#e11d48' : '#64748b',
  }));

  const sumBins = useMemo(() => {
    if (stats.values.length === 0) return [];
    const width = 10;
    const min = Math.floor(Math.min(...stats.values) / width) * width;
    const max = Math.floor(Math.max(...stats.values) / width) * width;
    const bins: { name: string; count: number; fill: string }[] = [];
    for (let lo = min; lo <= max; lo += width) {
      const mid = lo + width / 2;
      const count = stats.values.filter((v) => v >= lo && v < lo + width).length;
      const inBand = mid >= stats.lower && mid <= stats.upper;
      bins.push({ name: `${lo}`, count, fill: inBand ? '#22c55e' : '#94a3b8' });
    }
    return bins;
  }, [stats]);

  const total = subset.length || 1;
  const oddData = odd.map((c, k) => ({ name: `홀${k}:짝${6 - k}`, pct: +((c / total) * 100).toFixed(1) }));
  const lowData = low.map((c, k) => ({ name: `저${k}:고${6 - k}`, pct: +((c / total) * 100).toFixed(1) }));
  const acData = ac.map((c, k) => ({ name: String(k), count: c }));
  const digitData = digits.map((c, k) => ({ name: String(k), count: c }));
  const consData = [
    { name: '0쌍', pct: +((cons[0] / total) * 100).toFixed(1) },
    { name: '1쌍', pct: +((cons[1] / total) * 100).toFixed(1) },
    { name: '2쌍 이상', pct: +((cons[2] / total) * 100).toFixed(1) },
  ];

  const longAbsent = rankNumbers(gap, 'desc', 10);
  const recentAbsent = [...absent].sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      <Card title="분석 범위">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                  range === r.key ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withBonus} onChange={(e) => setWithBonus(e.target.checked)} />
            보너스 번호 포함 집계
          </label>
          <label className="flex items-center gap-2 text-sm">
            최근 N회차
            <input
              type="number" inputMode="numeric"
              min={1}
              max={200}
              value={recentN}
              onChange={(e) => setRecentN(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Top/Bottom N
            <input
              type="number" inputMode="numeric"
              min={1}
              max={45}
              value={topN}
              onChange={(e) => setTopN(Math.max(1, Math.min(45, Number(e.target.value) || 1)))}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          분석 대상 {summary.draws.toLocaleString('ko-KR')}회차 (최신 {summary.latestRound ?? '-'}회)
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="분석 회차 수" value={summary.draws.toLocaleString('ko-KR')} />
        <Stat label="최신 회차" value={summary.latestRound ?? '-'} />
        <Stat label="합계 평균 μ" value={stats.mean.toFixed(1)} />
        <Stat label="합계 표준편차 σ" value={stats.std.toFixed(1)} />
        <Stat label="AC 평균" value={summary.acMean.toFixed(2)} hint="AC = 쌍 차이 고유값 − 5" />
      </div>

      <Card title="출현 빈도">
        <ChartBox title="번호별 출현 횟수">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={freqData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} interval="preserveStartEnd" minTickGap={6} />
              <YAxis tick={{ fontSize: 10 }} width={32} />
              <Tooltip />
              <Bar dataKey="count" name="출현 횟수">
                {freqData.map((d) => (
                  <Cell key={d.name} fill={d.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <h4 className="mb-2 text-sm font-semibold">최다 출현 Top {topN}</h4>
            <BallRow numbers={rankNumbers(freq, 'desc', topN).map((r) => r.number)} size="sm" />
          </div>
          <div>
            <h4 className="mb-2 text-sm font-semibold">최소 출현 Bottom {topN}</h4>
            <BallRow numbers={rankNumbers(freq, 'asc', topN).map((r) => r.number)} size="sm" />
          </div>
        </div>
      </Card>

      <Card title="미출현 주기 (Cold Numbers)">
        <ChartBox title={`번호별 현재 미출현 회차 수 (빨강: 최근 ${recentN}회차 미출현)`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={gapData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} />
              <YAxis tick={{ fontSize: 10 }} width={32} />
              <Tooltip />
              <Bar dataKey="gap" name="미출현 회차">
                {gapData.map((d) => (
                  <Cell key={d.name} fill={d.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
        <div className="mt-3 text-sm text-slate-700">
          최근 {recentN}회차 미출현 번호{' '}
          <span className="font-semibold">{recentAbsent.length}개</span>
          {recentAbsent.length > 0 && <span className="ml-2"><BallRow numbers={recentAbsent} size="sm" /></span>}
        </div>
        <div className="mt-4">
          <h4 className="mb-2 text-sm font-semibold">
            장기 미출현 (마지막 출현 이후 {LONG_ABSENCE}회 이상 · 상위 10개)
          </h4>
          <div className="flex flex-wrap gap-2">
            {longAbsent.map((r) => (
              <div key={r.number} className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-center">
                <BallRow numbers={[r.number]} size="sm" />
                <p className="mt-1 text-xs text-slate-600">{r.value}회 미출현</p>
                {r.value >= LONG_ABSENCE && <Badge tone="red">장기</Badge>}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card title="조합 패턴">
        <div className="grid gap-4 md:grid-cols-2">
          <ChartBox title="홀짝 비율 분포 (%)">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={oddData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="pct" name="비율(%)" fill="#2563eb" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox title="고저 비율 분포 (%) · 저번호 1~22">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lowData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="pct" name="비율(%)" fill="#7c3aed" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox
            title="6개 번호 합계 분포 (녹색: μ±σ 구간)"
            note={`μ=${stats.mean.toFixed(1)}, σ=${stats.std.toFixed(1)}, 10~90분위 ${Math.round(stats.p10)}~${Math.round(stats.p90)}, μ±σ 포함 ${stats.withinRatio.toFixed(1)}%`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sumBins} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="count" name="회차 수">
                  {sumBins.map((d) => (
                    <Cell key={d.name} fill={d.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox title="연번 쌍 개수 분포 (%)">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={consData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="pct" name="비율(%)" fill="#0ea5e9" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox
            title="끝수(일의 자리) 출현 횟수"
            note={`같은 끝수가 2개 이상 포함된 회차 비율: ${sameLastDigitRatio(subset).toFixed(1)}%`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={digitData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="count" name="출현 횟수" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
          <ChartBox
            title={
              <>
                AC값 분포 (회차 수)
                <InfoTooltip title="AC값 (산술적 복잡도)" text={termHelp('AC값 (산술적 복잡도)')} />
              </>
            }
            note="AC 6 이하 조합은 역사적으로 드뭅니다."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={acData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={32} />
                <Tooltip />
                <Bar dataKey="count" name="회차 수" fill="#10b981" />
              </BarChart>
            </ResponsiveContainer>
          </ChartBox>
        </div>
      </Card>

      <div id="dilution-check" className="scroll-mt-4">
      <Card title="인기 조합 패턴 · 당첨금 희석 위험">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="인기 패턴 포함 회차 비율" value={`${dilution.flaggedShare.toFixed(1)}%`} hint="생일 편중·등차·연번 3쌍 이상 등" />
          <Stat
            label="인기 패턴 회차의 1등 평균 당첨자"
            value={dilution.avgFirstWinnersFlagged === null ? '-' : dilution.avgFirstWinnersFlagged.toFixed(2)}
          />
          <Stat
            label="그 밖 회차의 1등 평균 당첨자"
            value={dilution.avgFirstWinnersPlain === null ? '-' : dilution.avgFirstWinnersPlain.toFixed(2)}
          />
        </div>
        <p className="mt-3 text-sm text-slate-600">
          1~31 생일 번호 비율은 {birthday.toFixed(1)}%입니다 (무작위라면 약 68.9%). 많은 사람이 고르는 패턴은 1등이 나와도
          당첨금이 나뉠 가능성이 높습니다. 이는 <b>당첨 확률</b>이 아니라 <b>당첨금 희석</b>에 관한 참고 지표입니다.
        </p>
      </Card>
      </div>
    </div>
  );
}

type DashboardTab = 'basic' | DeepView;

const DASHBOARD_HEADER: Record<DashboardTab, { title: string; description: string }> = {
  basic: { title: '기본 통계', description: '과거 회차의 출현 빈도, 미출현 주기, 조합 패턴을 한눈에 봅니다.' },
  structure: {
    title: '관계망 & 구조 심화',
    description: '번호끼리 함께 나온 정도와 복권 용지 위 모양 패턴을 봅니다.',
  },
  randomness: {
    title: '무작위성 통계 검정',
    description: '번호 출현이 우연의 범위인지 통계 검정으로 확인합니다.',
  },
  dilution: {
    title: '당첨금 희석 & 자동·수동 분석',
    description: '많이 고른 패턴과 자동·수동 배출 차이를 보고, 내 조합의 희석 위험을 진단합니다.',
  },
};

const DASHBOARD_TABS: { key: DashboardTab; label: string }[] = [
  { key: 'basic', label: '기본 통계' },
  { key: 'structure', label: '관계망 & 구조 심화' },
  { key: 'randomness', label: '무작위성 통계 검정' },
  { key: 'dilution', label: '당첨금 희석 & 자동·수동 분석' },
];

export function Dashboard() {
  const [tab, setTab] = useState<DashboardTab>('basic');
  return (
    <div className="space-y-4">
      <SectionHeader title={DASHBOARD_HEADER[tab].title} description={DASHBOARD_HEADER[tab].description} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="대시보드 분석 종류">
        {DASHBOARD_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              tab === t.key ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'basic' ? <BasicDashboard /> : <DeepPanels view={tab} />}
    </div>
  );
}
