'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  arcPositions,
  ballGradient,
  ballPalette,
  bellCurvePath,
  dataWavePath,
  EXIT_MS,
  HEADLINE,
  PALETTE_CYCLE,
  readIntroSkip,
  TYPE_INTERVAL_MS,
  TYPE_START_MS,
  writeIntroSkip,
} from '@/lib/lotto/intro';

export interface IntroSplashProps {
  /** 최신 회차. 데이터가 아직 없으면 0 */
  latestRound: number;
  dataReady: boolean;
  /** 최신 회차 당첨 번호. 공 6개의 숫자와 색으로 쓴다. 없으면 색만 순환한다. */
  latestNumbers: number[] | null;
  isBetaFreeOpen: boolean;
  /** 분석실(추천 화면)로 입장 */
  onEnter: () => void;
  /** 통계 대시보드로 바로 입장 */
  onDashboard: () => void;
}

const BALL_COUNT = 6;
const ARC = arcPositions(BALL_COUNT);
const BELL_PATH = bellCurvePath();
const WAVE_PATH = dataWavePath();
const BALL_DELAY_BASE_S = 0.4;
const BALL_DELAY_STEP_S = 0.12;

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 풀스크린 시네마틱 인트로. 모션은 순수 SVG + CSS 키프레임으로만 만든다(app/globals.css).
 * 시퀀스: ① 정규분포 드로잉 → ② 공 6개 호 연출 → ③ 배지와 타이핑 → ④ 입장 버튼 등장.
 * 화면 아무 곳이나 한 번 누르면 모든 연출을 즉시 끝낸다.
 */
export function IntroSplash({ latestRound, dataReady, latestNumbers, isBetaFreeOpen, onEnter, onDashboard }: IntroSplashProps) {
  const [remember, setRemember] = useState(false);
  const [complete, setComplete] = useState(false);
  const [typed, setTyped] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const reducedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);

  // 마운트 뒤에 저장된 설정과 동작 줄이기 설정을 읽는다. 서버 렌더와 어긋나지 않게 여기서만 읽는다.
  useEffect(() => {
    setRemember(readIntroSkip(safeLocalStorage()));
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    reducedRef.current = mq?.matches ?? false;
    if (reducedRef.current) setComplete(true);
  }, []);

  // 타이핑: 글자마다 타이머를 하나씩 건다. 완료되면 전부 취소하고 전체 문구를 보여 준다.
  useEffect(() => {
    if (complete) return;
    const timers: number[] = [];
    for (let i = 1; i <= HEADLINE.length; i++) {
      timers.push(window.setTimeout(() => setTyped(i), TYPE_START_MS + (i - 1) * TYPE_INTERVAL_MS));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [complete]);

  // 인트로가 떠 있는 동안 뒤쪽 화면이 스크롤되지 않게 한다.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(
    () => () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    },
    [],
  );

  /** 입장 공통 처리: 설정 저장 → 퇴장 전환 → 호출자 동작 */
  function leave(next: () => void) {
    if (leaving) return;
    setComplete(true);
    writeIntroSkip(safeLocalStorage(), remember);
    setLeaving(true);
    exitTimerRef.current = window.setTimeout(next, reducedRef.current ? 0 : EXIT_MS);
  }

  const shown = complete ? HEADLINE.length : typed;
  const visibleLines = HEADLINE.slice(0, shown).split('\n');
  const sortedNumbers = latestNumbers && latestNumbers.length === BALL_COUNT ? [...latestNumbers].sort((a, b) => a - b) : null;
  const dataLine = dataReady && latestRound > 0 ? `제1회 ~ ${latestRound.toLocaleString('ko-KR')}회 실측 데이터 연동` : '실측 데이터를 불러오는 중입니다';
  const rootClass = ['intro-root', complete ? 'intro-complete' : '', leaving ? 'intro-leaving' : ''].filter(Boolean).join(' ');

  return (
    <div role="dialog" aria-modal="true" aria-label="Lotto Quant Lab 소개" className={rootClass} onClick={() => setComplete(true)}>
      {/* 장식 레이어는 자체적으로 잘라 내서, 광원이 화면 밖으로 넘쳐도 문서 너비를 늘리지 않게 한다. */}
      <div className="intro-fx" aria-hidden="true">
        <div className="intro-grid" />
        <div className="intro-aurora" />
      </div>

      <div className="relative z-10 flex justify-end px-4 pt-3">
        <button
          type="button"
          onClick={() => leave(onEnter)}
          className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-slate-300 ring-1 ring-inset ring-white/20 hover:bg-white/5"
        >
          건너뛰기
        </button>
      </div>

      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
        {/* 시퀀스 1 · 정규분포와 데이터 파형 드로잉, 시퀀스 2 · 공 6개 호 연출 */}
        <div className="relative h-[210px] w-full max-w-md shrink-0 sm:h-[260px]" aria-hidden="true">
          <svg viewBox="0 0 400 260" className="absolute inset-0 h-full w-full overflow-visible" focusable="false">
            <line x1="20" x2="380" y1="240" y2="240" stroke="#60a5fa" strokeOpacity="0.25" strokeWidth="1" />
            <path d={BELL_PATH} pathLength={1} className="intro-curve" fill="none" stroke="#60a5fa" strokeWidth="2.5" strokeLinecap="round" />
            <path d={WAVE_PATH} pathLength={1} className="intro-wave" fill="none" stroke="#a5f3fc" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
          </svg>

          {ARC.map((p, i) => {
            const palette = sortedNumbers ? ballPalette(sortedNumbers[i]) : PALETTE_CYCLE[i % PALETTE_CYCLE.length];
            const delay = BALL_DELAY_BASE_S + i * BALL_DELAY_STEP_S;
            return (
              <span
                key={i}
                className="intro-ball-wrap"
                style={{ ['--bx' as string]: `${p.x}px`, ['--by' as string]: `${p.y}px`, ['--bd' as string]: `${delay}s` } as CSSProperties}
              >
                <span className="intro-ball" style={{ background: ballGradient(palette), color: palette.text }}>
                  {sortedNumbers ? sortedNumbers[i] : ''}
                </span>
              </span>
            );
          })}
        </div>

        {/* 시퀀스 3 · 배지와 타이핑 문구 */}
        <p className="intro-fade-up intro-badge mt-2 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold tracking-[0.2em] text-blue-200">
          <span className="rounded-full border border-blue-300/40 bg-blue-400/10 px-3 py-1">LOTTO QUANT LAB</span>
          <span className="tracking-normal text-blue-100/90">{dataLine}</span>
        </p>

        <h1 aria-label={HEADLINE.replace('\n', ' ')} className="mt-5 min-h-[5.5rem] text-[1.7rem] font-extrabold leading-tight tracking-tight sm:text-4xl">
          <span aria-hidden="true">
            {visibleLines.map((line, i) => (
              <span key={i} className="block">
                {line}
                {i === visibleLines.length - 1 && <span className="intro-cursor">|</span>}
              </span>
            ))}
          </span>
        </h1>

        <div className="intro-fade-up intro-sub mt-4 space-y-2 text-sm leading-relaxed sm:text-base">
          <p className="font-semibold text-slate-100">독립시행 통계 검증 · 당첨금 희석 방어 · 복권방 현장 마킹</p>
          <p className="text-blue-200/85">당첨을 과장하지 않는 정량 분석 도구 · {isBetaFreeOpen ? '로그인 없이 무료' : '로그인 없이 이용'}</p>
        </div>

        {/* 시퀀스 4 · 입장 버튼 */}
        <div className="intro-fade-up intro-cta mt-8 w-full max-w-sm space-y-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              leave(onEnter);
            }}
            className="relative min-h-[52px] w-full touch-manipulation overflow-hidden rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-5 text-base font-extrabold text-white shadow-lg shadow-blue-950/50 transition hover:from-blue-500 hover:to-blue-400"
          >
            <span className="intro-shimmer" aria-hidden="true" />
            <span className="relative">분석실 입장하기 →</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              leave(onDashboard);
            }}
            className="min-h-[44px] w-full touch-manipulation rounded-xl text-sm font-semibold text-blue-200 underline underline-offset-4 hover:text-white"
          >
            통계 대시보드 바로 보기
          </button>
        </div>
      </main>

      <footer className="relative z-10 flex flex-col items-center gap-1 px-6 pb-3 pt-2">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-300" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" className="h-5 w-5 accent-blue-500" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          다음부터 바로 입장하기
        </label>
        <p className="text-[11px] leading-relaxed text-slate-500">
          본 앱은 당첨을 보장하지 않습니다. 모든 조합의 1등 확률은 1/8,145,060으로 같습니다.
        </p>
      </footer>
    </div>
  );
}
