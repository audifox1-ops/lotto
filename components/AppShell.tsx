'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { IntroSplash } from './IntroSplash';
import { getSalesCountdownKst, type SalesCountdown } from '@/lib/lotto/countdown';
import { shouldShowIntro } from '@/lib/lotto/intro';
import { Button, Card, ErrorText, BallRow, TrustBadge } from './ui';
import { Recommender, type RecommenderSeed } from './Recommender';
import { getActivePlanStatus } from '@/lib/plan';
import { SharedBanner } from './SharedBanner';
import { AutoGradeBanner } from './AutoGradeBanner';
import { LatestDrawHero } from './LatestDrawHero';
import { UserManual, type ManualChapterKey } from './UserManual';
import { IosStorageNotice } from './IosStorageNotice';
import { FontScaleToggle } from './FontScaleToggle';
import { FeedbackButton } from './FeedbackButton';
import { AppShareButton } from './AppShareButton';
import { useData } from './DataProvider';
import type { DeltaReport } from '@/lib/lotto/analytics';
import type { ScreenKey } from '@/lib/manual/content';

/** 지도(Leaflet)는 window 를 쓰므로 이 화면을 열 때만 브라우저에서 불러온다. */
const StoreMap = dynamic(() => import('./StoreMap').then((m) => m.StoreMap), {
  ssr: false,
  loading: () => <p className="py-10 text-center text-sm text-slate-500">명당 지도를 불러오는 중입니다…</p>,
});

/** 탭을 처음 열 때 잠깐 보이는 자리 표시 (화면이 순간적으로 비지 않게) */
function TabLoading({ label }: { label: string }) {
  return (
    <p role="status" className="py-10 text-center text-sm text-slate-500">
      {label} 화면을 불러오는 중입니다…
    </p>
  );
}

/* 첫 화면(추천 받기)이 아닌 탭은 탭을 누를 때만 내려받는다.
   Dashboard·Lab·FeedbackLoop(recharts), DataManager(exceljs·papaparse)가 초기 JS 번들에서 빠진다. */
const Dashboard = dynamic(() => import('./Dashboard').then((m) => m.Dashboard), {
  loading: () => <TabLoading label="통계 대시보드" />,
});
const FeedbackLoop = dynamic(() => import('./FeedbackLoop').then((m) => m.FeedbackLoop), {
  loading: () => <TabLoading label="구매 복기 & 학습" />,
});
const Lab = dynamic(() => import('./Lab').then((m) => m.Lab), {
  loading: () => <TabLoading label="알고리즘 검증" />,
});
const DataManager = dynamic(() => import('./DataManager').then((m) => m.DataManager), {
  loading: () => <TabLoading label="데이터 관리" />,
});

/** 탭 키는 ScreenKey 와 같다 (매뉴얼의 "이 화면으로 이동"과 공유). */
const TABS: { key: ScreenKey; label: string }[] = [
  { key: 'reco', label: '추천 받기' },
  { key: 'dash', label: '통계 대시보드' },
  { key: 'feedback', label: '구매 복기 & 학습' },
  { key: 'stores', label: '명당 지도' },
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
  stores: { icon: '🗺️', short: '명당' },
  lab: { icon: '🔬', short: '검증' },
  data: { icon: '🗂️', short: '데이터' },
};

/** 헤더 로고: 광택이 도는 로또 공 모양 마크 (Ball 과 같은 입체감) */
function LogoMark() {
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-navy-900 shadow-[inset_0_1px_1px_rgba(255,255,255,0.8),inset_0_-3px_6px_rgba(15,23,42,0.22),0_2px_6px_-1px_rgba(15,23,42,0.3)] sm:h-10 sm:w-10 sm:text-base"
      style={{
        backgroundColor: '#fbc400',
        backgroundImage:
          'radial-gradient(circle at 34% 26%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.5) 16%, rgba(255,255,255,0) 46%), radial-gradient(circle at 70% 82%, rgba(15,23,42,0.26) 0%, rgba(15,23,42,0) 58%)',
      }}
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
  const [seed, setSeed] = useState<RecommenderSeed | null>(null);
  // 인트로: 기본은 숨김이다. 본 화면을 바로 보여 주고, 로고나 [인트로 다시 보기]를 눌렀을 때만 재생한다.
  const [intro, setIntro] = useState<'show' | 'hide'>('hide');
  const [countdown, setCountdown] = useState<SalesCountdown | null>(null);
  const plan = getActivePlanStatus();

  // 자동 노출 정책(INTRO_AUTO_SHOW_ON_FIRST_VISIT)이 켜진 경우에만 처음 접속 때 인트로를 띄운다. 마운트 뒤에 결정한다.
  useEffect(() => {
    if (shouldShowIntro({ search: window.location.search })) setIntro('show');
  }, []);

  useEffect(() => {
    const tick = () => setCountdown(getSalesCountdownKst(new Date()));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  function closeIntro() {
    setIntro('hide');
  }

  const closeManual = useCallback(() => setManualOpen(false), []);

  const openManual = useCallback((chapter?: ManualChapterKey) => {
    setManualSession((s) => ({ id: s.id + 1, chapter }));
    setManualOpen(true);
  }, []);

  function navigate(screen: ScreenKey) {
    setIntro('hide');
    setTab(screen);
    setManualOpen(false);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="mx-auto min-w-0 max-w-6xl overflow-x-hidden p-3 pb-40 md:pb-16 sm:p-6">
      <header className="mb-3 rounded-2xl border border-slate-200/80 bg-white/95 p-3 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.07)] backdrop-blur-md sm:mb-4 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setIntro('show')}
              aria-label="앱 소개 다시 보기"
              title="앱 소개 다시 보기"
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full transition hover:scale-105 active:scale-95 sm:min-h-[44px] sm:min-w-[44px]"
            >
              <LogoMark />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold leading-tight tracking-tight text-navy-900 sm:text-xl">
                Lotto Quant Lab
                <span className="ml-2 hidden text-sm font-semibold text-slate-500 sm:inline">· 로또 데이터 분석 &amp; 자율 추천</span>
              </h1>
              <p className="mt-0.5 hidden text-xs text-slate-500 sm:block">역대 당첨 데이터 기반 통계 검증 및 편향 교정 엔진</p>
            </div>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 sm:shrink-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setIntro('show')}
              className="hidden min-h-[36px] items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:inline-flex sm:text-sm"
            >
              인트로 다시 보기
            </button>
            {/* 화면 조작 버튼 4개는 한 덩어리로 묶는다. 줄이 모자라면 일부만 떨어지지 않고 함께 다음 줄로 내려가고,
                320px 큰 글씨처럼 아주 좁을 때만 이 덩어리 안에서 줄바꿈해 가로로 넘치지 않게 한다. */}
            <div className="flex min-w-0 flex-wrap items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => openManual()}
                aria-label="사용 가이드 열기"
                className="inline-flex min-h-[36px] touch-manipulation items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-navy-900 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 sm:min-h-[44px] sm:rounded-xl sm:px-3 sm:py-2 sm:text-sm"
              >
                <span aria-hidden="true" className="hidden sm:inline">📖</span>
                가이드
              </button>
              <FontScaleToggle />
              <AppShareButton />
              <FeedbackButton />
            </div>
          </div>
        </div>

        {/* 상태 배지: 넓은 화면에서는 제목 아래 한 줄로 모아 헤더 높이를 늘리지 않는다. */}
        <div className="mt-2 hidden flex-wrap items-center gap-1.5 text-xs sm:gap-2 sm:text-sm sm:flex">
          {data.status === 'ready' && (
            <span className="hidden items-center rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-600 ring-1 ring-inset ring-slate-200 sm:inline-flex">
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
            <span className="hidden items-center rounded-full bg-blue-50 px-3 py-1 font-semibold text-blue-700 ring-1 ring-inset ring-blue-200 md:inline-flex">
              베타 테스트 기간 · Pro 분석 기능 전체 무료 개방 중
            </span>
          )}
        </div>
      </header>
      <IosStorageNotice onOpenInstallGuide={() => openManual('faq')} />

      {intro === 'show' && (
        <IntroSplash
          latestRound={data.status === 'ready' ? data.latestRound : 0}
          dataReady={data.status === 'ready'}
          latestNumbers={data.status === 'ready' && data.draws.length ? data.draws[data.draws.length - 1].numbers : null}
          isBetaFreeOpen={plan.isBetaFreeOpen}
          onEnter={() => {
            closeIntro();
            setTab('reco');
          }}
          onDashboard={() => {
            closeIntro();
            setTab('dash');
          }}
        />
      )}

      {intro === 'hide' && data.status === 'loading' && <p className="py-10 text-center text-slate-500">데이터를 불러오는 중입니다…</p>}

      {intro === 'hide' && data.status === 'error' && (
        <Card title="데이터를 불러오지 못했습니다">
          <div className="space-y-3">
            <ErrorText>{data.error}</ErrorText>
            <Button variant="primary" onClick={data.reload}>다시 시도</Button>
          </div>
        </Card>
      )}

      {intro === 'hide' && data.status === 'ready' && (
        <div className="space-y-4">
          {/* 최신 회차 요약은 추천 탭에서만 보여 준다. 다른 탭은 누르자마자 해당 내용이 화면 맨 위에 온다. */}
          {tab === 'reco' && (
            <LatestDrawHero draws={data.draws} countdown={countdown} winTypeChecking={data.isEnrichingLatestWinType} />
          )}
          <AutoGradeBanner onOpenFeedback={() => navigate('feedback')} />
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

          <nav
            className="hidden gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white/80 p-1.5 shadow-card backdrop-blur-md md:flex"
            role="tablist"
            aria-label="주요 화면"
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold transition sm:px-4 ${
                  tab === t.key
                    ? 'bg-navy-800 text-white shadow-sm shadow-navy-900/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {tab === 'dash' && <Dashboard />}
          {tab === 'reco' && <Recommender onOpenFeedback={() => setTab('feedback')} seed={seed} />}
          {tab === 'stores' && <StoreMap />}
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
        <p className="whitespace-normal break-keep text-xs leading-relaxed text-slate-600">
          본 서비스는 역대 당첨 데이터의 통계적 패턴을 시각화하고 번호 선택 편향을 분석하는 도구이며, 로또는 매 회차 독립시행이므로 특정 조합의 당첨을 보장하지 않습니다.
          과거 통계는 당첨 확률을 높이지 않습니다. 분석 결과는 오락·참고 목적으로만 사용해 주시고, 구매 금액은 여유 있는 범위에서 정하세요. 공식 당첨 결과는 동행복권 사이트에서 확인할 수 있습니다.
          현재 베타 버전이며 데이터는 이 기기의 브라우저에 저장됩니다. 중요한 기록은 데이터 관리 탭에서 전체 백업을 받아 두세요.
        </p>
        <nav aria-label="정책 및 약관" className="flex flex-wrap items-center justify-center gap-x-1 text-xs font-semibold text-slate-600">
          <Link href="/privacy" className="inline-flex min-h-[32px] items-center rounded-md px-2 underline-offset-2 transition hover:text-navy-700 hover:underline">
            개인정보처리방침
          </Link>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <Link href="/terms" className="inline-flex min-h-[32px] items-center rounded-md px-2 underline-offset-2 transition hover:text-navy-700 hover:underline">
            이용약관
          </Link>
        </nav>
      </footer>

      {intro === 'hide' && data.status === 'ready' && (
        <nav
          aria-label="하단 주요 메뉴"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_rgba(15,23,42,0.04),0_-8px_24px_-12px_rgba(15,23,42,0.2)] backdrop-blur-md md:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-6">
            {TABS.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => navigate(t.key)}
                  aria-current={active ? 'page' : undefined}
                  className="flex min-h-[56px] touch-manipulation flex-col items-center justify-center gap-0.5 text-xs font-semibold leading-none"
                >
                  {/* 선택된 탭은 아이콘 뒤 알약(pill)으로 표시한다. 320px 큰 글씨에서도 잘리지 않도록 아이콘 폭에만 맞춘다. */}
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-9 items-center justify-center rounded-full text-lg leading-none transition ${
                      active ? 'bg-blue-100' : ''
                    }`}
                  >
                    {MOBILE_TAB[t.key].icon}
                  </span>
                  <span className={`whitespace-nowrap transition ${active ? 'text-blue-700' : 'text-slate-500'}`}>
                    {MOBILE_TAB[t.key].short}
                  </span>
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
        initialChapter={manualSession.chapter}
      />
    </div>
  );
}
