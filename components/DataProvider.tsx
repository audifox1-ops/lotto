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
import { mergeDraws } from '@/lib/lotto/parser';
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

const SNAPSHOT_KEY = 'lotto.v2.snapshotLatest';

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
      const st = storeRef.current ?? createStore(getPublicEnv(), window.localStorage);
      storeRef.current = st;
      setStore(st);
      const [initial, overrides] = await Promise.all([loadInitialDataset(), st.loadDrawOverrides()]);
      const merged = mergeDraws(initial.draws, overrides);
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

  const addTicket = useCallback(
    async (input: TicketInput): Promise<TicketAddResult> => {
      const st = storeRef.current;
      if (!st) throw new Error('저장소가 아직 준비되지 않았습니다.');
      const existing = await st.listTickets();
      const split = splitDuplicateGames(existing, input.round, input.games);
      const skipped = split.duplicateIndex.length;
      if (split.fresh.length === 0) return { added: 0, skipped };
      const gameSources = input.gameSources ? split.freshIndex.map((i) => input.gameSources![i]) : null;
      await st.addTicket({
        ...input,
        games: split.fresh,
        gameSources,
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
        for (const g of input.games) {
          const key = gameKey(g);
          if (keys.has(key)) {
            skippedGames += 1;
            continue;
          }
          keys.add(key);
          fresh.push(g);
        }
        if (fresh.length === 0) continue;
        addedGames += fresh.length;
        accepted.push({
          ...input,
          games: fresh,
          gameSources: null,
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
    };
  }, [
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
  ]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export { errorMessage };
