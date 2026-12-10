import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { INITIAL_DATA_URL } from './lotto/constants';
import { decodeBytes, mergeDraws, makeDraw, parseDelimitedText } from './lotto/parser';
import type { DataReport, Draw, Mode, SavedPick, StoreInfo } from './lotto/types';

/**
 * 하이브리드 저장소 어댑터.
 * - Supabase 환경 변수가 있으면 lotto_draws / saved_picks 테이블을 사용한다.
 * - 없으면 브라우저 localStorage 를 사용하고, 기본 데이터셋은 public/data 에서 읽는다.
 */
export interface LottoStore {
  info: StoreInfo;
  /** 기본 데이터셋 위에 덮어쓸 회차 목록 (사용자가 추가·수정한 회차) */
  loadDrawOverrides(): Promise<Draw[]>;
  upsertDraws(draws: Draw[]): Promise<void>;
  listPicks(): Promise<SavedPick[]>;
  addPick(input: Omit<SavedPick, 'id' | 'createdAt'>): Promise<SavedPick>;
  deletePick(id: string): Promise<void>;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DRAWS_KEY = 'lotto.v2.draws';
const PICKS_KEY = 'lotto.v2.picks';
const PAGE = 1000;
const CHUNK = 500;

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createLocalStore(kv: KeyValueStorage): LottoStore {
  const read = <T,>(key: string, fallback: T): T => {
    try {
      const raw = kv.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const writePicks = (picks: SavedPick[]) => kv.setItem(PICKS_KEY, JSON.stringify(picks));

  return {
    info: { mode: 'local', label: '로컬 브라우저 저장 모드' },
    async loadDrawOverrides() {
      return read<Draw[]>(DRAWS_KEY, []);
    },
    async upsertDraws(draws) {
      const current = read<Draw[]>(DRAWS_KEY, []);
      kv.setItem(DRAWS_KEY, JSON.stringify(mergeDraws(current, draws)));
    },
    async listPicks() {
      return read<SavedPick[]>(PICKS_KEY, []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async addPick(input) {
      const picks = read<SavedPick[]>(PICKS_KEY, []);
      const pick: SavedPick = { ...input, id: newId(), createdAt: new Date().toISOString() };
      writePicks([pick, ...picks]);
      return pick;
    },
    async deletePick(id) {
      writePicks(read<SavedPick[]>(PICKS_KEY, []).filter((p) => p.id !== id));
    },
  };
}

interface DrawRow {
  round: number;
  draw_date: string | null;
  n1: number;
  n2: number;
  n3: number;
  n4: number;
  n5: number;
  n6: number;
  bonus: number;
  first_win_amt: number | null;
  first_winners: number | null;
  second_win_amt: number | null;
  second_winners: number | null;
  third_win_amt: number | null;
  third_winners: number | null;
  fourth_win_amt: number | null;
  fourth_winners: number | null;
  fifth_win_amt: number | null;
  fifth_winners: number | null;
  total_sales: number | null;
}

const RANK_COLS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

export function drawToRow(d: Draw): DrawRow {
  const row: DrawRow = {
    round: d.round,
    draw_date: d.date,
    n1: d.numbers[0],
    n2: d.numbers[1],
    n3: d.numbers[2],
    n4: d.numbers[3],
    n5: d.numbers[4],
    n6: d.numbers[5],
    bonus: d.bonus,
    first_win_amt: null,
    first_winners: null,
    second_win_amt: null,
    second_winners: null,
    third_win_amt: null,
    third_winners: null,
    fourth_win_amt: null,
    fourth_winners: null,
    fifth_win_amt: null,
    fifth_winners: null,
    total_sales: d.totalSales,
  };
  RANK_COLS.forEach((rank, i) => {
    (row as unknown as Record<string, number | null>)[`${rank}_win_amt`] = d.winAmounts[i];
    (row as unknown as Record<string, number | null>)[`${rank}_winners`] = d.winners[i];
  });
  return row;
}

export function rowToDraw(r: DrawRow): Draw {
  const rec = r as unknown as Record<string, number | null>;
  return makeDraw({
    round: r.round,
    date: r.draw_date,
    numbers: [r.n1, r.n2, r.n3, r.n4, r.n5, r.n6],
    bonus: r.bonus,
    winAmounts: RANK_COLS.map((rank) => rec[`${rank}_win_amt`] ?? null),
    winners: RANK_COLS.map((rank) => rec[`${rank}_winners`] ?? null),
    totalSales: r.total_sales,
  });
}

interface PickRow {
  id: string;
  target_round: number;
  mode: string;
  numbers: number[];
  memo: string | null;
  created_at: string;
}

function rowToPick(r: PickRow): SavedPick {
  return {
    id: r.id,
    targetRound: r.target_round,
    mode: r.mode as Mode | 'manual',
    numbers: r.numbers,
    memo: r.memo ?? '',
    createdAt: r.created_at,
  };
}

export function createSupabaseStore(client: SupabaseClient): LottoStore {
  return {
    info: { mode: 'supabase', label: 'Supabase 연동됨' },
    async loadDrawOverrides() {
      const rows: DrawRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from('lotto_draws')
          .select('*')
          .order('round', { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`회차 데이터 조회 실패: ${error.message}`);
        const page = (data ?? []) as DrawRow[];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
      return rows.map(rowToDraw);
    },
    async upsertDraws(draws) {
      const rows = draws.map(drawToRow);
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await client.from('lotto_draws').upsert(rows.slice(i, i + CHUNK), { onConflict: 'round' });
        if (error) throw new Error(`회차 저장 실패: ${error.message}`);
      }
    },
    async listPicks() {
      const { data, error } = await client
        .from('saved_picks')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(`보관함 조회 실패: ${error.message}`);
      return ((data ?? []) as PickRow[]).map(rowToPick);
    },
    async addPick(input) {
      const { data, error } = await client
        .from('saved_picks')
        .insert({ target_round: input.targetRound, mode: input.mode, numbers: input.numbers, memo: input.memo })
        .select('*')
        .single();
      if (error) throw new Error(`보관함 저장 실패: ${error.message}`);
      return rowToPick(data as PickRow);
    },
    async deletePick(id) {
      const { error } = await client.from('saved_picks').delete().eq('id', id);
      if (error) throw new Error(`삭제 실패: ${error.message}`);
    },
  };
}

/** 빌드 시 인라인되도록 process.env.NEXT_PUBLIC_* 를 직접 참조한다. */
export function getPublicEnv(): { url: string | undefined; key: string | undefined } {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

export function createStore(env: { url?: string; key?: string }, kv: KeyValueStorage): LottoStore {
  if (env.url && env.key) {
    return createSupabaseStore(createClient(env.url, env.key));
  }
  return createLocalStore(kv);
}

/** public/data/lotto_initial.tsv (CP949 탭 구분) 를 읽어 기본 데이터셋을 만든다. */
export async function loadInitialDataset(): Promise<{ draws: Draw[]; report: DataReport }> {
  const res = await fetch(INITIAL_DATA_URL, { cache: 'force-cache' });
  if (!res.ok) throw new Error(`기본 데이터를 불러오지 못했습니다 (HTTP ${res.status})`);
  const text = decodeBytes(new Uint8Array(await res.arrayBuffer()));
  return parseDelimitedText(text, 'lotto_initial.tsv');
}
