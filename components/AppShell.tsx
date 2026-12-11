'use client';

import { useCallback, useEffect, useState } from 'react';
import { WelcomeLanding } from './WelcomeLanding';
import { getSalesCountdownKst } from '@/lib/lotto/countdown';
import { WELCOME_DISMISSED_KEY, shouldShowWelcome } from '@/lib/lotto/welcome';
import { Button, Card, ErrorText, BallRow, TrustBadge } from './ui';
import { Dashboard } from './Dashboard';
import { Recommender, type RecommenderSeed } from './Recommender';
import { getActivePlanStatus } from '@/lib/plan';
import { Lab } from './Lab';
import { DataManager } from './DataManager';
import { FeedbackLoop } from './FeedbackLoop';
import { SharedBanner } from './SharedBanner';
import { QuickStartBanner } from './QuickStartBanner';
import { UserManual, type ManualChapterKey } from './UserManual';
import { IosStorageNotice } from './IosStorageNotice';
import { FeedbackButton } from './FeedbackButton';
import { useData } from './DataProvider';
import type { DeltaReport } from '@/lib/lotto/analytics';
import type { ScreenKey } from '@/lib/manual/content';

/** 탭 키는 ScreenKey 와 같다 (매뉴얼의 "이 화면으로 이동"과 공유). */
const TABS: { key: ScreenKey; label: string }[] = [
  { key: 'reco', label: '추천 받기' },
  { key: 'dash', label: '통계 대시보드' },
  { key: 'feedback', label: '구매 복기 & 학습' },
  { key: 'lab', label: '알고리즘 검증' },
  { key: 'data', label: '데이터 관리' },
];

function DeltaBanner({ delta, onDismiss }: { delta: DeltaReport; onDismiss: () => void }) {
  const hasNew = delta.addedRounds.length > 0;
  return (
    <Card
      className="border-blue-200 bg-blue-50/60"
      title="신규 회차 반영 요약"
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

/** 모바일 하단 탭 바의 아이콘과 짧은 이름 (화면 키는 TABS 와 같다) */
const MOBILE_TAB: Record<ScreenKey, { icon: string; short: string }> = {
  reco: { icon: '🎱', short: '추천' },
  dash: { icon: '📊', short: '통계' },
  feedback: { icon: '🧾', short: '복기' },
  lab: { icon: '🔬', short: '검증' },
  data: { icon: '🗂️', short: '데이터' },
};

/** 헤더 로고: 로또 공 모양의 간단한 마크 */
function LogoMark() {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black/10 bg-ball-y text-base font-extrabold text-navy-900 shadow-inner"
    >
      6
    </span>
  );
}

export function AppShell() {
  const data = useData();
  const [tab, setTab] = useState<ScreenKey>('reco');
  const [manualOpen, setManualOpen] = useState(false);
  // 매뉴얼을 열 때마다 key 를 바꿔 다시 마운트하면, 요청한 장(chapter)으로 항상 열린다.
  const [manualSession, setManualSession] = useState<{ id: number; chapter?: ManualChapterKey }>({ id: 0 });
  const [reopenToken, setReopenToken] = useState(0);
  const [seed, setSeed] = useState<RecommenderSeed | null>(null);
  // 소개 화면: 마운트 뒤에 결정한다. 결정 전(pending)에는 본문을 그리지 않아 서버 렌더와 어긋나지 않는다.
  const [welcome, setWelcome] = useState<'pending' | 'show' | 'hide'>('pending');
  const [countdownLabel, setCountdownLabel] = useState<string | null>(null);
  const plan = getActivePlanStatus();

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(WELCOME_DISMISSED_KEY) === '1';
    } catch {
      dismissed = false;
    }
    setWelcome(shouldShowWelcome({ dismissed, search: window.location.search }) ? 'show' : 'hide');
  }, []);

  useEffect(() => {
    const tick = () => setCountdownLabel(getSalesCountdownKst(new Date()).label);
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  function dismissWelcome(remember: boolean) {
    if (remember) {
      try {
        window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
      } catch {
        // 저장이 막힌 환경이면 다음 방문에 소개 화면이 다시 보일 뿐이다.
      }
    }
    setWelcome('hide');
  }

  const closeManual = useCallback(() => setManualOpen(false), []);

  const openManual = useCallback((chapter?: ManualChapterKey) => {
    setManualSession((s) => ({ id: s.id + 1, chapter }));
    setManualOpen(true);
  }, []);

  function navigate(screen: ScreenKey) {
    setWelcome('hide');
    setTab(screen);
    setManualOpen(false);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function reopenQuickStart() {
    setManualOpen(false);
    setTab('reco');
    setReopenToken((n) => n + 1);
  }

  return (
    <div className="mx-auto min-w-0 max-w-6xl overflow-x-hidden p-3 pb-40 md:pb-16 sm:p-6">
      <header className="mb-4 rounded-xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 p-5 text-white shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <LogoMark />
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
                Lotto Quant Lab
                <span className="ml-2 hidden text-sm font-semibold text-blue-200 sm:inline sm:text-base">· 로또 데이터 분석 &amp; 자율 추천 시스템</span>
              </h1>
              <p className="mt-1 hidden text-xs text-blue-100 sm:block sm:text-sm">역대 당첨 데이터 기반 통계 검증 및 편향 교정 엔진</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            {data.status === 'ready' && (
              <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 font-semibold text-white ring-1 ring-inset ring-white/20">
                누적 데이터 1~{data.latestRound.toLocaleString('ko-KR')}회차
              </span>
            )}
            {data.storeInfo && (
              <span
                className={`hidden items-center rounded-full px-3 py-1 font-semibold ring-1 ring-inset sm:inline-flex ${
                  data.storeInfo.mode === 'supabase'
                    ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                    : 'bg-amber-50 text-amber-900 ring-amber-200'
                }`}
              >
                {data.storeInfo.label}
              </span>
            )}
            {plan.isBetaFreeOpen && (
              <span className="hidden items-center rounded-full bg-white/10 px-3 py-1 font-semibold text-blue-100 ring-1 ring-inset ring-white/20 md:inline-flex">
                베타 테스트 기간 · Pro 분석 기능 전체 무료 개방 중
              </span>
            )}
            {countdownLabel && (
              <span
                aria-live="polite"
                className="inline-flex items-center rounded-full bg-amber-300/20 px-3 py-1 font-semibold text-amber-100 ring-1 ring-inset ring-amber-200/40"
              >
                {countdownLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => setWelcome('show')}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white ring-1 ring-inset ring-white/25 transition hover:bg-white/20"
            >
              앱 소개
            </button>
            <button
              type="button"
              onClick={() => openManual()}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-white px-3 py-2 text-sm font-semibold text-navy-900 shadow-sm transition hover:bg-blue-50"
            >
              사용 가이드
            </button>
            <FeedbackButton />
          </div>
        </div>
      </header>
      <IosStorageNotice onOpenInstallGuide={() => openManual('faq')} />

      {welcome === 'show' && (
        <WelcomeLanding
          latestRound={data.status === 'ready' ? data.latestRound : null}
          dataReady={data.status === 'ready'}
          isBetaFreeOpen={plan.isBetaFreeOpen}
          onStartRecommend={(remember) => {
            dismissWelcome(remember);
            setTab('reco');
          }}
          onOpenDashboard={(remember) => {
            dismissWelcome(remember);
            setTab('dash');
          }}
          onOpenGuide={(remember) => {
            dismissWelcome(remember);
            openManual();
          }}
        />
      )}

      {welcome === 'hide' && data.status === 'loading' && <p className="py-10 text-center text-slate-500">데이터를 불러오는 중입니다…</p>}

      {welcome === 'hide' && data.status === 'error' && (
        <Card title="데이터를 불러오지 못했습니다">
          <div className="space-y-3">
            <ErrorText>{data.error}</ErrorText>
            <Button variant="primary" onClick={data.reload}>다시 시도</Button>
          </div>
        </Card>
      )}

      {welcome === 'hide' && data.status === 'ready' && (
        <div className="space-y-4">
          <SharedBanner
            onDiagnose={() => {
              setTab('dash');
              setTimeout(() => {
                document.getElementById('dilution-check')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 250);
            }}
            onUseRecommender={(numbers) => {
              setSeed({ token: Date.now(), numbers });
              setTab('reco');
            }}
          />
          {data.delta && <DeltaBanner delta={data.delta} onDismiss={data.dismissDelta} />}
          {data.autoSyncNotice && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-card"
            >
              <span>{`최신 ${data.autoSyncNotice.round}회차 당첨번호가 자동 반영되었습니다.`}</span>
              <Button onClick={data.dismissAutoSyncNotice}>닫기</Button>
            </div>
          )}
          <QuickStartBanner onOpenManual={() => openManual()} reopenToken={reopenToken} />

          <nav className="hidden gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-card md:flex" role="tablist" aria-label="주요 화면">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold transition sm:px-4 ${
                  tab === t.key ? 'bg-navy-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {tab === 'dash' && <Dashboard />}
          {tab === 'reco' && <Recommender onOpenFeedback={() => setTab('feedback')} seed={seed} />}
          {tab === 'lab' && <Lab />}
          {tab === 'feedback' && <FeedbackLoop />}
          {tab === 'data' && <DataManager />}
        </div>
      )}

      <footer className="mt-10 space-y-3 border-t border-slate-200 pt-6 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <TrustBadge kind="independent">매 회차 독립시행 기준</TrustBadge>
          <TrustBadge kind="fresh">데이터는 이 기기에 저장</TrustBadge>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          본 서비스는 역대 당첨 데이터의 통계적 패턴을 시각화하고 번호 선택 편향을 분석하는 도구이며, 로또는 매 회차 독립시행이므로 특정 조합의 당첨을 보장하지 않습니다.
          과거 통계는 당첨 확률을 높이지 않습니다. 분석 결과는 오락·참고 목적으로만 사용해 주시고, 구매 금액은 여유 있는 범위에서 정하세요. 공식 당첨 결과는 동행복권 사이트에서 확인할 수 있습니다.
          현재 베타 버전이며 데이터는 이 기기의 브라우저에 저장됩니다. 중요한 기록은 데이터 관리 탭에서 전체 백업을 받아 두세요.
        </p>
      </footer>

      {welcome === 'hide' && data.status === 'ready' && (
        <nav
          aria-label="하단 주요 메뉴"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur md:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-5">
            {TABS.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => navigate(t.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[56px] touch-manipulation flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
                    active ? 'text-blue-700' : 'text-slate-500'
                  }`}
                >
                  <span aria-hidden="true" className="text-lg leading-none">
                    {MOBILE_TAB[t.key].icon}
                  </span>
                  {MOBILE_TAB[t.key].short}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <UserManual
        key={manualSession.id}
        open={manualOpen}
        onClose={closeManual}
        onNavigate={navigate}
        onReopenQuickStart={reopenQuickStart}
        initialChapter={manualSession.chapter}
      />
    </div>
  );
}
