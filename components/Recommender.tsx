'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import {
  BUDGET_MAX_KRW,
  BUDGET_MIN_KRW,
  BUDGET_STEP_KRW,
  COST_PER_GAME,
  DEFAULT_MAX_ITER,
  MAX_EXCLUDED,
  MAX_FIXED,
  MODE_LABEL,
  SLIP_GAMES,
  SLOT_LABELS,
} from '@/lib/lotto/constants';
import {
  analyzeAndBuildPlan,
  budgetLayout,
  extractionSeed,
  generateAutoPilotRecommendations,
  STRATEGY_LABEL,
  validateBudget,
  type AutoPilotPlan,
  type Strategy,
} from '@/lib/lotto/autopilot';
import {
  DEFAULT_PARAMS,
  defaultFilters,
  generateGames,
  LottoConstraintError,
  validateConstraints,
} from '@/lib/lotto/recommender';
import {
  buildShareUrl,
  formatReceiptKakao,
  formatReceiptMemo,
  renderOmrSheet,
  renderShareCard,
  type SlipGroups,
} from '@/lib/lotto/share';
import { gamesToText, gamesToXlsxBlob, textBlob, type ExportGameRow } from '@/lib/lotto/export';
import { scoreAntiCrowd } from '@/lib/lotto/deepAnalytics';
import { buildPickProof, type PickProof } from '@/lib/lotto/proof';
import { buildExtractionExplanation, explainGame } from '@/lib/lotto/extractionExplain';
import { estimateFilteredSpace, spaceFiltersFrom } from '@/lib/lotto/spaceEstimator';
import { generatedBeforeTargetDraw } from '@/lib/lotto/drawTiming';
import { ExtractionExplainModal } from './ExtractionExplainModal';
import { SavedPicksModal } from './SavedPicksModal';
import { SpaceExplorerBar } from './SpaceExplorerBar';
import { buildReceiptInputs, gameKey, registeredGameKeys } from '@/lib/lotto/feedback';
import type { FilterConfig, GameResult, Mode, ModeParams, TicketSource } from '@/lib/lotto/types';
import { errorMessage, useData } from './DataProvider';
import { Badge, BallRow, Button, Card, copyText, downloadBlob, ErrorText, InfoTooltip, ProTag, SectionHeader, useToast } from './ui';
import { MarkingModeModal, type MarkingSlip } from './MarkingModeModal';
import { SlipShareModal, type SlipShareSource } from './SlipShareModal';
import { canAccessFeature, getActivePlanStatus } from '@/lib/plan';
import { PresetBar } from './PresetBar';
import { NumberPickerModal } from './NumberPickerModal';
import {
  addCustomGameAutoPlace,
  clearAllSlips,
  clearSlot,
  flattenActiveGames,
  groupIntoSlips,
  removeSlip,
  setSlotGame,
  type PickOrigin,
  type PlacementPayload,
  type Slip,
} from '@/lib/lotto/pickEditor';
import {
  applyPresetWithHistory,
  clearNumbersWithHistory,
  createNumberFilterState,
  editNumberFilterManually,
  hasNumberFilterValues,
  undoNumberFilter,
  type NumberFilterState,
} from '@/lib/lotto/presets';
import { shareTextOrCopy } from '@/lib/lotto/share';
import { formatKstStamp } from '@/lib/lotto/slipShare';
import { termHelp } from '@/lib/manual/content';

const INPUT = 'w-20 rounded-lg border border-slate-300 px-2 py-1 text-sm';
/** 당첨금 희석 회피 옵션을 켰을 때의 최소 Anti-Crowd 점수 */
const ANTI_CROWD_MIN = 70;
const STRATEGY_BAR: Record<Strategy, string> = { A: 'bg-blue-500', B: 'bg-emerald-500', C: 'bg-amber-500' };
const BUDGET_OPTIONS = Array.from({ length: (BUDGET_MAX_KRW - BUDGET_MIN_KRW) / BUDGET_STEP_KRW + 1 }, (_, i) => BUDGET_MIN_KRW + i * BUDGET_STEP_KRW);

export function parseNumberList(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .filter((s) => s.length > 0)
    .map((s) => Number(s));
}

const won = (krw: number) => `${krw.toLocaleString('ko-KR')}원`;

/** 결과 게임 한 개. 용지 번호·슬롯 라벨과 자율 추천일 때의 역할·근거를 함께 가진다. */
interface ShownGame extends GameResult {
  slipIndex: number;
  slotLabel: string;
  roleLabel: string | null;
  rationale: string | null;
  /** 추천으로 받은 번호인지, 직접 입력·수정한 번호인지 */
  origin: PickOrigin;
}

/** 번호 시트를 어떤 목적으로 열었는지 */
type PickerState =
  | { kind: 'add' }
  | { kind: 'slot'; slipIndex: number; slotIndex: number }
  | { kind: 'edit'; slipIndex: number; slotIndex: number; game: ShownGame };

/** 실수로 지운 뒤 되돌릴 수 있도록 지우기 직전 상태를 든다 */
interface UndoState {
  slips: Slip<ShownGame>[] | null;
  message: string;
}

/** 탭을 옮기거나 가이드를 열었다 와도 방금 받은 조합이 남도록 세션에 저장하는 스냅샷 */
const SESSION_RESULT_KEY = 'lotto.v2.recommendation.session';

interface RecommendationSnapshot {
  round: number;
  slotSlips: Slip<ShownGame>[];
  generatedAt: string | null;
  resultEngine: 'auto' | 'manual';
  resultMode: Mode;
  resultAdaptive: boolean;
  extractionNo: number;
  generationNonce: number;
}

/** 용지(1장 = 5게임) 단위로 묶인 결과의 인덱스 목록 */
function groupBySlip(games: ShownGame[]): { slipIndex: number; indices: number[] }[] {
  const map = new Map<number, number[]>();
  games.forEach((g, i) => map.set(g.slipIndex, [...(map.get(g.slipIndex) ?? []), i]));
  return [...map.entries()].map(([slipIndex, indices]) => ({ slipIndex, indices }));
}

function slipsAsNumbers(games: ShownGame[]): SlipGroups {
  return groupBySlip(games).map((s) => s.indices.map((i) => games[i].numbers));
}

function RangeField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: [number, number] | null;
  fallback: [number, number];
  onChange: (v: [number, number] | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} />
        {label}
      </label>
      {value && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <input type="number" inputMode="numeric" className={INPUT} value={value[0]} onChange={(e) => onChange([Number(e.target.value), value[1]])} />
          <span>~</span>
          <input type="number" className={INPUT} value={value[1]} onChange={(e) => onChange([value[0], Number(e.target.value)])} />
        </div>
      )}
    </div>
  );
}

function ScalarField({
  label,
  value,
  fallback,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number | null;
  fallback: number;
  min?: number;
  max?: number;
  onChange: (v: number | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} />
        {label}
      </label>
      {value !== null && (
        <input type="number" inputMode="numeric" className={`${INPUT} mt-2`} min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-bold text-slate-800">{title}</legend>
      {children}
    </fieldset>
  );
}

/** 시스템이 자동 결정한 분석 결과 요약 */
function AutoReport({ plan, profileRounds }: { plan: AutoPilotPlan; profileRounds: number }) {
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

function BudgetPicker({
  value,
  onChange,
  maxKrw,
  multiSlipOpen,
}: {
  value: number;
  onChange: (v: number) => void;
  /** 현재 요금제에서 허용하는 최대 금액 */
  maxKrw: number;
  /** 다중 용지(5,000원 초과) 기능이 열려 있는지 */
  multiSlipOpen: boolean;
}) {
  const layout = budgetLayout(value);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
        예산 선택 (5,000원 단위)
        {maxKrw > BUDGET_MIN_KRW && <ProTag unlocked={multiSlipOpen} />}
      </p>
      <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
        {BUDGET_OPTIONS.map((b) => (
          <button
            key={b}
            type="button"
            disabled={b > maxKrw}
            title={b > maxKrw ? '현재 요금제에서 사용할 수 없는 예산입니다 (Pro 전용)' : undefined}
            onClick={() => onChange(b)}
            className={`rounded-lg border px-1 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
              value === b ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400'
            }`}
          >
            {(b / 1000).toLocaleString('ko-KR')}천
          </button>
        ))}
      </div>
      <p className="text-sm text-slate-700">
        총 <strong>{layout.totalGames}게임</strong> · 영수증 <strong>{layout.slips}장</strong> (5게임/장, A~E)
      </p>
    </div>
  );
}

/** 공유 링크에서 넘어온 조합. token 이 바뀔 때마다 한 번 반영한다. */
export interface RecommenderSeed {
  token: number;
  numbers: number[];
}

export function Recommender({ onOpenFeedback, seed }: { onOpenFeedback?: () => void; seed?: RecommenderSeed | null }) {
  const { draws, latestRound, store, refreshPicks, picks, profile, feedbackLogs, tickets, addTicketsBatch } = useData();
  const [savedOpen, setSavedOpen] = useState(false);
  const defaults = useMemo(() => defaultFilters(draws), [draws]);
  const [toast, notify] = useToast();
  const planStatus = getActivePlanStatus();
  const multiSlipOpen = canAccessFeature('multi_slip_budget', planStatus.tier);
  const markingAllowed = canAccessFeature('store_marking_mode', planStatus.tier);

  /* 자율 분석: 회차 수·최신 회차·복기 기록 수로만 갱신한다 (스펙의 메모이제이션 키). */
  const plan = useMemo<AutoPilotPlan | null>(
    () => (draws.length ? analyzeAndBuildPlan(draws, feedbackLogs) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draws.length, latestRound, feedbackLogs.length],
  );

  /* 공통 입력 */
  const [engine, setEngine] = useState<'auto' | 'manual'>('auto');
  const [budgetKrw, setBudgetKrw] = useState(BUDGET_MIN_KRW);
  // 고정수·제외수 입력값과 프리셋 되돌리기 기록은 한 상태에서만 관리한다 (칩 표시와 실제 값이 어긋나지 않도록).
  const [filterState, setFilterState] = useState<NumberFilterState>(createNumberFilterState);
  const fixedText = filterState.current.fixed;
  const excludedText = filterState.current.excluded;
  const activePresetId = filterState.current.activePresetId;
  /* 추출 회차: 추천 버튼을 누를 때마다 1씩 올라가 시드가 된다. extractionNo 는 마지막으로 뽑은 회차 번호다. */
  const [generationNonce, setGenerationNonce] = useState(0);
  const [extractionNo, setExtractionNo] = useState(0);
  const [antiCrowdOn, setAntiCrowdOn] = useState(false);

  /* 수동 설정 (고급) */
  const [mode, setMode] = useState<Mode>('A');
  const [params, setParams] = useState<ModeParams>(DEFAULT_PARAMS);
  const [includeBonus, setIncludeBonus] = useState(false);
  const [maxIter, setMaxIter] = useState(DEFAULT_MAX_ITER);
  const [filters, setFilters] = useState<FilterConfig>(() => defaultFilters(draws));
  const [applyAdaptive, setApplyAdaptive] = useState(false);

  /* 결과 */
  /* 결과는 슬롯 위치(용지 × A~E)를 그대로 유지한다. 빈 슬롯은 null 로 남고 뒤 게임을 당기지 않는다. */
  const [slotSlips, setSlotSlips] = useState<Slip<ShownGame>[] | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState<Set<number>>(new Set());
  const results = useMemo<ShownGame[] | null>(() => {
    if (!slotSlips) return null;
    const flat = flattenActiveGames(slotSlips);
    return flat.length > 0 ? flat : null;
  }, [slotSlips]);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [resultEngine, setResultEngine] = useState<'auto' | 'manual'>('auto');
  const [resultMode, setResultMode] = useState<Mode>('D');
  const [resultAdaptive, setResultAdaptive] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [shareSlip, setShareSlip] = useState(1);
  const [omrPreview, setOmrPreview] = useState<{ slip: number; url: string } | null>(null);

  /* 구매 등록 */
  const [purchaseRound, setPurchaseRound] = useState<number | null>(null);
  const [purchaseMemo, setPurchaseMemo] = useState('');
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseNotice, setPurchaseNotice] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);

  const fixed = useMemo(() => parseNumberList(fixedText), [fixedText]);
  const excluded = useMemo(() => parseNumberList(excludedText), [excludedText]);
  const conflicts = useMemo(() => validateConstraints(fixed, excluded), [fixed, excluded]);
  const budgetError = validateBudget(budgetKrw);
  const layout = budgetLayout(budgetKrw);
  const target = latestRound + 1;
  /** Anti-Crowd 점수 계산에 쓰는 직전 회차 번호 (최신 회차 기준) */
  const latestNumbers = draws.length ? draws[draws.length - 1].numbers : [];
  // 무결성 코드: 생성 시각 + 대상 회차 + 현재 표시 중인 조합으로 계산한다. 조합을 고치면 코드도 바뀐다.
  const proof = useMemo<PickProof | null>(
    () =>
      results && generatedAt
        ? buildPickProof({
            round: target,
            games: results.map((g) => g.numbers),
            createdAt: generatedAt,
            extraction: extractionNo > 0 ? extractionNo : undefined,
          })
        : null,
    [results, generatedAt, target],
  );
  /* 생성 시각이 목표 회차(최신 회차 + 1) 추첨 전인지. 추첨 시각 기준이라 20:00~20:35 사이 생성도 '추첨 전'이다. */
  const latestDrawDate = draws.length ? draws[draws.length - 1].date : null;
  const generatedBeforeDraw = useMemo(
    () => (generatedAt ? generatedBeforeTargetDraw(generatedAt, latestDrawDate) : false),
    [generatedAt, latestDrawDate],
  );
  const avgRarity = useMemo(
    () => (results && results.length ? results.reduce((sum, g) => sum + scoreAntiCrowd(g.numbers, latestNumbers).score, 0) / results.length : null),
    [results, latestNumbers],
  );
  const spaceEstimate = useMemo(() => {
    try {
      return estimateFilteredSpace(fixed, excluded, spaceFiltersFrom(engine === 'manual' ? filters : null, antiCrowdOn ? ANTI_CROWD_MIN : null), { latestNumbers });
    } catch {
      return null;
    }
  }, [fixed, excluded, engine, filters, antiCrowdOn, latestNumbers]);
  const withProofLine = (text: string) => (proof ? `${text}\n무결성 코드 ${proof.code} (${proof.createdAtKst})` : text);
  function toggleNote(i: number) {
    setNoteOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }
  function noteLines(g: ShownGame): string[] {
    const e = explainGame({ numbers: g.numbers, slotLabel: g.slotLabel, roleLabel: g.roleLabel, origin: g.origin }, latestNumbers);
    return [e.role, e.structure, e.rarity];
  }
  const purchaseTarget = purchaseRound ?? target;
  const registeredKeys = useMemo(() => registeredGameKeys(tickets, purchaseTarget), [tickets, purchaseTarget]);
  const roundOptions = useMemo(
    () => Array.from(new Set([purchaseTarget, ...Array.from({ length: 20 }, (_, i) => latestRound + 1 - i)])),
    [purchaseTarget, latestRound],
  );
  const slips = useMemo(() => (results ? groupBySlip(results) : []), [results]);

  /* 현장 마킹 모드: 모달에 넘길 용지 목록과 열림 상태 */
  const [markingOpen, setMarkingOpen] = useState(false);
  const [markingStart, setMarkingStart] = useState<number | null>(null);
  const markingSlips = useMemo<MarkingSlip[]>(
    () =>
      (slotSlips ?? [])
        .filter((s) => s.slots.some((g) => g !== null))
        .map((s) => ({ slipIndex: s.slipIndex, games: s.slots.map((g) => (g ? g.numbers : null)) })),
    [slotSlips],
  );

  /* 용지 이미지 공유 모달: 비어 있지 않은 용지만 A~E 순서로 넘긴다. */
  const [slipShareOpen, setSlipShareOpen] = useState(false);
  const [slipShareStart, setSlipShareStart] = useState<number | null>(null);
  const slipShareSources = useMemo<SlipShareSource[]>(
    () =>
      (slotSlips ?? [])
        .filter((s) => s.slots.some((g) => g !== null))
        .map((s) => ({ slipNumber: s.slipIndex, slots: s.slots.map((g) => (g ? g.numbers : null)) })),
    [slotSlips],
  );

  /* 결과 카드용: 용지마다 A~E 슬롯을 그대로 펼친다. indices 는 평평한 results 안의 위치(선택·구매 등록에 쓴다). */
  const slotCards = useMemo(
    () =>
      (slotSlips ?? []).map((s) => {
        const cells = s.slots.map((g, slot) => ({
          slot,
          slotLabel: SLOT_LABELS[slot],
          game: g,
          index: g && results ? results.indexOf(g) : -1,
        }));
        return {
          slipIndex: s.slipIndex,
          cells,
          indices: cells.filter((c) => c.index >= 0).map((c) => c.index),
        };
      }),
    [slotSlips, results],
  );


  /* 편집 공통 처리: 결과를 바꾸고, 선택 상태와 공유할 용지 번호를 맞춘다. */
  function commitSlips(next: Slip<ShownGame>[], message?: string) {
    if (slotSlips === null) {
      setResultEngine('manual');
      setResultAdaptive(false);
    }
    setSlotSlips(next);
    setSelected(new Set());
    const first = next[0]?.slipIndex ?? 1;
    setShareSlip((prev) => (next.some((s) => s.slipIndex === prev) ? prev : first));
    if (message) notify(message);
  }

  /** 지우기 직전 상태를 저장한다. 되돌리기 배너가 이 상태로 복구한다. */
  function rememberForUndo(message: string) {
    setUndoState({ slips: slotSlips, message });
  }

  function deleteSlot(slipIndex: number, slotIndex: number) {
    if (!slotSlips) return;
    rememberForUndo(`${slipIndex}장 ${SLOT_LABELS[slotIndex]}줄 비워짐`);
    commitSlips(clearSlot(slotSlips, slipIndex, slotIndex));
  }

  function deleteSlip(slipIndex: number) {
    if (!slotSlips) return;
    rememberForUndo(`${slipIndex}장 전체 삭제됨`);
    commitSlips(removeSlip(slotSlips, slipIndex));
  }

  function deleteAllSlips() {
    if (!slotSlips) return;
    const count = flattenActiveGames(slotSlips).length;
    rememberForUndo(`${count}게임 전체 삭제됨`);
    commitSlips(clearAllSlips());
  }

  function undoDelete() {
    if (!undoState) return;
    const restored = undoState.slips;
    setUndoState(null);
    setSelected(new Set());
    setSlotSlips(restored);
    notify('삭제를 되돌렸습니다.');
  }

  /** 편집 결과를 화면용 게임 객체로 만든다. 직접 입력 게임은 추천 통계 필드가 없으므로 0 으로 둔다. */
  function makeShown(p: PlacementPayload): ShownGame {
    return {
      numbers: p.numbers,
      mode: resultMode,
      relaxLevel: 0,
      attempts: 0,
      violations: [],
      warnings: p.meta.antiCrowd.grade === '희석 주의' ? [...p.meta.antiCrowd.reasons] : [],
      slipIndex: p.slipIndex,
      slotLabel: p.slotLabel,
      roleLabel: p.meta.roleLabel,
      rationale: p.meta.rationale,
      origin: p.meta.origin,
    };
  }

  /** 번호 시트에서 적용을 눌렀을 때. 오류가 있으면 메시지를 돌려주고 시트는 그대로 둔다. */
  function submitPicker(numbers: number[]): string | null {
    if (!picker) return null;
    const base = slotSlips ?? [];
    if (picker.kind === 'add') {
      const r = addCustomGameAutoPlace(base, numbers, draws, makeShown);
      if (r.error) return r.error;
      setUndoState(null);
      commitSlips(r.slips, r.placed ? `${r.placed.slipIndex}장 ${SLOT_LABELS[r.placed.slotIndex]}줄에 내 번호를 넣었습니다.` : '내 번호를 추가했습니다.');
      setPicker(null);
      return null;
    }
    const mode = picker.kind === 'edit' && picker.game.origin !== 'custom' ? 'edited' : 'custom';
    const r = setSlotGame(base, picker.slipIndex, picker.slotIndex, numbers, draws, mode, makeShown);
    if (r.error) return r.error;
    setUndoState(null);
    commitSlips(r.slips, `${picker.slipIndex}장 ${SLOT_LABELS[picker.slotIndex]}줄을 저장했습니다.`);
    setPicker(null);
    return null;
  }

  function openSlipShare(slipIndex: number | null) {
    setSlipShareStart(slipIndex);
    setSlipShareOpen(true);
  }

  function openMarkingMode(slipIndex: number | null) {
    setMarkingStart(slipIndex);
    setMarkingOpen(true);
  }

  async function registerAllFromMarking() {
    if (!results) return;
    setMarkingOpen(false);
    await registerIndices(results.map((_, i) => i));
  }

  /* 현재 요금제 상한을 넘는 예산이 남아 있으면 상한으로 맞춘다. */
  useEffect(() => {
    if (budgetKrw > planStatus.policy.maxBudgetKrw) setBudgetKrw(planStatus.policy.maxBudgetKrw);
  }, [budgetKrw, planStatus.policy.maxBudgetKrw]);

  /* 공유 링크의 조합 중 번호 5개를 수동 설정의 고정수로 채운다 (token 이 바뀔 때마다 한 번). */
  useEffect(() => {
    if (!seed) return;
    setEngine('manual');
    const seededFixed = seed.numbers.slice(0, MAX_FIXED).join(', ');
    setFilterState((s) => editNumberFilterManually(s, seededFixed, s.current.excluded));
    notify('공유받은 조합의 번호 5개를 고정수로 채웠습니다. 나머지 번호를 추천받을 수 있어요.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed?.token]);

  useEffect(() => {
    return () => {
      if (omrPreview) URL.revokeObjectURL(omrPreview.url);
    };
  }, [omrPreview]);

  /* 방금 받은 조합을 세션에서 되살린다. 같은 대상 회차의 스냅샷일 때만 적용하고, 다른 회차면 기다린다. */
  const [resultHydrated, setResultHydrated] = useState(false);
  useEffect(() => {
    let snap: RecommendationSnapshot | null = null;
    try {
      const raw = window.sessionStorage.getItem(SESSION_RESULT_KEY);
      if (raw) snap = JSON.parse(raw) as RecommendationSnapshot;
    } catch {
      snap = null;
    }
    if (snap && snap.round !== target) return;
    if (snap) {
      setSlotSlips(snap.slotSlips);
      setGeneratedAt(snap.generatedAt ? new Date(snap.generatedAt) : null);
      setResultEngine(snap.resultEngine);
      setResultMode(snap.resultMode);
      setResultAdaptive(snap.resultAdaptive);
      setExtractionNo(snap.extractionNo);
      setGenerationNonce(snap.generationNonce);
    }
    setResultHydrated(true);
  }, [target]);

  /* 결과가 바뀔 때마다 스냅샷을 갱신하고, 결과를 비우면 스냅샷도 지운다. 복원 전에는 쓰지 않는다. */
  useEffect(() => {
    if (!resultHydrated) return;
    try {
      if (slotSlips) {
        const snap: RecommendationSnapshot = {
          round: target,
          slotSlips,
          generatedAt: generatedAt ? generatedAt.toISOString() : null,
          resultEngine,
          resultMode,
          resultAdaptive,
          extractionNo,
          generationNonce,
        };
        window.sessionStorage.setItem(SESSION_RESULT_KEY, JSON.stringify(snap));
      } else {
        window.sessionStorage.removeItem(SESSION_RESULT_KEY);
      }
    } catch {
      /* 저장 공간이 막혀 있으면 세션 유지만 포기한다 */
    }
  }, [
    resultHydrated,
    target,
    slotSlips,
    generatedAt,
    resultEngine,
    resultMode,
    resultAdaptive,
    extractionNo,
    generationNonce,
  ]);

  const exportRows: ExportGameRow[] = results
    ? results.map((r, i) => ({ index: i + 1, mode: r.mode, numbers: r.numbers, relaxLevel: r.relaxLevel, warnings: r.warnings }))
    : [];
  const allNumbers = results ? results.map((r) => r.numbers) : [];
  const resultLabel = resultEngine === 'auto' ? '자율분석' : '추천';

  function onGenerate(next: 'auto' | 'manual') {
    // 누를 때마다 추출 회차가 1씩 올라가고, 그 번호가 시드가 되어 같은 조건에서도 새 조합이 나온다.
    const nonce = generationNonce + 1;
    setGenerationNonce(nonce);
    setBusy(true);
    setRunError(null);
    // 긴 계산이 버튼 클릭 응답을 막지 않도록 한 틱 뒤에 실행한다.
    setTimeout(() => {
      try {
        const budgetProblem = validateBudget(budgetKrw);
        if (budgetProblem) throw new LottoConstraintError(budgetProblem);
        const { totalGames } = budgetLayout(budgetKrw);
        let shown: ShownGame[];
        if (next === 'auto') {
          if (!plan) throw new LottoConstraintError('분석할 데이터가 없습니다.');
          const games = generateAutoPilotRecommendations(draws, plan, {
            budgetKrw,
            fixed,
            excluded,
            maxIter: DEFAULT_MAX_ITER,
            seed: extractionSeed(plan.targetRound, nonce),
            minAntiCrowd: antiCrowdOn ? ANTI_CROWD_MIN : undefined,
          });
          shown = games.map((g) => ({
            numbers: g.numbers,
            mode: g.mode,
            relaxLevel: g.relaxLevel,
            attempts: g.attempts,
            violations: g.violations,
            warnings: g.warnings,
            slipIndex: g.slipIndex,
            slotLabel: g.slotLabel,
            roleLabel: g.roleLabel,
            rationale: g.rationale,
            origin: 'recommended' as const,
          }));
          setResultMode('D');
          setResultAdaptive(plan.feedbackApplied.applied);
        } else {
          const runFilters: FilterConfig = { ...filters, maxOverlap: totalGames >= 2 ? filters.maxOverlap : null };
          const out = generateGames(draws, {
            mode,
            nGames: totalGames,
            params,
            fixed,
            excluded,
            filters: runFilters,
            maxIter,
            includeBonus,
            seed: extractionSeed(plan?.targetRound ?? 0, nonce),
            adaptive: profile,
            applyAdaptiveProfile: applyAdaptive,
            extraViolations: antiCrowdOn
              ? (nums: number[]) =>
                  scoreAntiCrowd(nums, latestNumbers).score < ANTI_CROWD_MIN ? [`Anti-Crowd ${ANTI_CROWD_MIN}점 미만`] : []
              : undefined,
          });
          shown = out.map((g, i) => ({
            ...g,
            slipIndex: Math.floor(i / SLIP_GAMES) + 1,
            slotLabel: SLOT_LABELS[i % SLIP_GAMES],
            roleLabel: null,
            rationale: null,
            origin: 'recommended' as const,
          }));
          setResultMode(mode);
          setResultAdaptive(mode === 'D' || applyAdaptive);
        }
        setSlotSlips(groupIntoSlips(shown));
        setGeneratedAt(new Date());
        setExtractionNo(nonce);
        notify(`새로운 조합을 생성했습니다 · ${nonce}회차 추출`);
        setNoteOpen(new Set());
        setUndoState(null);
        setResultEngine(next);
        setEngine(next);
        setSelected(new Set());
        setCollapsed(new Set());
        setShareSlip(1);
        setPurchaseNotice(null);
      } catch (e) {
        setSlotSlips(null);
        setUndoState(null);
        setRunError(e instanceof LottoConstraintError ? e.message : errorMessage(e));
      } finally {
        setBusy(false);
      }
    }, 20);
  }

  function rerollAuto() {
    onGenerate('auto');
  }

  function returnToAuto() {
    onGenerate('auto');
  }

  function showOmr(slipIndex: number) {
    if (!results) return;
    const games = results.filter((g) => g.slipIndex === slipIndex).map((g) => g.numbers);
    renderOmrSheet(games, target)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        setOmrPreview((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { slip: slipIndex, url };
        });
        setShareSlip(slipIndex);
      })
      .catch((e) => notify(errorMessage(e)));
  }

  async function onCopy(kind: 'memo' | 'kakao' | 'link') {
    if (!results) return;
    const text =
      kind === 'memo'
        ? withProofLine(formatReceiptMemo(target, resultMode, slipsAsNumbers(results)))
        : kind === 'kakao'
          ? withProofLine(formatReceiptKakao(target, resultMode, slipsAsNumbers(results)))
          : buildShareUrl(window.location.origin, window.location.pathname, { round: target, mode: resultMode, games: allNumbers });
    const ok = await copyText(text);
    notify(ok ? (kind === 'link' ? '공유 링크를 복사했습니다.' : '클립보드에 복사했습니다.') : '복사에 실패했습니다.');
  }

  /** 카카오톡 공유: 모바일은 OS 공유 시트, 그 밖에는 클립보드 복사 */
  async function onShareKakao() {
    if (!results) return;
    const text = withProofLine(formatReceiptKakao(target, resultMode, slipsAsNumbers(results)));
    const outcome = await shareTextOrCopy(text, `로또 ${target}회 추천 번호`);
    if (outcome === 'copied') notify('공유 기능이 없어 클립보드에 복사했습니다.');
    if (outcome === 'failed') notify('공유하지 못했습니다. 브라우저 권한을 확인해 주세요.');
  }

  async function onPng(kind: 'card' | 'omr') {
    if (!results) return;
    const games = results.filter((g) => g.slipIndex === shareSlip).map((g) => g.numbers);
    if (games.length === 0) return;
    try {
      const blob =
        kind === 'card'
          ? await renderShareCard({ round: target, mode: resultMode, games })
          : await renderOmrSheet(games, target);
      downloadBlob(blob, `lotto-${target}-slip${shareSlip}-${kind}.png`);
      notify('PNG 파일을 저장했습니다.');
    } catch (e) {
      notify(errorMessage(e));
    }
  }

  async function onDownload(kind: 'xlsx' | 'txt') {
    if (!results) return;
    if (kind === 'xlsx') {
      downloadBlob(await gamesToXlsxBlob(exportRows), `lotto-${target}-games.xlsx`);
    } else {
      downloadBlob(textBlob(gamesToText(target, exportRows)), `lotto-${target}-games.txt`);
    }
  }

  async function onSave() {
    if (!results || !store) return;
    try {
      for (const numbers of allNumbers) {
        await store.addPick({ targetRound: target, mode: resultMode, numbers, memo: '' });
      }
      await refreshPicks();
      notify(`${allNumbers.length}개 게임을 보관함에 저장했습니다.`, {
        label: '보관함 바로 보기 →',
        onClick: () => setSavedOpen(true),
      });
    } catch (e) {
      notify(errorMessage(e));
    }
  }

  /** 선택한 게임을 실제 용지 단위로 나눠 영수증으로 저장한다. 같은 회차의 중복 게임은 건너뛴다. */
  async function registerIndices(indices: number[]) {
    if (!results || indices.length === 0) return;
    const picked = [...indices].sort((a, b) => a - b).map((i) => results[i]);
    const built = buildReceiptInputs({
      round: purchaseTarget,
      source: `mode_${resultMode}` as TicketSource,
      selected: picked.map((g) => ({ numbers: g.numbers, slipIndex: g.slipIndex })),
      existing: tickets,
      userMemo: purchaseMemo.trim(),
      autoLabel: resultLabel,
    });
    if (built.inputs.length === 0) {
      setPurchaseNotice({ text: `${purchaseTarget}회 구매 내역에 이미 등록된 조합이라 추가하지 않았습니다.`, tone: 'warn' });
      return;
    }
    setPurchaseBusy(true);
    setPurchaseNotice(null);
    try {
      const r = await addTicketsBatch(
        built.inputs.map((x) => ({ ...x, source: x.source, gameSources: null })),
      );
      const extra = r.skippedGames > 0 ? ` (중복 ${r.skippedGames}게임 제외)` : '';
      setPurchaseNotice({
        text: `영수증 ${r.addedTickets}장 (${r.addedGames}게임 · ${won(r.totalCost)})이 ${purchaseTarget}회 구매 내역에 등록되었습니다.${extra}`,
        tone: 'ok',
      });
      setSelected(new Set());
    } catch (e) {
      setPurchaseNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setPurchaseBusy(false);
    }
  }

  function toggleSelected(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function toggleSlipSelection(indices: number[], registered: Set<number>) {
    const selectable = indices.filter((i) => !registered.has(i));
    setSelected((prev) => {
      const next = new Set(prev);
      const allOn = selectable.length > 0 && selectable.every((i) => next.has(i));
      for (const i of selectable) {
        if (allOn) next.delete(i);
        else next.add(i);
      }
      return next;
    });
  }

  const registeredIndices = useMemo(() => {
    const set = new Set<number>();
    results?.forEach((g, i) => {
      if (registeredKeys.has(gameKey(g.numbers))) set.add(i);
    });
    return set;
  }, [results, registeredKeys]);

  const runDisabled = busy || draws.length === 0 || conflicts.length > 0 || budgetError !== null || (engine === 'auto' && !plan);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="추천 받기"
        description="예산을 고르면 자동 분석으로 번호 세트를 만들고, 구매 등록과 저장·공유까지 이어서 할 수 있습니다."
      />

      {plan && <AutoReport plan={plan} profileRounds={profile?.roundsUsed ?? 0} />}

      {/* 1. 예산 · 자동 추천 */}
      <Card title={engine === 'auto' ? '1. 자율 분석 추천 (자동)' : '1. 수동 설정 적용 중'}>
        <div className="space-y-4">
          <BudgetPicker
            value={budgetKrw}
            onChange={setBudgetKrw}
            maxKrw={planStatus.policy.maxBudgetKrw}
            multiSlipOpen={multiSlipOpen}
          />
          {budgetError && <ErrorText>{budgetError}</ErrorText>}

          <PresetBar
            draws={draws}
            fixed={fixed}
            excluded={excluded}
            onApply={(nextFixed, nextExcluded) => {
              setFilterState((s) => editNumberFilterManually(s, nextFixed.join(', '), nextExcluded.join(', ')));
            }}
            notify={notify}
            activePresetId={activePresetId}
            onPresetTap={(presetId, nextFixed, nextExcluded) => {
              setFilterState((s) =>
                applyPresetWithHistory(s, presetId, nextFixed.join(', '), nextExcluded.join(', ')),
              );
            }}
            canUndo={filterState.prevSnapshot !== null}
            onUndo={() => {
              setFilterState((s) => undoNumberFilter(s));
              notify('직전 고정수·제외수 상태로 되돌렸습니다.');
            }}
            hasValues={hasNumberFilterValues(filterState)}
            onClear={() => {
              setFilterState((s) => clearNumbersWithHistory(s));
              notify('고정수·제외수를 모두 비웠습니다. 되돌리기로 복구할 수 있어요.');
            }}
          />

          <div className="grid gap-3 md:grid-cols-2">
            <Section title={`고정수 (최대 ${MAX_FIXED}개, 선택)`}>
              <input
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="예: 7, 14, 21"
                value={fixedText}
                onChange={(e) => setFilterState((s) => editNumberFilterManually(s, e.target.value, s.current.excluded))}
              />
            </Section>
            <Section title={`제외수 (최대 ${MAX_EXCLUDED}개, 선택)`}>
              <input
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="예: 13, 42"
                value={excludedText}
                onChange={(e) => setFilterState((s) => editNumberFilterManually(s, s.current.fixed, e.target.value))}
              />
            </Section>
          </div>
          {conflicts.length > 0 && (
            <div className="space-y-1">
              {conflicts.map((c) => (
                <ErrorText key={c}>{c}</ErrorText>
              ))}
            </div>
          )}

          <SpaceExplorerBar estimate={spaceEstimate} />

          <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
            <input type="checkbox" checked={antiCrowdOn} onChange={(e) => setAntiCrowdOn(e.target.checked)} />
            당첨금 희석 회피 우선 (Anti-Crowd {ANTI_CROWD_MIN}점 이상만 추천)
            <span className="text-xs font-normal text-slate-500">대중이 많이 고르는 패턴을 자동으로 피합니다</span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            {engine === 'auto' ? (
              <Button variant="primary" disabled={runDisabled} onClick={() => onGenerate('auto')} className="px-5 py-3 text-base">
                {busy ? '생성 중…' : `${won(budgetKrw)} (${layout.slips}장 · ${layout.totalGames}게임) 자동 분석 추천받기`}
              </Button>
            ) : (
              <Button onClick={returnToAuto} disabled={busy || !plan} className="px-5 py-3 text-base">
                시스템 자동 분석으로 복귀
              </Button>
            )}
            {results && engine === 'auto' && (
              <Button onClick={rerollAuto} disabled={busy}>
                다른 조합 다시 뽑기
              </Button>
            )}
            <Button onClick={() => setPicker({ kind: 'add' })} disabled={busy}>
              + 내 번호 직접 추가
            </Button>
          </div>
          {runError && <ErrorText>{runError}</ErrorText>}
        </div>
      </Card>

      {/* 2. 고급 설정 (수동, 접힘) */}
      <details className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <summary className="cursor-pointer text-sm font-bold text-slate-800">고급 설정: 전략·가중치 직접 조정 (전문가용)</summary>
        <div className="mt-4 space-y-4">
          <p className="text-xs text-slate-600">
            아래 설정은 사용자가 직접 지정한 전략으로 생성합니다. 예산과 영수증 분할 등록은 자동 추천과 동일하게 적용됩니다.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {(['A', 'B', 'C', 'D'] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-xl border p-3 text-left text-sm transition ${
                  mode === m ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <span className="block font-bold">{MODE_LABEL[m]}</span>
                <span className="text-xs text-slate-500">
                  {m === 'A' && '빈도와 미출현 가중치를 섞은 선형 확률'}
                  {m === 'B' && '오래 나오지 않은 번호에 가중치 (콜드 넘버)'}
                  {m === 'C' && '직전 회차 번호의 다음 번호 전이 확률 (마르코프)'}
                  {m === 'D' && 'A·B·C 를 학습된 모드 신뢰도로 섞고 구간·합계 보정을 적용'}
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {mode === 'A' && (
              <Section title="빈도 가중 비율 (alpha)">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={params.alpha}
                  onChange={(e) => setParams((p) => ({ ...p, alpha: Number(e.target.value) }))}
                  className="w-full"
                />
                <p className="text-sm text-slate-600">alpha = {params.alpha.toFixed(2)} (1에 가까우면 빈도, 0에 가까우면 미출현 가중치)</p>
              </Section>
            )}
            {mode === 'B' && (
              <Section title="콜드 넘버 가중 방식">
                <select
                  className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
                  value={params.coldScheme}
                  onChange={(e) => setParams((p) => ({ ...p, coldScheme: e.target.value as ModeParams['coldScheme'] }))}
                >
                  <option value="sqrt">√ 완화 (기본)</option>
                  <option value="exp">지수 감쇠 (τ)</option>
                </select>
                {params.coldScheme === 'exp' && (
                  <label className="flex items-center gap-2 text-sm">
                    τ
                    <input
                      type="number" inputMode="numeric"
                      min={0.1}
                      step={0.5}
                      className={INPUT}
                      value={params.coldTau}
                      onChange={(e) => setParams((p) => ({ ...p, coldTau: Number(e.target.value) }))}
                    />
                  </label>
                )}
              </Section>
            )}
            {mode === 'C' && (
              <Section title="마르코프 스무딩 · 유사도 보정">
                <label className="flex items-center gap-2 text-sm">
                  라플라스 스무딩
                  <input
                    type="number" inputMode="numeric"
                    min={0.01}
                    step={0.5}
                    className={INPUT}
                    value={params.smoothing}
                    onChange={(e) => setParams((p) => ({ ...p, smoothing: Number(e.target.value) }))}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  유사도 보정 강도
                  <input
                    type="number" inputMode="numeric"
                    min={0}
                    step={0.5}
                    className={INPUT}
                    value={params.similarityBoost}
                    onChange={(e) => setParams((p) => ({ ...p, similarityBoost: Number(e.target.value) }))}
                  />
                </label>
              </Section>
            )}
            <Section title="누적 학습 · 고급 옵션">
              <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-emerald-900">
                <input type="checkbox" checked={mode === 'D' || applyAdaptive} disabled={mode === 'D'} onChange={(e) => setApplyAdaptive(e.target.checked)} />
                누적 오답 학습 보정 적용
                {profile && profile.roundsUsed > 0 ? (
                  <Badge tone="green">학습 {profile.roundsUsed}회 반영</Badge>
                ) : (
                  <Badge tone="slate">학습 이력 없음 · 균형 기준</Badge>
                )}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={includeBonus} onChange={(e) => setIncludeBonus(e.target.checked)} />
                보너스 번호도 빈도·미출현 집계에 포함
              </label>
              <label className="flex items-center gap-2 text-sm">
                max_iter (게임당 단계별 최대 시도)
                <input
                  type="number" inputMode="numeric"
                  min={1}
                  max={100000}
                  className={INPUT}
                  value={maxIter}
                  onChange={(e) => setMaxIter(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
            </Section>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <RangeField label="합계 범위" value={filters.sumRange} fallback={defaults.sumRange ?? [100, 175]} onChange={(v) => setFilters((f) => ({ ...f, sumRange: v }))} />
            <RangeField label="홀수 개수 범위" value={filters.oddRange} fallback={[1, 5]} onChange={(v) => setFilters((f) => ({ ...f, oddRange: v }))} />
            <RangeField label="저번호(1~22) 개수 범위" value={filters.lowRange} fallback={[1, 5]} onChange={(v) => setFilters((f) => ({ ...f, lowRange: v }))} />
            <ScalarField label="최소 AC값" value={filters.minAc} fallback={7} min={0} max={10} onChange={(v) => setFilters((f) => ({ ...f, minAc: v }))} />
            <ScalarField label="최대 연번 쌍 수" value={filters.maxConsecutive} fallback={2} min={0} max={5} onChange={(v) => setFilters((f) => ({ ...f, maxConsecutive: v }))} />
            <ScalarField label="게임 간 최대 중복 번호 수" value={filters.maxOverlap} fallback={3} min={0} max={5} onChange={(v) => setFilters((f) => ({ ...f, maxOverlap: v }))} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" disabled={runDisabled} onClick={() => onGenerate('manual')}>
              {busy ? '생성 중…' : `수동 설정 적용 (${won(budgetKrw)} · ${layout.totalGames}게임)`}
            </Button>
            {engine === 'manual' && (
              <Button onClick={returnToAuto} disabled={busy || !plan}>
                시스템 자동 분석으로 복귀
              </Button>
            )}
          </div>
        </div>
      </details>

      {results && <div className="h-28 md:hidden" aria-hidden="true" />}
      {results && (
        <div className="fixed inset-x-0 bottom-[calc(56px_+_env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white p-2 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] md:hidden">
          <div className="mx-auto flex max-w-md gap-2">
            <Button
              variant="primary"
              className="min-h-[48px] flex-1"
              onClick={() => registerIndices([...selected])}
              disabled={purchaseBusy || selected.size === 0}
            >
              {selected.size > 0 ? `선택 ${selected.size}게임 영수증 등록` : '게임을 선택하세요'}
            </Button>
            <Button className="min-h-[48px] flex-1" onClick={() => openMarkingMode(null)} disabled={!markingAllowed}>
              현장 마킹 모드
            </Button>
          </div>
        </div>
      )}

      <MarkingModeModal
        open={markingOpen && markingSlips.length > 0}
        round={target}
        slips={markingSlips}
        startSlipIndex={markingStart}
        onClose={() => setMarkingOpen(false)}
        onRegisterAll={registerAllFromMarking}
        onShareSlip={(slipIndex) => openSlipShare(slipIndex)}
      />

      <SlipShareModal
        open={slipShareOpen && slipShareSources.length > 0}
        round={target}
        slips={slipShareSources}
        startSlipNumber={slipShareStart}
        generatedAtKst={generatedAt ? formatKstStamp(generatedAt) : null}
        onClose={() => setSlipShareOpen(false)}
      />

      {picker && (
        <NumberPickerModal
          title={
            picker.kind === 'add'
              ? '내 번호 추가'
              : picker.kind === 'edit'
                ? `${picker.slipIndex}장 ${SLOT_LABELS[picker.slotIndex]}줄 수정`
                : `${picker.slipIndex}장 ${SLOT_LABELS[picker.slotIndex]}줄 채우기`
          }
          initialNumbers={picker.kind === 'edit' ? picker.game.numbers : []}
          draws={draws}
          submitLabel={picker.kind === 'add' ? '내 번호 추가' : '이 슬롯에 적용'}
          onClose={() => setPicker(null)}
          onSubmit={submitPicker}
        />
      )}

      <SavedPicksModal open={savedOpen} onClose={() => setSavedOpen(false)} />

      {explainOpen && results && (
        <ExtractionExplainModal
          open
          onClose={() => setExplainOpen(false)}
          proof={proof}
          stages={buildExtractionExplanation({
            mode: resultEngine,
            plan: resultEngine === 'auto' ? plan : null,
            draws,
            games: results.map((g) => ({ numbers: g.numbers, slotLabel: g.slotLabel, roleLabel: g.roleLabel, origin: g.origin })),
            fixed,
            excluded,
            minAntiCrowd: antiCrowdOn ? ANTI_CROWD_MIN : null,
            proof,
            targetRound: target,
          })}
        />
      )}

      {/* 3. 결과 */}
      {(results || undoState) && (
        <Card
          title={`추천 결과 · ${target}회 대상 · ${(results ?? []).length}게임 · ${slips.length}장`}
          action={
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setPicker({ kind: 'add' })}>+ 내 번호 추가</Button>
              <Button onClick={deleteAllSlips} disabled={!results}>전체 삭제</Button>
              <span className="inline-flex items-center gap-1.5">
                <Button
                  variant="primary"
                  onClick={() => openMarkingMode(null)}
                  disabled={!markingAllowed}
                  title={markingAllowed ? '복권방에서 화면을 보며 용지에 마킹합니다' : 'Pro 요금제에서 사용할 수 있습니다'}
                >
                  현장 마킹 모드
                </Button>
                <ProTag unlocked={markingAllowed} />
              </span>
              <Button onClick={() => onCopy('memo')}>메모 복사</Button>
              <Button onClick={() => onCopy('kakao')}>카카오톡 복사</Button>
              <Button onClick={onShareKakao}>공유하기</Button>
              <Button onClick={() => onCopy('link')}>공유 링크</Button>
              <Button variant="primary" onClick={onSave} disabled={!store}>
                보관함 저장
              </Button>
              <Button onClick={() => setSavedOpen(true)} aria-label={`보관함 열기, 저장 ${picks.length}건`}>
                보관함
                <span className="ml-1 rounded-full bg-slate-900 px-1.5 text-[11px] leading-5 text-white">{picks.length}</span>
              </Button>
              <Button onClick={() => onDownload('xlsx')}>xlsx</Button>
              <Button onClick={() => onDownload('txt')}>txt</Button>
            </div>
          }
        >
          {resultAdaptive && (
            <p className="mb-3 text-xs text-emerald-800">
              ✓ 누적 학습 보정 적용됨 · {resultEngine === 'auto' ? '자율 분석 계획에 반영' : '수동 설정'}
            </p>
          )}

          {avgRarity !== null && proof && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
              <span>1~{latestRound.toLocaleString('ko-KR')}회 실측 데이터 반영</span>
              <span aria-hidden="true">·</span>
              <span>평균 희소 점수 {avgRarity.toFixed(0)}점</span>
              <span aria-hidden="true">·</span>
              <span>{generatedBeforeDraw ? '추첨 전 생성 기록 완료' : '생성 기록 완료 (추첨 이후 생성)'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{proof.code}</span>
              <span aria-hidden="true">·</span>
              <span>{extractionNo}회차 추출</span>
              <Button className="ml-auto" onClick={() => setExplainOpen(true)}>
                어떻게 추출됐나요?
              </Button>
            </div>
          )}

          {undoState && (
            <div role="status" className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 shadow-sm">
              <span>{undoState.message}</span>
              <Button onClick={undoDelete}>↩ 삭제 취소</Button>
            </div>
          )}

          {(slotSlips ?? []).length === 0 && (
            <p className="mb-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
              모든 게임을 비웠습니다. [+ 내 번호 추가]로 직접 넣거나 삭제 취소로 되돌릴 수 있어요.
            </p>
          )}

          {/* 용지 빠른 이동 · 전체 펼치기 */}
          {slips.length > 1 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              {slips.map((s) => (
                <a key={s.slipIndex} href={`#slip-${s.slipIndex}`} className="rounded-full border border-slate-300 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-100">
                  {s.slipIndex}장
                </a>
              ))}
              <Button onClick={() => setCollapsed(new Set())}>전체 펼치기</Button>
              <Button onClick={() => setCollapsed(new Set(slips.map((s) => s.slipIndex)))}>전체 접기</Button>
            </div>
          )}

          {/* 구매 등록 바 */}
          <div className="mb-3 space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-sm">
                <span className="block font-semibold text-slate-700">구매 회차</span>
                <select
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                  value={purchaseTarget}
                  onChange={(e) => setPurchaseRound(Number(e.target.value))}
                >
                  {roundOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}회{r > latestRound ? ' (추첨 대기)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex-1 space-y-1 text-sm">
                <span className="block font-semibold text-slate-700">구매 메모 (선택)</span>
                <input
                  className="w-full min-w-[12rem] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                  value={purchaseMemo}
                  onChange={(e) => setPurchaseMemo(e.target.value)}
                  placeholder="예: 집 앞 판매점"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                disabled={purchaseBusy || selected.size === 0}
                onClick={() => registerIndices([...selected])}
              >
                {purchaseBusy
                  ? '등록 중…'
                  : `선택한 ${selected.size}게임 · ${Math.ceil(selected.size / SLIP_GAMES)}장 영수증 분할 등록 (${won(selected.size * COST_PER_GAME)})`}
              </Button>
              <Button onClick={() => setSelected(new Set((results ?? []).map((_, i) => i).filter((i) => !registeredIndices.has(i))))}>
                전체 선택
              </Button>
              <Button onClick={() => setSelected(new Set())}>선택 해제</Button>
              <span className="text-xs text-slate-600">
                출처 {resultLabel} · 모드 {resultMode} · 1게임 {won(COST_PER_GAME)}
              </span>
            </div>
            {purchaseNotice && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={purchaseNotice.tone === 'ok' ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>{purchaseNotice.text}</span>
                {purchaseNotice.tone === 'ok' && onOpenFeedback && <Button onClick={onOpenFeedback}>구매 복기 & 학습 탭으로 이동</Button>}
              </div>
            )}
          </div>

          {/* 용지 PNG · OMR 미리보기 */}
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm">
            <span className="font-semibold text-slate-700">용지 선택</span>
            <select className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={shareSlip} onChange={(e) => setShareSlip(Number(e.target.value))}>
              {slips.map((s) => (
                <option key={s.slipIndex} value={s.slipIndex}>
                  {s.slipIndex}장 ({s.indices.length}게임)
                </option>
              ))}
            </select>
            <Button onClick={() => onPng('card')}>결과 카드 PNG</Button>
            <Button onClick={() => onPng('omr')}>OMR 가이드 PNG</Button>
            <Button onClick={() => showOmr(shareSlip)}>OMR 미리보기</Button>
            <Button variant="primary" onClick={() => openSlipShare(shareSlip)} disabled={slipShareSources.length === 0}>
              용지 이미지 공유
            </Button>
            {omrPreview && omrPreview.slip === shareSlip && (
              // 생성된 OMR 가이드 미리보기 (blob URL)
              // eslint-disable-next-line @next/next/no-img-element
              <img src={omrPreview.url} alt={`${shareSlip}장 OMR 가이드`} className="max-h-64 rounded-lg border border-slate-200" />
            )}
          </div>

          <div className="space-y-4">
            {slotCards.map((slip) => {
              const slipRegistered = slip.indices.every((i) => registeredIndices.has(i));
              const selectableHere = slip.indices.filter((i) => !registeredIndices.has(i));
              const slipSelected = selectableHere.length > 0 && selectableHere.every((i) => selected.has(i));
              const isCollapsed = collapsed.has(slip.slipIndex);
              return (
                <section key={slip.slipIndex} id={`slip-${slip.slipIndex}`} className="scroll-mt-4 rounded-2xl border-2 border-slate-300 bg-white p-3">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label={`${slip.slipIndex}장 5게임 선택`}
                        checked={slipSelected}
                        disabled={selectableHere.length === 0}
                        onChange={() => toggleSlipSelection(slip.indices, registeredIndices)}
                      />
                      이 용지 {slip.indices.length}게임 선택/해제
                    </label>
                    <span className="text-sm font-bold text-slate-800">
                      {slip.slipIndex}장 · {slip.indices.length}게임 ({won(slip.indices.length * COST_PER_GAME)})
                    </span>
                    {slipRegistered ? (
                      <Badge tone="green">1장 등록 완료</Badge>
                    ) : null}
                    <span className="ml-auto flex flex-wrap gap-2">
                      <Button
                        onClick={() => openMarkingMode(slip.slipIndex)}
                        disabled={!markingAllowed}
                        title={markingAllowed ? undefined : 'Pro 요금제에서 사용할 수 있습니다'}
                      >
                        현장 마킹
                      </Button>
                      <Button onClick={() => openSlipShare(slip.slipIndex)}>용지 공유</Button>
                      <Button onClick={() => showOmr(slip.slipIndex)}>이 용지 OMR 보기</Button>
                      <Button onClick={() => registerIndices(selectableHere)} disabled={purchaseBusy || selectableHere.length === 0}>
                        이 용지 1장 구매 등록
                      </Button>
                      <Button onClick={() => setCollapsed((prev) => {
                        const next = new Set(prev);
                        if (next.has(slip.slipIndex)) next.delete(slip.slipIndex);
                        else next.add(slip.slipIndex);
                        return next;
                      })}>
                        {isCollapsed ? '펼치기' : '접기'}
                      </Button>
                      <Button onClick={() => deleteSlip(slip.slipIndex)}>이 용지 삭제</Button>
                    </span>
                  </div>

                  {!isCollapsed && (
                    <div className="space-y-3">
                      {slip.cells.map((cell) => {
                        if (!cell.game || cell.index < 0) {
                          return (
                            <div
                              key={`empty-${slip.slipIndex}-${cell.slot}`}
                              className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3"
                            >
                              <Badge tone="slate">{cell.slotLabel} · 비어 있음 (건너뛰기)</Badge>
                              <span className="ml-auto">
                                <Button onClick={() => setPicker({ kind: 'slot', slipIndex: slip.slipIndex, slotIndex: cell.slot })}>
                                  + 내 번호 채우기
                                </Button>
                              </span>
                            </div>
                          );
                        }
                        const g = cell.game;
                        const i = cell.index;
                        const m = gameMetrics(g.numbers);
                        const ac = scoreAntiCrowd(g.numbers, latestNumbers);
                        const registered = registeredIndices.has(i);
                        return (
                          <div key={i} className="rounded-xl border border-slate-200 p-3">
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                              <input
                                type="checkbox"
                                className="h-4 w-4"
                                aria-label={`${g.slipIndex}장 ${g.slotLabel} 게임 선택`}
                                checked={selected.has(i)}
                                disabled={registered}
                                onChange={() => toggleSelected(i)}
                              />
                              <Badge tone="slate">슬롯 {g.slotLabel}</Badge>
                              {g.roleLabel && <Badge tone="blue">{g.roleLabel}</Badge>}
                              {g.relaxLevel === 0 ? (
                                <Badge tone="green">모든 조건 충족</Badge>
                              ) : (
                                <Badge tone="amber">조건 완화 {g.relaxLevel}단계</Badge>
                              )}
                              <Badge tone={ac.grade === '희소 우수' ? 'green' : ac.grade === '보통' ? 'slate' : 'red'}>
                                {ac.grade} {ac.score}점
                              </Badge>
                              <InfoTooltip title="희소 점수 (Anti-Crowd)" text={termHelp('희소 점수 (Anti-Crowd)')} />
                              <span className="ml-auto flex flex-wrap items-center gap-2">
                                <Button onClick={() => setPicker({ kind: 'edit', slipIndex: slip.slipIndex, slotIndex: cell.slot, game: g })}>
                                  수정
                                </Button>
                                <Button onClick={() => deleteSlot(slip.slipIndex, cell.slot)}>삭제</Button>
                                {registered ? (
                                  <Badge tone="amber">이미 구매 기록에 있는 조합 ({purchaseTarget}회)</Badge>
                                ) : (
                                  <Button onClick={() => registerIndices([i])} disabled={purchaseBusy}>
                                    구매 등록
                                  </Button>
                                )}
                              </span>
                            </div>
                            <BallRow numbers={g.numbers} />
                            <p className="mt-2 text-xs text-slate-600">
                              합 {m.sum} · 홀{m.odd}:짝{m.even} · 저{m.low}:고{m.high} · AC {m.ac} · 연번 {m.consecutive}쌍
                            </p>
                            {g.rationale && <p className="mt-1 text-xs text-slate-500">근거: {g.rationale}</p>}
                            <button
                              type="button"
                              aria-expanded={noteOpen.has(i)}
                              onClick={() => toggleNote(i)}
                              className="mt-1 min-h-[44px] text-xs font-semibold text-blue-700 underline decoration-dotted underline-offset-4"
                            >
                              [근거] {noteOpen.has(i) ? '접기' : '보기'}
                            </button>
                            {noteOpen.has(i) && (
                              <ul className="mt-1 space-y-1 rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                                {noteLines(g).map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                            )}
                            {g.violations.length > 0 && (
                              <p className="mt-1 text-xs font-semibold text-rose-600">
                                max_iter 안에 조건을 만족하지 못해 위반이 가장 적은 조합입니다: {g.violations.join(', ')}
                              </p>
                            )}
                            {g.warnings.map((w) => (
                              <p key={w} className="mt-1 text-xs text-amber-700">
                                ⓘ {w}
                              </p>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {proof && (
            <p className="mt-3 text-xs text-slate-500">
              무결성 코드 <span className="font-mono font-semibold text-slate-700">{proof.code}</span> · 생성 {proof.createdAtKst} · 조합을 고치면 코드도 달라집니다.
            </p>
          )}
          <p className="mt-3 text-xs text-slate-500">
            로또는 매 회차 독립 추첨입니다. 이 결과는 통계 조건을 맞춘 참고용 조합이며 당첨을 보장하지 않습니다.
          </p>
        </Card>
      )}

      {toast}
    </div>
  );
}
