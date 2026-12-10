'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { gameMetrics } from '@/lib/lotto/analytics';
import { COST_PER_GAME, DEFAULT_MAX_ITER, MAX_EXCLUDED, MAX_FIXED, MODE_LABEL } from '@/lib/lotto/constants';
import {
  DEFAULT_PARAMS,
  defaultFilters,
  generateGames,
  LottoConstraintError,
  validateConstraints,
} from '@/lib/lotto/recommender';
import { buildShareUrl, formatKakao, formatMemo, renderOmrSheet, renderShareCard } from '@/lib/lotto/share';
import { gamesToText, gamesToXlsxBlob, textBlob, type ExportGameRow } from '@/lib/lotto/export';
import { gameKey, registeredGameKeys } from '@/lib/lotto/feedback';
import type { FilterConfig, GameResult, Mode, ModeParams, TicketSource } from '@/lib/lotto/types';
import { errorMessage, useData } from './DataProvider';
import { Badge, BallRow, Button, Card, copyText, downloadBlob, ErrorText, useToast } from './ui';

const INPUT = 'w-20 rounded-lg border border-slate-300 px-2 py-1 text-sm';

export function parseNumberList(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .filter((s) => s.length > 0)
    .map((s) => Number(s));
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
          <input
            type="number"
            className={INPUT}
            value={value[0]}
            onChange={(e) => onChange([Number(e.target.value), value[1]])}
          />
          <span>~</span>
          <input
            type="number"
            className={INPUT}
            value={value[1]}
            onChange={(e) => onChange([value[0], Number(e.target.value)])}
          />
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
        <input
          type="number"
          className={`${INPUT} mt-2`}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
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

export function Recommender({ onOpenFeedback }: { onOpenFeedback?: () => void }) {
  const { draws, latestRound, store, refreshPicks, profile, tickets, addTicket } = useData();
  const defaults = useMemo(() => defaultFilters(draws), [draws]);
  const [toast, notify] = useToast();

  const [mode, setMode] = useState<Mode>('A');
  const [params, setParams] = useState<ModeParams>(DEFAULT_PARAMS);
  const [nGames, setNGames] = useState(5);
  const [fixedText, setFixedText] = useState('');
  const [excludedText, setExcludedText] = useState('');
  const [includeBonus, setIncludeBonus] = useState(false);
  const [maxIter, setMaxIter] = useState(DEFAULT_MAX_ITER);
  const [filters, setFilters] = useState<FilterConfig>(() => defaultFilters(draws));
  const [results, setResults] = useState<GameResult[] | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** A·B·C 에도 누적 학습 보정을 적용할지 여부. 모드 D 는 항상 적용된다. */
  const [applyAdaptive, setApplyAdaptive] = useState(false);
  /** 마지막 생성 결과에 보정이 적용되었는지와 그때 반영된 회차 수. 적용 안 했으면 null. */
  const [resultAdaptive, setResultAdaptive] = useState<number | null>(null);
  /** 마지막 생성 결과의 모드 (구매 출처 mode_X 로 기록한다) */
  const [resultMode, setResultMode] = useState<Mode>('A');
  /** 구매 등록 대상 회차. null 이면 최신 회차 + 1 */
  const [purchaseRound, setPurchaseRound] = useState<number | null>(null);
  const [purchaseMemo, setPurchaseMemo] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseNotice, setPurchaseNotice] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);

  const fixed = useMemo(() => parseNumberList(fixedText), [fixedText]);
  const excluded = useMemo(() => parseNumberList(excludedText), [excludedText]);
  const conflicts = useMemo(() => validateConstraints(fixed, excluded), [fixed, excluded]);
  const target = latestRound + 1;
  const purchaseTarget = purchaseRound ?? target;
  const registeredKeys = useMemo(() => registeredGameKeys(tickets, purchaseTarget), [tickets, purchaseTarget]);
  const roundOptions = useMemo(() => Array.from(new Set([purchaseTarget, ...Array.from({ length: 20 }, (_, i) => latestRound + 1 - i)])), [purchaseTarget, latestRound]);
  const games = results ? results.map((r) => r.numbers) : [];
  const exportRows: ExportGameRow[] = results
    ? results.map((r, i) => ({ index: i + 1, mode: r.mode, numbers: r.numbers, relaxLevel: r.relaxLevel, warnings: r.warnings }))
    : [];

  function setParam<K extends keyof ModeParams>(key: K, value: ModeParams[K]) {
    setParams((p) => ({ ...p, [key]: value }));
  }

  function onGenerate() {
    setBusy(true);
    setRunError(null);
    // 긴 계산이 버튼 클릭 응답을 막지 않도록 한 틱 뒤에 실행한다.
    setTimeout(() => {
      try {
        const runFilters: FilterConfig = { ...filters, maxOverlap: nGames >= 2 ? filters.maxOverlap : null };
        const out = generateGames(draws, {
          mode,
          nGames,
          params,
          fixed,
          excluded,
          filters: runFilters,
          maxIter,
          includeBonus,
          adaptive: profile,
          applyAdaptiveProfile: applyAdaptive,
        });
        setResults(out);
        setResultMode(mode);
        setSelected(new Set());
        setPurchaseNotice(null);
        setResultAdaptive(mode === 'D' || applyAdaptive ? (profile?.roundsUsed ?? 0) : null);
      } catch (e) {
        setResults(null);
        setRunError(e instanceof LottoConstraintError ? e.message : errorMessage(e));
      } finally {
        setBusy(false);
      }
    }, 20);
  }

  async function onCopy(kind: 'memo' | 'kakao' | 'link') {
    if (!results) return;
    const text =
      kind === 'memo'
        ? formatMemo(target, mode, games)
        : kind === 'kakao'
          ? formatKakao(target, mode, games)
          : buildShareUrl(window.location.origin, window.location.pathname, { round: target, mode, games });
    const ok = await copyText(text);
    notify(ok ? (kind === 'link' ? '공유 링크를 복사했습니다.' : '클립보드에 복사했습니다.') : '복사에 실패했습니다.');
  }

  async function onPng(kind: 'card' | 'omr') {
    if (!results) return;
    try {
      const blob = kind === 'card'
        ? await renderShareCard({ round: target, mode, games })
        : await renderOmrSheet(games, target);
      downloadBlob(blob, kind === 'card' ? `lotto-${target}-card.png` : `lotto-${target}-omr.png`);
      notify('PNG 파일을 저장했습니다.');
    } catch (e) {
      notify(errorMessage(e));
    }
  }

  function onDownload(kind: 'xlsx' | 'txt') {
    if (!results) return;
    if (kind === 'xlsx') {
      downloadBlob(gamesToXlsxBlob(exportRows), `lotto-${target}-games.xlsx`);
    } else {
      downloadBlob(textBlob(gamesToText(target, exportRows)), `lotto-${target}-games.txt`);
    }
  }

  async function onSave() {
    if (!results || !store) return;
    try {
      for (const numbers of games) {
        await store.addPick({ targetRound: target, mode, numbers, memo: '' });
      }
      await refreshPicks();
      notify(`${games.length}개 게임을 보관함에 저장했습니다.`);
    } catch (e) {
      notify(errorMessage(e));
    }
  }

  const runDisabled = busy || draws.length === 0 || conflicts.length > 0;

  /** 선택한 게임(인덱스)을 구매 내역에 등록한다. 같은 회차에 이미 있는 조합은 자동으로 건너뛴다. */
  async function registerGames(indices: number[]) {
    if (!results || indices.length === 0) return;
    const picked = indices.map((i) => results[i].numbers);
    setPurchaseBusy(true);
    setPurchaseNotice(null);
    try {
      const r = await addTicket({
        round: purchaseTarget,
        source: `mode_${resultMode}` as TicketSource,
        games: picked,
        gameSources: null,
        cost: picked.length * COST_PER_GAME,
        memo: purchaseMemo.trim(),
      });
      if (r.added === 0) {
        setPurchaseNotice({ text: `${purchaseTarget}회 구매 내역에 이미 등록된 조합이라 추가하지 않았습니다.`, tone: 'warn' });
      } else {
        const extra = r.skipped > 0 ? ` (이미 등록된 ${r.skipped}게임은 제외)` : '';
        setPurchaseNotice({ text: `${r.added}게임이 ${purchaseTarget}회 구매 내역에 등록되었습니다.${extra}`, tone: 'ok' });
      }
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

  const allSelected = results !== null && results.length > 0 && selected.size === results.length;
  const selectableIndices = results ? results.map((_, i) => i).filter((i) => !registeredKeys.has(gameKey(results[i].numbers))) : [];

  return (
    <div className="space-y-4">
      <Card title="1. 전략 모드">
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

        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
          <label className="flex flex-wrap items-center gap-2 font-semibold text-emerald-900">
            <input
              type="checkbox"
              checked={mode === 'D' || applyAdaptive}
              disabled={mode === 'D'}
              onChange={(e) => setApplyAdaptive(e.target.checked)}
            />
            누적 오답 학습 보정 적용
            {profile && profile.roundsUsed > 0 ? (
              <Badge tone="green">학습 {profile.roundsUsed}회 반영 · 강도 {Math.round(profile.learningStrength * 100)}%</Badge>
            ) : (
              <Badge tone="slate">학습 이력 없음 · 균형 기준</Badge>
            )}
            {mode === 'D' && <Badge tone="blue">모드 D 는 항상 적용</Badge>}
          </label>
          <p className="mt-1 text-xs text-emerald-800">
            반복되는 선택 편향(구간 쏠림·합계·콜드 비중·AC·생일 번호)만 천천히 보정합니다. 학습 이력이 없으면 기준 전략 그대로 동작하며, 당첨 확률을 보장하지 않습니다.
          </p>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {mode === 'A' && (
            <Section title="빈도 가중 비율 (alpha)">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={params.alpha}
                onChange={(e) => setParam('alpha', Number(e.target.value))}
                className="w-full"
              />
              <p className="text-sm text-slate-600">
                alpha = {params.alpha.toFixed(2)} (1에 가까우면 빈도, 0에 가까우면 미출현 가중치)
              </p>
            </Section>
          )}
          {mode === 'B' && (
            <Section title="콜드 넘버 가중 방식">
              <select
                className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
                value={params.coldScheme}
                onChange={(e) => setParam('coldScheme', e.target.value as ModeParams['coldScheme'])}
              >
                <option value="sqrt">√ 완화 (기본)</option>
                <option value="exp">지수 감쇠 (τ)</option>
              </select>
              {params.coldScheme === 'exp' && (
                <label className="flex items-center gap-2 text-sm">
                  τ
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className={INPUT}
                    value={params.coldTau}
                    onChange={(e) => setParam('coldTau', Number(e.target.value))}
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
                  type="number"
                  min={0.01}
                  step={0.5}
                  className={INPUT}
                  value={params.smoothing}
                  onChange={(e) => setParam('smoothing', Number(e.target.value))}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                유사도 보정 강도
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  className={INPUT}
                  value={params.similarityBoost}
                  onChange={(e) => setParam('similarityBoost', Number(e.target.value))}
                />
              </label>
            </Section>
          )}
        </div>
      </Card>

      <Card title="2. 고정수 · 제외수 · 생성 옵션">
        <div className="grid gap-4 md:grid-cols-2">
          <Section title={`고정수 (최대 ${MAX_FIXED}개)`}>
            <input
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="예: 7, 14, 21"
              value={fixedText}
              onChange={(e) => setFixedText(e.target.value)}
            />
          </Section>
          <Section title={`제외수 (최대 ${MAX_EXCLUDED}개)`}>
            <input
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="예: 13, 42"
              value={excludedText}
              onChange={(e) => setExcludedText(e.target.value)}
            />
          </Section>
          <Section title="게임 수">
            <select
              className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
              value={nGames}
              onChange={(e) => setNGames(Number(e.target.value))}
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}게임
                </option>
              ))}
            </select>
          </Section>
          <Section title="고급 옵션">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeBonus} onChange={(e) => setIncludeBonus(e.target.checked)} />
              보너스 번호도 빈도·미출현 집계에 포함
            </label>
            <label className="flex items-center gap-2 text-sm">
              max_iter (게임당 단계별 최대 시도)
              <input
                type="number"
                min={1}
                max={100000}
                className={INPUT}
                value={maxIter}
                onChange={(e) => setMaxIter(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
          </Section>
        </div>

        {conflicts.length > 0 && (
          <div className="mt-3 space-y-1">
            {conflicts.map((c) => (
              <ErrorText key={c}>{c}</ErrorText>
            ))}
          </div>
        )}
      </Card>

      <Card title="3. 조건 필터 (역대 통계 기준 기본값)">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <RangeField
            label="합계 범위"
            value={filters.sumRange}
            fallback={defaults.sumRange ?? [100, 175]}
            onChange={(v) => setFilters((f) => ({ ...f, sumRange: v }))}
          />
          <RangeField
            label="홀수 개수 범위"
            value={filters.oddRange}
            fallback={[1, 5]}
            onChange={(v) => setFilters((f) => ({ ...f, oddRange: v }))}
          />
          <RangeField
            label="저번호(1~22) 개수 범위"
            value={filters.lowRange}
            fallback={[1, 5]}
            onChange={(v) => setFilters((f) => ({ ...f, lowRange: v }))}
          />
          <ScalarField
            label="최소 AC값"
            value={filters.minAc}
            fallback={7}
            min={0}
            max={10}
            onChange={(v) => setFilters((f) => ({ ...f, minAc: v }))}
          />
          <ScalarField
            label="최대 연번 쌍 수"
            value={filters.maxConsecutive}
            fallback={2}
            min={0}
            max={5}
            onChange={(v) => setFilters((f) => ({ ...f, maxConsecutive: v }))}
          />
          {nGames >= 2 ? (
            <ScalarField
              label="게임 간 최대 중복 번호 수"
              value={filters.maxOverlap}
              fallback={3}
              min={0}
              max={5}
              onChange={(v) => setFilters((f) => ({ ...f, maxOverlap: v }))}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500">
              게임 간 중복 제한은 2게임 이상일 때 적용됩니다.
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          조건을 max_iter 안에 만족하지 못하면 필터를 한 단계씩 완화하고, 그래도 안 되면 위반이 가장 적은 조합을 보여줍니다.
        </p>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={runDisabled} onClick={onGenerate} className="px-5 py-3 text-base">
          {busy ? '생성 중…' : `${nGames}게임 생성하기`}
        </Button>
        <span className="text-sm text-slate-500">
          {target}회 대상 · 1게임 {COST_PER_GAME.toLocaleString('ko-KR')}원 기준 {(nGames * COST_PER_GAME).toLocaleString('ko-KR')}원
        </span>
      </div>
      {runError && <ErrorText>{runError}</ErrorText>}

      {results && (
        <Card
          title={`추천 결과 · ${target}회 대상`}
          action={
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => onCopy('memo')}>메모 복사</Button>
              <Button onClick={() => onCopy('kakao')}>카카오톡 복사</Button>
              <Button onClick={() => onPng('card')}>결과 카드 PNG</Button>
              <Button onClick={() => onPng('omr')}>OMR 가이드 PNG</Button>
              <Button onClick={() => onCopy('link')}>공유 링크</Button>
              <Button variant="primary" onClick={onSave} disabled={!store}>
                보관함 저장
              </Button>
              <Button onClick={() => onDownload('xlsx')}>xlsx</Button>
              <Button onClick={() => onDownload('txt')}>txt</Button>
            </div>
          }
        >
          {resultAdaptive !== null && (
            <p className="mb-3 text-xs text-emerald-800">
              ✓ 누적 학습 보정 적용됨 ({resultAdaptive > 0 ? `${resultAdaptive}회 학습 반영` : '학습 이력 없음 → 균형 기준'})
            </p>
          )}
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
              <Button onClick={() => setSelected(allSelected ? new Set() : new Set(selectableIndices))} disabled={selectableIndices.length === 0}>
                {allSelected ? '전체 해제' : '전체 선택'}
              </Button>
              <Button variant="primary" disabled={purchaseBusy || selected.size === 0} onClick={() => registerGames([...selected].sort((a, b) => a - b))}>
                {purchaseBusy ? '등록 중…' : `선택한 ${selected.size}게임 이번 회차 구매 등록`}
              </Button>
              <span className="text-xs text-slate-600">출처: 모드 {resultMode} 추천 · 1게임 {COST_PER_GAME.toLocaleString('ko-KR')}원</span>
            </div>
            {purchaseNotice && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={purchaseNotice.tone === 'ok' ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>{purchaseNotice.text}</span>
                {purchaseNotice.tone === 'ok' && onOpenFeedback && (
                  <Button onClick={onOpenFeedback}>구매 복기 탭으로 이동</Button>
                )}
              </div>
            )}
          </div>
          <div className="space-y-3">
            {results.map((g, i) => {
              const m = gameMetrics(g.numbers);
              const isRegistered = registeredKeys.has(gameKey(g.numbers));
              return (
                <div key={i} className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      aria-label={`게임 ${i + 1} 선택`}
                      checked={selected.has(i)}
                      disabled={isRegistered}
                      onChange={() => toggleSelected(i)}
                    />
                    <span className="font-bold">게임 {i + 1}</span>
                    <Badge tone="blue">모드 {g.mode}</Badge>
                    {resultAdaptive !== null && <Badge tone="green">누적 학습 보정</Badge>}
                    {g.relaxLevel === 0 ? (
                      <Badge tone="green">모든 조건 충족</Badge>
                    ) : (
                      <Badge tone="amber">조건 완화 {g.relaxLevel}단계</Badge>
                    )}
                    <span className="text-xs text-slate-500">시도 {g.attempts.toLocaleString('ko-KR')}회</span>
                    <span className="ml-auto">
                      {isRegistered ? (
                        <Badge tone="green">구매 등록됨 ({purchaseTarget}회)</Badge>
                      ) : (
                        <Button onClick={() => registerGames([i])} disabled={purchaseBusy}>
                          이 게임 구매 등록
                        </Button>
                      )}
                    </span>
                  </div>
                  <BallRow numbers={g.numbers} />
                  <p className="mt-2 text-xs text-slate-600">
                    합 {m.sum} · 홀{m.odd}:짝{m.even} · 저{m.low}:고{m.high} · AC {m.ac} · 연번 {m.consecutive}쌍
                  </p>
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
          <p className="mt-3 text-xs text-slate-500">
            로또는 매 회차 독립 추첨입니다. 이 결과는 통계 조건을 맞춘 참고용 조합이며 당첨을 보장하지 않습니다.
          </p>
        </Card>
      )}

      {toast}
    </div>
  );
}
