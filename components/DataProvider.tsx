'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { resetFeedbackLoop, syncFeedbackLoop } from '@/lib/feedbackSync';
import { computeDelta, type DeltaReport } from '@/lib/lotto/analytics';
import { COST_PER_GAME } from '@/lib/lotto/constants';
import {
  gameKey,
  registeredGameKeys,
  splitDuplicateGames,
  type TicketAddResult,
  type TicketBatchResult,
  type TicketInput,
} from '@/lib/lotto/feedback';
import { hasWinTypeBreakdown, mergeDraws, winTypeHealTargets } from '@/lib/lotto/parser';
import { loadPresets, mergePresetsForRestore, savePresets } from '@/lib/lotto/presets';
import { saveMonthlyBudget } from '@/lib/lotto/ledger';
import type {
  AdaptiveProfile,
  DataReport,
  Draw,
  FeedbackLog,
  LearningSettings,
  PurchaseTicket,
  SavedPick,
  StoreInfo,
} from '@/lib/lotto/types';
import { createStore, getPublicEnv, loadInitialDataset, type LottoStore } from '@/lib/storage';
import { AUTO_SYNC_SESSION_KEY, shouldAutoSync } from '@/lib/autoSync';
import { selectNewPicks, selectNewTickets, type BackupData } from '@/lib/backup';
import { fetchNewDraws } from '@/lib/sync';

const SNAPSHOT_KEY = 'lotto.v2.snapshotLatest';
/** 최신 회차의 자동·수동 집계를 백그라운드로 한 번 확인했는지 (브라우저 세션당 1회) */
const LATEST_WIN_TYPE_SESSION_KEY = 'lotto.v2.latestWinTypeTried';

export interface DataContextValue {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  draws: Draw[];
  drawsByRound: Map<number, Draw>;
  latestRound: number;
  report: DataReport | null;
  store: LottoStore | null;
  storeInfo: StoreInfo | null;
  picks: SavedPick[];
  refreshPicks: () => Promise<void>;
  /** 신규 회차를 저장하고 전후 변화를 계산한다. 구매 복기 기록도 함께 갱신한다. */
  applyDraws: (incoming: Draw[]) => Promise<{ added: number; updated: number }>;
  delta: DeltaReport | null;
  dismissDelta: () => void;
  /** 앱을 열었을 때 자동으로 반영된 신규 회차 알림. 없으면 null. */
  autoSyncNotice: { round: number; added: number } | null;
  dismissAutoSyncNotice: () => void;
  /** 최신 회차의 자동·수동 집계를 백그라운드에서 조회하는 중인지 */
  isEnrichingLatestWinType: boolean;
  /** 백업 파일 내용을 현재 데이터에 병합한다. */
  restoreBackup: (backup: BackupData) => Promise<BackupRestoreResult>;
  reload: () => void;

  /* 구매 복기 & 자가학습 */
  tickets: PurchaseTicket[];
  feedbackLogs: FeedbackLog[];
  /** 누적 보정 프로필. 데이터가 준비되기 전에는 null */
  profile: AdaptiveProfile | null;
  learningSettings: LearningSettings | null;
  /** 복기 계산 실패 메시지. 회차 데이터 로딩과는 별도로 표시한다. */
  feedbackError: string | null;
  /** 같은 회차에 이미 등록된 조합은 저장하지 않고 skipped 로 돌려준다. */
  addTicket: (input: TicketInput) => Promise<TicketAddResult>;
  /** 여러 영수증을 한 번에 저장한다. 쓰기와 복기 재계산은 배치당 한 번만 일어난다. */
  addTicketsBatch: (inputs: TicketInput[]) => Promise<TicketBatchResult>;
  deleteTicket: (id: string) => Promise<void>;
  setLearningStrength: (value: number) => Promise<void>;
  resetLearning: () => Promise<void>;
}

export interface BackupRestoreResult {
  /** 새로 반영되거나 값이 바뀐 회차 수 */
  draws: number;
  tickets: number;
  skippedTickets: number;
  picks: number;
  skippedPicks: number;
  /** 새로 추가된 번호 프리셋 수. 백업에 프리셋이 없었으면 0 */
  presetsAdded: number;
  /** 백업의 월간 예산 상한을 적용했는지. 구버전 백업이면 false(현재 설정 유지) */
  monthlyBudgetRestored: boolean;
}

const DataContext = createContext<DataContextValue | null>(null);

export function useData(): DataContextValue {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData 는 DataProvider 안에서 사용해야 합니다.');
  return value;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.';
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [draws, setDraws] = useState<Draw[]>([]);
  const [report, setReport] = useState<DataReport | null>(null);
  const [store, setStore] = useState<LottoStore | null>(null);
  const [picks, setPicks] = useState<SavedPick[]>([]);
  const [delta, setDelta] = useState<DeltaReport | null>(null);
  const [tickets, setTickets] = useState<PurchaseTicket[]>([]);
  const [feedbackLogs, setFeedbackLogs] = useState<FeedbackLog[]>([]);
  const [profile, setProfile] = useState<AdaptiveProfile | null>(null);
  const [learningSettings, setLearningSettings] = useState<LearningSettings | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [autoSyncNotice, setAutoSyncNotice] = useState<{ round: number; added: number } | null>(null);
  const [isEnrichingLatestWinType, setIsEnrichingLatestWinType] = useState(false);
  const autoSyncStartedRef = useRef(false);
  const latestWinTypeStartedRef = useRef(false);
  const storeRef = useRef<LottoStore | null>(null);
  const drawsRef = useRef<Draw[]>([]);

  const commitDraws = useCallback((next: Draw[]) => {
    drawsRef.current = next;
    setDraws(next);
  }, []);

  const refreshPicks = useCallback(async () => {
    const s = storeRef.current;
    if (!s) return;
    try {
      setPicks(await s.listPicks());
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  /** 구매 내역과 회차 데이터로 복기 기록·보정 프로필을 다시 계산한다. 실패해도 회차 데이터는 유지된다. */
  const syncFeedback = useCallback(async (st: LottoStore, currentDraws: Draw[]) => {
    try {
      const outcome = await syncFeedbackLoop(st, currentDraws);
      setFeedbackLogs(outcome.logs);
      setProfile(outcome.profile);
      setLearningSettings(outcome.settings);
      setTickets(await st.listTickets());
      setFeedbackError(null);
    } catch (e) {
      setFeedbackError(errorMessage(e));
    }
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const st = storeRef.current ?? (await createStore(getPublicEnv(), window.localStorage));
      storeRef.current = st;
      setStore(st);
      const [initial, overrides] = await Promise.all([loadInitialDataset(), st.loadDrawOverrides()]);
      const merged = mergeDraws(initial.draws, overrides);
      // 저장된 구버전 회차(배출 방식 없음)를 기본 데이터 값으로 채워 저장소에도 다시 쓴다. 실패해도 화면은 연다.
      const healed = winTypeHealTargets(overrides, merged);
      if (healed.length > 0) {
        try {
          await st.upsertDraws(healed);
        } catch {
          // 다음 로드에서 다시 시도한다.
        }
      }
      setReport(initial.report);
      commitDraws(merged);

      // 마지막으로 확인한 최신 회차와 비교해 변경 요약을 띄운다.
      const latest = merged.length ? merged[merged.length - 1].round : 0;
      const snapshot = Number(window.localStorage.getItem(SNAPSHOT_KEY) ?? '0');
      if (!snapshot) {
        window.localStorage.setItem(SNAPSHOT_KEY, String(latest));
      } else if (latest > snapshot) {
        setDelta(computeDelta(merged.filter((d) => d.round <= snapshot), merged));
      }
      setStatus('ready');
      setPicks(await st.listPicks());
      await syncFeedback(st, merged);
    } catch (e) {
      setStatus('error');
      setError(errorMessage(e));
    }
  }, [commitDraws, syncFeedback]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyDraws = useCallback(
    async (incoming: Draw[]) => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      const prev = drawsRef.current;
      const prevMap = new Map(prev.map((d) => [d.round, d]));
      const added = incoming.filter((d) => !prevMap.has(d.round)).length;
      const updated = incoming.filter((d) => {
        const old = prevMap.get(d.round);
        return old !== undefined && JSON.stringify(old) !== JSON.stringify(d);
      }).length;
      await st.upsertDraws(incoming);
      const next = mergeDraws(prev, incoming);
      commitDraws(next);
      setDelta(computeDelta(prev, next));
      // 새 회차가 들어오면 미추첨이던 구매 내역을 자동 채점하고 학습 프로필을 다시 계산한다.
      await syncFeedback(st, next);
      return { added, updated };
    },
    [commitDraws, syncFeedback],
  );

  // 토요일 추첨 이후 앱을 열면 신규 회차를 한 번 조용히 가져온다 (브라우저 세션당 1회).
  // 실패하면 아무 화면도 띄우지 않고, 데이터 관리 탭에서 직접 동기화하도록 둔다.
  useEffect(() => {
    if (status !== 'ready' || autoSyncStartedRef.current) return;
    const latest = drawsRef.current[drawsRef.current.length - 1];
    if (!latest || !shouldAutoSync(latest.date, Date.now())) return;
    if (window.sessionStorage.getItem(AUTO_SYNC_SESSION_KEY) === '1') return;
    autoSyncStartedRef.current = true;
    window.sessionStorage.setItem(AUTO_SYNC_SESSION_KEY, '1');
    void (async () => {
      try {
        const res = await fetchNewDraws(latest.round);
        if (res.draws.length === 0) return;
        await applyDraws(res.draws);
        setAutoSyncNotice({ round: res.draws[res.draws.length - 1].round, added: res.draws.length });
      } catch {
        // 점검이나 네트워크 오류는 조용히 넘긴다.
      }
    })();
  }, [status, applyDraws]);

  /** 이미 있는 회차에 배출 방식만 채운다. 새 회차 알림·복기 재계산은 하지 않는다. */
  const applyWinTypes = useCallback(
    async (incoming: Draw[]) => {
      const st = storeRef.current;
      if (!st || incoming.length === 0) return;
      await st.upsertDraws(incoming);
      commitDraws(mergeDraws(drawsRef.current, incoming));
    },
    [commitDraws],
  );

  // 최신 회차에 자동·수동 집계가 없으면(동행복권 반영 전이거나 구버전 데이터) 세션당 1회 백그라운드로 조회한다.
  useEffect(() => {
    if (status !== 'ready' || latestWinTypeStartedRef.current) return;
    const latest = drawsRef.current[drawsRef.current.length - 1];
    if (!latest || hasWinTypeBreakdown(latest)) return;
    if (window.sessionStorage.getItem(LATEST_WIN_TYPE_SESSION_KEY) === '1') return;
    latestWinTypeStartedRef.current = true;
    window.sessionStorage.setItem(LATEST_WIN_TYPE_SESSION_KEY, '1');
    setIsEnrichingLatestWinType(true);
    void (async () => {
      try {
        // after = 최신 회차 - 1 로 요청하면 최신 회차(와 그 뒤 추첨분)를 함께 받는다.
        const res = await fetchNewDraws(latest.round - 1);
        const known = new Set(drawsRef.current.map((d) => d.round));
        const newer = res.draws.filter((d) => !known.has(d.round));
        if (newer.length > 0) await applyDraws(res.draws);
        else await applyWinTypes(res.draws);
      } catch {
        // 점검이나 네트워크 오류는 조용히 넘긴다. 같은 세션에서는 다시 시도하지 않는다.
      } finally {
        setIsEnrichingLatestWinType(false);
      }
    })();
  }, [status, applyDraws, applyWinTypes]);

  const addTicket = useCallback(
    async (input: TicketInput): Promise<TicketAddResult> => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      const existing = await st.listTickets();
      const split = splitDuplicateGames(existing, input.round, input.games);
      const skipped = split.duplicateIndex.length;
      if (split.fresh.length === 0) return { added: 0, skipped };
      const gameSources = input.gameSources ? split.freshIndex.map((i) => input.gameSources![i]) : null;
      const playTypes = input.playTypes ? split.freshIndex.map((i) => input.playTypes![i]) : undefined;
      await st.addTicket({
        ...input,
        games: split.fresh,
        gameSources,
        playTypes,
        cost: split.fresh.length * COST_PER_GAME,
      });
      await syncFeedback(st, drawsRef.current);
      return { added: split.fresh.length, skipped };
    },
    [syncFeedback],
  );

  const addTicketsBatch = useCallback(
    async (inputs: TicketInput[]): Promise<TicketBatchResult> => {
      const empty: TicketBatchResult = { addedTickets: 0, addedGames: 0, skippedGames: 0, totalCost: 0 };
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      if (inputs.length === 0) return empty;

      // 저장 직전에 최신 내역으로 한 번 더 중복을 걸러낸다 (입력 사이에 다른 저장이 있었을 수 있다).
      const existing = await st.listTickets();
      const seen = new Map<number, Set<string>>();
      const accepted: TicketInput[] = [];
      let addedGames = 0;
      let skippedGames = 0;
      for (const input of inputs) {
        if (!seen.has(input.round)) seen.set(input.round, registeredGameKeys(existing, input.round));
        const keys = seen.get(input.round)!;
        const fresh: number[][] = [];
        const freshIdx: number[] = [];
        input.games.forEach((g, gi) => {
          const key = gameKey(g);
          if (keys.has(key)) {
            skippedGames += 1;
            return;
          }
          keys.add(key);
          fresh.push(g);
          freshIdx.push(gi);
        });
        if (fresh.length === 0) continue;
        addedGames += fresh.length;
        accepted.push({
          ...input,
          games: fresh,
          gameSources: null,
          playTypes: input.playTypes ? freshIdx.map((i) => input.playTypes![i]) : undefined,
          cost: fresh.length * COST_PER_GAME,
        });
      }
      if (accepted.length > 0) {
        await st.addTicketsBatch(accepted);
        // 복기·프로필 재계산은 배치 전체에 대해 한 번만 수행한다.
        await syncFeedback(st, drawsRef.current);
      }
      return {
        addedTickets: accepted.length,
        addedGames,
        skippedGames,
        totalCost: addedGames * COST_PER_GAME,
      };
    },
    [syncFeedback],
  );

  const deleteTicket = useCallback(
    async (id: string) => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      await st.deleteTicket(id);
      await syncFeedback(st, drawsRef.current);
    },
    [syncFeedback],
  );

  const setLearningStrength = useCallback(
    async (value: number) => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      const current = await st.loadLearningSettings();
      await st.saveLearningSettings({ ...current, learningStrength: Math.min(1, Math.max(0, value)) });
      await syncFeedback(st, drawsRef.current);
    },
    [syncFeedback],
  );

  const resetLearning = useCallback(async () => {
    const st = storeRef.current;
    if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
    const latest = drawsRef.current.length ? drawsRef.current[drawsRef.current.length - 1].round : 0;
    await resetFeedbackLoop(st, latest);
    await syncFeedback(st, drawsRef.current);
  }, [syncFeedback]);

  const dismissDelta = useCallback(() => {
    const latest = drawsRef.current.length ? drawsRef.current[drawsRef.current.length - 1].round : 0;
    window.localStorage.setItem(SNAPSHOT_KEY, String(latest));
    setDelta(null);
  }, []);

  const dismissAutoSyncNotice = useCallback(() => setAutoSyncNotice(null), []);

  /** 백업의 회차는 같은 번호를 덮어쓰고, 구매·보관 항목은 내용이 같으면 한 번만 넣는다. 끝나면 복기를 다시 계산한다. */
  const restoreBackup = useCallback(
    async (backup: BackupData): Promise<BackupRestoreResult> => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      const drawResult = await applyDraws(backup.draws);
      const ticketsToAdd = selectNewTickets(await st.listTickets(), backup.purchase_tickets);
      if (ticketsToAdd.length > 0) {
        await st.addTicketsBatch(
          ticketsToAdd.map((t) => ({
            round: t.round,
            source: t.source,
            games: t.games,
            gameSources: t.gameSources,
            playTypes: t.playTypes,
            cost: t.cost,
            memo: t.memo,
          })),
        );
      }
      const picksToAdd = selectNewPicks(await st.listPicks(), backup.saved_picks);
      for (const p of picksToAdd) {
        await st.addPick({ targetRound: p.targetRound, mode: p.mode, numbers: p.numbers, memo: p.memo });
      }
      if (backup.feedback_logs.length > 0) await st.saveFeedbackLogs(backup.feedback_logs, []);
      await st.saveLearningSettings(backup.learning_settings);

      // 프리셋과 월간 예산은 브라우저 저장소에만 있다. 구독자가 바로 다시 그리도록 저장 함수가 알림을 보낸다.
      let presetsAdded = 0;
      if (backup.number_presets !== undefined) {
        const merged = mergePresetsForRestore(loadPresets(), backup.number_presets);
        savePresets(merged.list);
        presetsAdded = merged.added;
      }
      const monthlyBudgetRestored = backup.monthly_budget !== undefined;
      if (backup.monthly_budget !== undefined) saveMonthlyBudget(backup.monthly_budget);

      await syncFeedback(st, drawsRef.current);
      await refreshPicks();
      return {
        draws: drawResult.added + drawResult.updated,
        tickets: ticketsToAdd.length,
        skippedTickets: backup.purchase_tickets.length - ticketsToAdd.length,
        picks: picksToAdd.length,
        skippedPicks: backup.saved_picks.length - picksToAdd.length,
        presetsAdded,
        monthlyBudgetRestored,
      };
    },
    [applyDraws, syncFeedback, refreshPicks],
  );

  const value = useMemo<DataContextValue>(() => {
    const drawsByRound = new Map(draws.map((d) => [d.round, d]));
    return {
      status,
      error,
      draws,
      drawsByRound,
      latestRound: draws.length ? draws[draws.length - 1].round : 0,
      report,
      store,
      storeInfo: store ? store.info : null,
      picks,
      refreshPicks,
      applyDraws,
      delta,
      dismissDelta,
      reload: () => void load(),
      tickets,
      feedbackLogs,
      profile,
      learningSettings,
      feedbackError,
      addTicket,
      addTicketsBatch,
      deleteTicket,
      setLearningStrength,
      resetLearning,
      autoSyncNotice,
      dismissAutoSyncNotice,
      restoreBackup,
      isEnrichingLatestWinType,
    };
  }, [
    isEnrichingLatestWinType,
    status,
    error,
    draws,
    report,
    store,
    picks,
    refreshPicks,
    applyDraws,
    delta,
    dismissDelta,
    load,
    tickets,
    feedbackLogs,
    profile,
    learningSettings,
    feedbackError,
    addTicket,
    addTicketsBatch,
    deleteTicket,
    setLearningStrength,
    resetLearning,
    autoSyncNotice,
    dismissAutoSyncNotice,
    restoreBackup,
  ]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export { errorMessage };
