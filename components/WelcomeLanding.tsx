'use client';

import { useEffect, useState } from 'react';
import { getSalesCountdownKst, type SalesCountdown } from '@/lib/lotto/countdown';

export interface WelcomeLandingProps {
  latestRound: number | null;
  dataReady: boolean;
  isBetaFreeOpen: boolean;
  /** 메인 CTA: 추천 화면으로 들어간다 */
  onStartRecommend: (remember: boolean) => void;
  /** 보조 CTA: 통계 대시보드로 들어간다 */
  onOpenDashboard: (remember: boolean) => void;
  /** 보조 CTA: 3분 사용 가이드 (체크 상태를 함께 넘겨 다음 방문 설정을 저장한다) */
  onOpenGuide: (remember: boolean) => void;
}

const FEATURES: { title: string; body: string; icon: string }[] = [
  {
    icon: '🧪',
    title: '정량 통계 & 무작위성 검증',
    body: '카이제곱·순서통계량 검정과 균등 난수 대조군 비교를 계산 과정까지 공개합니다.',
  },
  {
    icon: '🛡️',
    title: '당첨금 희석 방어 (Anti-Crowd)',
    body: '생일 구간(1~31)과 직선 패턴처럼 많은 사람이 고르는 조합을 점수로 피합니다.',
  },
  {
    icon: '🎱',
    title: '복권방 현장 마킹 & 슬롯 편집',
    body: '화면 꺼짐 방지 OMR 마킹 모드, 추천 번호와 내 번호를 한 용지에 섞어 편집합니다.',
  },
  {
    icon: '🧾',
    title: 'QR 자동 채점 & 로또 가계부',
    body: '종이 영수증 QR을 연속 스캔하고 주간 결과 카드와 월 예산 가드로 지출을 관리합니다.',
  },
];

const TRUST_BADGES = ['로그인 없이 사용', '기본 설정은 이 기기에만 저장', '독립시행 통계 검증'];

const pad2 = (n: number) => String(n).padStart(2, '0');

function countdownText(c: SalesCountdown): string {
  if (c.status !== 'open') return c.label;
  return `판매 마감까지 ${c.days}일 ${pad2(c.hours)}시간 ${pad2(c.minutes)}분`;
}

/**
 * 처음 링크를 연 방문자에게 보여 주는 앱 소개 화면.
 * 마감 카운트다운은 시계에 의존하므로 마운트 뒤에만 계산해 서버·클라이언트 불일치를 피한다.
 */
export function WelcomeLanding({ latestRound, dataReady, isBetaFreeOpen, onStartRecommend, onOpenDashboard, onOpenGuide }: WelcomeLandingProps) {
  const [countdown, setCountdown] = useState<SalesCountdown | null>(null);
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    const tick = () => setCountdown(getSalesCountdownKst(new Date()));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section aria-labelledby="welcome-title" className="space-y-4">
      <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 p-5 text-white shadow-card sm:p-8">
        <p className="text-xs font-bold tracking-widest text-blue-200">LOTTO QUANT LAB</p>
        <h2 id="welcome-title" className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
          Lotto Quant Lab
        </h2>
        <p className="mt-3 text-base font-semibold leading-relaxed text-blue-50 sm:text-lg">
          당첨을 과장하지 않는 정량 로또 통계 분석 &amp; 복권방 현장 마킹 도구
        </p>

        <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
          {TRUST_BADGES.map((b) => (
            <li key={b} className="rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-inset ring-white/20">
              {b}
            </li>
          ))}
          <li className="rounded-full bg-emerald-400/20 px-3 py-1.5 text-emerald-100 ring-1 ring-inset ring-emerald-300/40">
            {isBetaFreeOpen ? '베타 기간 전 기능 무료 개방' : '기본 분석 무료'}
          </li>
        </ul>

        <div className="mt-5 grid gap-3 rounded-xl bg-white/5 p-4 text-sm sm:grid-cols-2">
          <p>
            <span className="text-blue-200">데이터 </span>
            <span className="font-bold">{dataReady && latestRound ? `1~${latestRound.toLocaleString('ko-KR')}회차 반영` : '불러오는 중'}</span>
          </p>
          <p aria-live="polite">
            <span className="text-blue-200">이번 회차 </span>
            <span className="font-bold tabular-nums">{countdown ? countdownText(countdown) : '계산 중…'}</span>
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold text-slate-800">이 앱으로 할 수 있는 4가지</h3>
        <ul className="grid grid-cols-2 gap-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="rounded-xl border border-slate-200 bg-white p-3 shadow-card sm:p-4">
              <span aria-hidden="true" className="text-2xl">
                {f.icon}
              </span>
              <p className="mt-1 text-sm font-bold leading-snug text-slate-900">{f.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{f.body}</p>
            </li>
          ))}
        </ul>
      </div>

      <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
        <p className="font-bold">포지셔닝 안내</p>
        <p className="mt-1">
          본 앱은 유료 예측·당첨 보장 서비스가 아닙니다. 모든 조합의 1등 확률은 1/8,145,060으로 동일하며, 데이터 기반 조합 설계와 현장 구매 관리를 돕습니다.
        </p>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5">
        <button
          type="button"
          onClick={() => onStartRecommend(remember)}
          className="flex min-h-[52px] w-full touch-manipulation items-center justify-center rounded-xl bg-blue-700 px-4 py-3 text-base font-extrabold text-white shadow-sm transition hover:bg-blue-800"
        >
          로그인 없이 바로 추천 받기
        </button>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onOpenDashboard(remember)}
            className="min-h-[44px] touch-manipulation rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            통계 대시보드 둘러보기
          </button>
          <button
            type="button"
            onClick={() => onOpenGuide(remember)}
            className="min-h-[44px] touch-manipulation rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            3분 사용 가이드
          </button>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold text-slate-700">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          다음 방문부터 바로 분석 화면으로 열기
        </label>
      </div>
    </section>
  );
}
