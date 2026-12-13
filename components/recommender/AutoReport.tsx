'use client';

import { STRATEGY_LABEL, type AutoPilotPlan, type Strategy } from '@/lib/lotto/autopilot';
import { termHelp } from '@/lib/manual/content';
import { Badge, Card, InfoTooltip } from '../ui';

const STRATEGY_BAR: Record<Strategy, string> = {
  A: 'bg-gradient-to-r from-blue-500 to-blue-600',
  B: 'bg-gradient-to-r from-emerald-500 to-emerald-600',
  C: 'bg-gradient-to-r from-amber-400 to-amber-500',
};
const STRATEGY_DOT: Record<Strategy, string> = { A: 'bg-blue-500', B: 'bg-emerald-500', C: 'bg-amber-500' };
/** 좁은 화면에서도 한 줄에 들어가는 짧은 전략 이름 */
const STRATEGY_SHORT: Record<Strategy, string> = { A: '밸런스', B: '콜드', C: '마르코프' };

/**
 * 시스템이 자동 결정한 분석 결과 요약.
 *
 * 기본은 눈으로 바로 읽히는 막대 두 개(빈도/미출현 · 전략 배분)와 국면 태그 2개만 보여 주고,
 * 판단 근거 문장·국면 지표·면책 안내는 [분석 근거 · 안내 자세히 보기] 를 눌렀을 때 펼친다.
 */
export function AutoReport({ plan, profileRounds }: { plan: AutoPilotPlan; profileRounds: number }) {
  const freq = Math.round(plan.optimalFreqWeight * 100);
  const strategies = (['A', 'B', 'C'] as Strategy[]).map((s) => ({ key: s, pct: Math.round(plan.strategyWeights[s] * 100) }));
  return (
    <Card
      title={`${plan.targetRound}회 분석 요약`}
      action={<Badge tone="blue">자동 분석</Badge>}
      className="shadow-[0_1px_6px_-2px_rgba(15,23,42,0.06)]"
    >
      <div className="space-y-3">
        {/* 빈도 · 미출현 비율 */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
            <span className="flex items-center">
              빈도 {freq}%
              <InfoTooltip title="빈도 가중 비율 (alpha)" text={termHelp('빈도 가중 비율 (alpha)')} />
            </span>
            <span>미출현 {100 - freq}%</span>
          </div>
          <div
            role="img"
            aria-label={`빈도 ${freq}% · 미출현 ${100 - freq}%`}
            className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/70"
          >
            <div className="bg-gradient-to-r from-blue-500 to-indigo-500" style={{ width: `${freq}%` }} />
          </div>
        </div>

        {/* 전략 배분 */}
        <div>
          <div
            role="img"
            aria-label={strategies.map((s) => `${STRATEGY_LABEL[s.key]} ${s.pct}%`).join(', ')}
            className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/70"
          >
            {strategies.map((s) => (
              <div key={s.key} className={STRATEGY_BAR[s.key]} style={{ width: `${s.pct}%` }} title={`${STRATEGY_LABEL[s.key]} ${s.pct}%`} />
            ))}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-medium text-slate-500">
            {strategies.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1">
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STRATEGY_DOT[s.key]}`} />
                {STRATEGY_SHORT[s.key]} {s.pct}%
              </span>
            ))}
          </div>
        </div>

        {/* 국면 태그는 가장 중요한 2개만 */}
        <div className="flex flex-wrap gap-1.5">
          {plan.regimeSummary.tags.slice(0, 2).map((t) => (
            <span key={t} className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200/70">
              {t}
            </span>
          ))}
        </div>

        <details className="group rounded-xl border border-slate-200/80 bg-slate-50/60">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:text-slate-900 [&::-webkit-details-marker]:hidden">
            <span>분석 근거 · 안내 자세히 보기</span>
            <span aria-hidden="true" className="text-slate-400 transition group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="space-y-3 border-t border-slate-200/70 px-3 py-3 text-xs leading-relaxed text-slate-600">
            <ul className="space-y-1.5">
              {plan.decisionReasons.slice(0, 3).map((line, i) => (
                <li key={i} className="flex gap-1.5">
                  <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div>
              <p className="mb-1 font-semibold text-slate-700">국면 지표 ({profileRounds > 0 ? `복기 ${profileRounds}회 반영` : '복기 없음'})</p>
              <ul className="space-y-0.5">
                {plan.regimeSummary.metrics.map((m) => (
                  <li key={m.label}>
                    {m.label}: {m.value}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {plan.regimeSummary.tags.slice(2).map((t) => (
                <Badge key={t} tone="blue">
                  {t}
                </Badge>
              ))}
              {plan.feedbackApplied.applied ? (
                <Badge tone="green">
                  누적 복기 {plan.feedbackApplied.rounds}회 반영 · 강도 {Math.round(plan.feedbackApplied.strength * 100)}%
                </Badge>
              ) : (
                <Badge tone="slate">채점된 복기 기록 없음 · 분석 결과만 사용</Badge>
              )}
            </div>
            <p className="whitespace-normal break-keep text-slate-500">{plan.disclaimer}</p>
          </div>
        </details>
      </div>
    </Card>
  );
}
