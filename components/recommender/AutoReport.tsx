'use client';

import { STRATEGY_LABEL, type AutoPilotPlan, type Strategy } from '@/lib/lotto/autopilot';
import { termHelp } from '@/lib/manual/content';
import { Badge, Card, InfoTooltip } from '../ui';

const STRATEGY_BAR: Record<Strategy, string> = { A: 'bg-blue-500', B: 'bg-emerald-500', C: 'bg-amber-500' };

/** 시스템이 자동 결정한 분석 결과 요약 */
export function AutoReport({ plan, profileRounds }: { plan: AutoPilotPlan; profileRounds: number }) {
  const freq = Math.round(plan.optimalFreqWeight * 100);
  const strategies = (['A', 'B', 'C'] as Strategy[]).map((s) => ({ key: s, pct: Math.round(plan.strategyWeights[s] * 100) }));
  return (
    <Card title={`이번 회차 시스템 자동 분석 리포트 · ${plan.targetRound}회 대상`}>
      <div className="space-y-4 text-sm">
        <div className="space-y-1">
          <p className="flex items-center font-semibold text-slate-700">
            자동 결정 빈도 가중 비율
            <InfoTooltip title="빈도 가중 비율 (alpha)" text={termHelp('빈도 가중 비율 (alpha)')} />
          </p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
            <div className="bg-blue-600" style={{ width: `${freq}%` }} />
          </div>
          <p className="text-xs text-slate-600">
            빈도 {freq}% / 미출현 {100 - freq}%
          </p>
        </div>

        <div className="space-y-1">
          <p className="font-semibold text-slate-700">전략 배분 (합 100%, 각 최소 15%)</p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
            {strategies.map((s) => (
              <div key={s.key} className={STRATEGY_BAR[s.key]} style={{ width: `${s.pct}%` }} title={`${STRATEGY_LABEL[s.key]} ${s.pct}%`} />
            ))}
          </div>
          <p className="text-xs text-slate-600">
            {strategies.map((s) => `${STRATEGY_LABEL[s.key]} ${s.pct}%`).join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {plan.regimeSummary.tags.map((t) => (
            <Badge key={t} tone="blue">
              {t}
            </Badge>
          ))}
          {plan.feedbackApplied.applied ? (
            <Badge tone="green">누적 복기 {plan.feedbackApplied.rounds}회 반영 · 강도 {Math.round(plan.feedbackApplied.strength * 100)}%</Badge>
          ) : (
            <Badge tone="slate">채점된 복기 기록 없음 · 분석 결과만 사용</Badge>
          )}
        </div>

        <ul className="space-y-1 text-xs text-slate-700">
          {plan.decisionReasons.slice(0, 3).map((line, i) => (
            <li key={i}>• {line}</li>
          ))}
        </ul>
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer">국면 지표 자세히 보기 ({profileRounds > 0 ? `복기 ${profileRounds}회 반영` : '복기 없음'})</summary>
          <ul className="mt-2 space-y-1">
            {plan.regimeSummary.metrics.map((m) => (
              <li key={m.label}>
                {m.label}: {m.value}
              </li>
            ))}
          </ul>
        </details>
        <p className="whitespace-normal break-keep text-[11px] leading-relaxed text-slate-500">{plan.disclaimer}</p>
      </div>
    </Card>
  );
}
