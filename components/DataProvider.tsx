'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { computeDelta, type DeltaReport } from '@/lib/lotto/analytics';
import { mergeDraws } from '@/lib/lotto/parser';
import type { DataReport, Draw, SavedPick, StoreInfo } from '@/lib/lotto/types';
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
  /** 신규 회차를 저장하고 전후 변화를 계산한다. */
  applyDraws: (incoming: Draw[]) => Promise<{ added: number; updated: number }>;
  delta: DeltaReport | null;
  dismissDelta: () => void;
  reload: () => void;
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
    } catch (e) {
      setStatus('error');
      setError(errorMessage(e));
    }
  }, [commitDraws]);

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
      return { added, updated };
    },
    [commitDraws],
  );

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
    };
  }, [status, error, draws, report, store, picks, refreshPicks, applyDraws, delta, dismissDelta, load]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export { errorMessage };
