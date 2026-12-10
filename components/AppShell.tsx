'use client';

import { useState } from 'react';
import { Button, Card, ErrorText, BallRow } from './ui';
import { Dashboard } from './Dashboard';
import { Recommender } from './Recommender';
import { Lab } from './Lab';
import { DataManager } from './DataManager';
import { FeedbackLoop } from './FeedbackLoop';
import { SharedBanner } from './SharedBanner';
import { useData } from './DataProvider';
import type { DeltaReport } from '@/lib/lotto/analytics';

const TABS = [
  { key: 'dash', label: '통계 대시보드' },
  { key: 'reco', label: '전략적 번호 추천기' },
  { key: 'lab', label: '알고리즘 검증 Lab' },
  { key: 'feedback', label: '구매 복기 & 자가학습' },
  { key: 'data', label: '데이터 관리 & 보관함' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

function DeltaBanner({ delta, onDismiss }: { delta: DeltaReport; onDismiss: () => void }) {
  const hasNew = delta.addedRounds.length > 0;
  return (
    <Card
      className="border-blue-300 bg-blue-50"
      title="📊 신규 회차 반영 요약"
      action={<Button onClick={onDismiss}>확인 · 닫기</Button>}
    >
      <div className="space-y-2 text-sm text-slate-700">
        <p>
          {hasNew
            ? `${delta.addedRounds.length}개 회차가 추가되었습니다 (${delta.latestBefore ?? '-'}회 → ${delta.latestAfter ?? '-'}회).`
            : '데이터 변화가 감지되었습니다.'}
        </p>
        {delta.newlyLongAbsent.length > 0 && (
          <div>
            <p className="font-semibold">장기 미출현 진입</p>
            <BallRow numbers={delta.newlyLongAbsent} size="sm" />
          </div>
        )}
        {delta.recovered.length > 0 && (
          <div>
            <p className="font-semibold">장기 미출현에서 복귀</p>
            <BallRow numbers={delta.recovered} size="sm" />
          </div>
        )}
        {(delta.topWeightEntered.length > 0 || delta.topWeightLeft.length > 0) && (
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <p className="font-semibold">모드 A 상위 가중치 진입</p>
              <BallRow numbers={delta.topWeightEntered} size="sm" />
            </div>
            <div>
              <p className="font-semibold">모드 A 상위 가중치 이탈</p>
              <BallRow numbers={delta.topWeightLeft} size="sm" />
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export function AppShell() {
  const data = useData();
  const [tab, setTab] = useState<TabKey>('dash');

  return (
    <div className="mx-auto max-w-6xl p-3 pb-16 sm:p-6">
      <header className="mb-4 rounded-2xl bg-gradient-to-r from-blue-900 to-blue-600 p-4 text-white shadow sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold sm:text-2xl">🎱 로또 6/45 통계 분석 &amp; 번호 추천</h1>
            <p className="mt-1 text-xs text-blue-100 sm:text-sm">
              역대 당첨 데이터를 분석하고 조건을 맞춘 번호를 만들어 저장·공유합니다.
            </p>
          </div>
          <div className="text-right text-xs sm:text-sm">
            {data.storeInfo && (
              <span
                className={`inline-block rounded-full px-3 py-1 font-semibold ${
                  data.storeInfo.mode === 'supabase' ? 'bg-emerald-400 text-emerald-950' : 'bg-amber-300 text-amber-950'
                }`}
              >
                {data.storeInfo.label}
              </span>
            )}
            {data.status === 'ready' && (
              <p className="mt-1 text-blue-100">최신 회차 {data.latestRound.toLocaleString('ko-KR')}회</p>
            )}
          </div>
        </div>
      </header>

      {data.status === 'loading' && <p className="py-10 text-center text-slate-500">데이터를 불러오는 중입니다…</p>}

      {data.status === 'error' && (
        <Card title="데이터를 불러오지 못했습니다">
          <div className="space-y-3">
            <ErrorText>{data.error}</ErrorText>
            <Button variant="primary" onClick={data.reload}>다시 시도</Button>
          </div>
        </Card>
      )}

      {data.status === 'ready' && (
        <div className="space-y-4">
          <SharedBanner />
          {data.delta && <DeltaBanner delta={data.delta} onDismiss={data.dismissDelta} />}

          <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-white p-1 shadow-sm" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold transition sm:px-4 ${
                  tab === t.key ? 'bg-blue-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {tab === 'dash' && <Dashboard />}
          {tab === 'reco' && <Recommender onOpenFeedback={() => setTab('feedback')} />}
          {tab === 'lab' && <Lab />}
          {tab === 'feedback' && <FeedbackLoop />}
          {tab === 'data' && <DataManager />}
        </div>
      )}

      <footer className="mt-10 text-center text-xs text-slate-400">
        로또 6/45는 매 회차 독립 추첨되는 무작위 시행입니다. 과거 통계가 당첨 확률을 높이지 않으며, 이 도구의 결과는 오락·참고용입니다.
      </footer>
    </div>
  );
}
