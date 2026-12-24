// @supabase/supabase-js 는 Supabase 환경 변수가 있을 때 createStore 안에서만 동적으로 불러온다(초기 번들에서 제외).
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_LEARNING_SETTINGS, makeId } from './lotto/feedback';
import { INITIAL_DATA_URL } from './lotto/constants';
import { decodeBytes, mergeDraws, makeDraw, parseDelimitedText } from './lotto/parser';
import type {
  AdaptiveProfile,
  DataReport,
  Draw,
  DeviationSummary,
  FeedbackLog,
  GameSource,
  HitSummary,
  LearningSettings,
  Mode,
  PurchaseTicket,
  SavedPick,
  StoreInfo,
  TagCount,
  TicketSource,
} from './lotto/types';

/**
 * 하이브리드 저장소 어댑터.
 * - Supabase 환경 변수가 있으면 lotto_draws / saved_picks / purchase_tickets / feedback_logs 테이블을 사용한다.
 * - 없으면 브라우저 localStorage 를 사용하고, 기본 데이터셋은 public/data 에서 읽는다.
 * - 학습 설정(학습 강도·초기화 기준선)은 사용자 환경 설정이므로 두 모드 모두 브라우저 저장소에 둔다.
 */
export interface LottoStore {
  info: StoreInfo;
  /** 기본 데이터셋 위에 덮어쓸 회차 목록 (사용자가 추가·수정한 회차) */
  loadDrawOverrides(): Promise<Draw[]>;
  upsertDraws(draws: Draw[]): Promise<void>;
  listPicks(): Promise<SavedPick[]>;
  addPick(input: Omit<SavedPick, 'id' | 'createdAt'>): Promise<SavedPick>;
  deletePick(id: string): Promise<void>;
  listTickets(): Promise<PurchaseTicket[]>;
  addTicket(input: Omit<PurchaseTicket, 'id' | 'createdAt'>): Promise<PurchaseTicket>;
  /** 여러 영수증을 한 번의 쓰기로 저장한다. 입력 순서대로 반환한다. */
  addTicketsBatch(inputs: Omit<PurchaseTicket, 'id' | 'createdAt'>[]): Promise<PurchaseTicket[]>;
  deleteTicket(id: string): Promise<void>;
  listFeedbackLogs(): Promise<FeedbackLog[]>;
  /** upserts 는 추가·갱신, removedRounds 는 삭제할 회차 목록 */
  saveFeedbackLogs(upserts: FeedbackLog[], removedRounds: number[]): Promise<void>;
  loadLearningSettings(): Promise<LearningSettings>;
  saveLearningSettings(settings: LearningSettings): Promise<void>;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DRAWS_KEY = 'lotto.v2.draws';
const PICKS_KEY = 'lotto.v2.picks';
const TICKETS_KEY = 'lotto.v2.tickets';
const FEEDBACK_KEY = 'lotto.v2.feedback';
const LEARNING_KEY = 'lotto.v2.learning';
const PAGE = 1000;
const CHUNK = 500;

/** 메모리 기반 임시 저장소 (브라우저 저장소가 없는 환경용) */
export function createMemoryKv(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function readLearningSettings(kv: KeyValueStorage): LearningSettings {
  try {
    const raw = kv.getItem(LEARNING_KEY);
    if (!raw) return { ...DEFAULT_LEARNING_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<LearningSettings>;
    const strength = Number(parsed.learningStrength);
    const reset = Number(parsed.resetAfterRound);
    return {
      learningStrength: Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : DEFAULT_LEARNING_SETTINGS.learningStrength,
      resetAfterRound: Number.isFinite(reset) && reset > 0 ? Math.floor(reset) : 0,
    };
  } catch {
    return { ...DEFAULT_LEARNING_SETTINGS };
  }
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
      const pick: SavedPick = { ...input, id: makeId(), createdAt: new Date().toISOString() };
      writePicks([pick, ...picks]);
      return pick;
    },
    async deletePick(id) {
      writePicks(read<SavedPick[]>(PICKS_KEY, []).filter((p) => p.id !== id));
    },
    async listTickets() {
      return read<PurchaseTicket[]>(TICKETS_KEY, []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async addTicket(input) {
      const tickets = read<PurchaseTicket[]>(TICKETS_KEY, []);
      const ticket: PurchaseTicket = {
        ...input,
        gameSources: input.gameSources ?? null,
        id: makeId(),
        createdAt: new Date().toISOString(),
      };
      kv.setItem(TICKETS_KEY, JSON.stringify([ticket, ...tickets]));
      return ticket;
    },
    async addTicketsBatch(inputs) {
      if (inputs.length === 0) return [];
      const tickets = read<PurchaseTicket[]>(TICKETS_KEY, []);
      const createdAt = new Date().toISOString();
      const created: PurchaseTicket[] = inputs.map((input, i) => ({
        ...input,
        gameSources: input.gameSources ?? null,
        id: makeId(),
        // 같은 배치 안에서 입력 순서가 정렬되도록 시각을 1ms씩 밀어 준다.
        createdAt: new Date(Date.parse(createdAt) + i).toISOString(),
      }));
      kv.setItem(TICKETS_KEY, JSON.stringify([...created, ...tickets]));
      return created;
    },
    async deleteTicket(id) {
      kv.setItem(TICKETS_KEY, JSON.stringify(read<PurchaseTicket[]>(TICKETS_KEY, []).filter((t) => t.id !== id)));
    },
    async listFeedbackLogs() {
      return read<FeedbackLog[]>(FEEDBACK_KEY, []).sort((a, b) => a.round - b.round);
    },
    async saveFeedbackLogs(upserts, removedRounds) {
      const drop = new Set(removedRounds);
      const replace = new Set(upserts.map((l) => l.round));
      const kept = read<FeedbackLog[]>(FEEDBACK_KEY, []).filter((l) => !drop.has(l.round) && !replace.has(l.round));
      kv.setItem(FEEDBACK_KEY, JSON.stringify([...kept, ...upserts].sort((a, b) => a.round - b.round)));
    },
    async loadLearningSettings() {
      return readLearningSettings(kv);
    },
    async saveLearningSettings(settings) {
      kv.setItem(LEARNING_KEY, JSON.stringify(settings));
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
  auto_winners?: number | null;
  manual_winners?: number | null;
  semi_auto_winners?: number | null;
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
  // 배출 방식은 수집된 값이 있을 때만 쓴다. 미수집(undefined)은 저장하지 않아 기존 값을 덮어쓰지 않는다.
  if (d.autoWinners !== undefined) row.auto_winners = d.autoWinners;
  if (d.manualWinners !== undefined) row.manual_winners = d.manualWinners;
  if (d.semiAutoWinners !== undefined) row.semi_auto_winners = d.semiAutoWinners;
  return row;
}

export function rowToDraw(r: DrawRow): Draw {
  const rec = r as unknown as Record<string, number | null | undefined>;
  return makeDraw({
    round: r.round,
    date: r.draw_date,
    numbers: [r.n1, r.n2, r.n3, r.n4, r.n5, r.n6],
    bonus: r.bonus,
    winAmounts: RANK_COLS.map((rank) => (rec[`${rank}_win_amt`] as number | null) ?? null),
    winners: RANK_COLS.map((rank) => (rec[`${rank}_winners`] as number | null) ?? null),
    totalSales: r.total_sales,
    // 컬럼이 없는 예전 스키마에서는 undefined 로 들어와 "미수집"으로 취급된다.
    autoWinners: rec.auto_winners === undefined ? undefined : (rec.auto_winners ?? null),
    manualWinners: rec.manual_winners === undefined ? undefined : (rec.manual_winners ?? null),
    semiAutoWinners: rec.semi_auto_winners === undefined ? undefined : (rec.semi_auto_winners ?? null),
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

interface TicketRow {
  id: string;
  round: number;
  source: string;
  games: number[][];
  game_sources: string[] | null;
  cost: number;
  memo: string | null;
  created_at: string;
}

export function rowToTicket(r: TicketRow): PurchaseTicket {
  return {
    id: r.id,
    round: r.round,
    source: r.source as TicketSource,
    games: r.games,
    gameSources: (r.game_sources as GameSource[] | null) ?? null,
    cost: r.cost,
    memo: r.memo ?? '',
    createdAt: r.created_at,
  };
}

interface FeedbackRow {
  id: string;
  round: number;
  ticket_count: number;
  total_games: number;
  hit_summary: HitSummary;
  failure_tags: TagCount[];
  deviations: DeviationSummary;
  diagnosis_summary: string[];
  applied_profile: AdaptiveProfile | null;
  updated_at: string;
}

export function feedbackToRow(l: FeedbackLog): FeedbackRow {
  return {
    id: l.id,
    round: l.round,
    ticket_count: l.ticketCount,
    total_games: l.totalGames,
    hit_summary: l.hitSummary,
    failure_tags: l.failureTags,
    deviations: l.deviations,
    diagnosis_summary: l.diagnosisSummary,
    applied_profile: l.appliedProfile,
    updated_at: l.updatedAt,
  };
}

export function rowToFeedback(r: FeedbackRow): FeedbackLog {
  return {
    id: r.id,
    round: r.round,
    ticketCount: r.ticket_count,
    totalGames: r.total_games,
    hitSummary: r.hit_summary,
    failureTags: r.failure_tags,
    deviations: r.deviations,
    diagnosisSummary: r.diagnosis_summary,
    appliedProfile: r.applied_profile,
    updatedAt: r.updated_at,
  };
}

export function createSupabaseStore(client: SupabaseClient, kv?: KeyValueStorage): LottoStore {
  const settingsKv: KeyValueStorage = kv ?? createMemoryKv();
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
    async listTickets() {
      const { data, error } = await client
        .from('purchase_tickets')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(`구매 내역 조회 실패: ${error.message}`);
      return ((data ?? []) as TicketRow[]).map(rowToTicket);
    },
    async addTicket(input) {
      const { data, error } = await client
        .from('purchase_tickets')
        .insert({
          round: input.round,
          source: input.source,
          games: input.games,
          game_sources: input.gameSources ?? null,
          cost: input.cost,
          memo: input.memo,
        })
        .select('*')
        .single();
      if (error) throw new Error(`구매 내역 저장 실패: ${error.message}`);
      return rowToTicket(data as TicketRow);
    },
    async addTicketsBatch(inputs) {
      if (inputs.length === 0) return [];
      const { data, error } = await client
        .from('purchase_tickets')
        .insert(
          inputs.map((input) => ({
            round: input.round,
            source: input.source,
            games: input.games,
            game_sources: input.gameSources ?? null,
            cost: input.cost,
            memo: input.memo,
          })),
        )
        .select('*');
      if (error) throw new Error(`구매 내역 일괄 저장 실패: ${error.message}`);
      return ((data ?? []) as TicketRow[]).map(rowToTicket);
    },
    async deleteTicket(id) {
      const { error } = await client.from('purchase_tickets').delete().eq('id', id);
      if (error) throw new Error(`구매 내역 삭제 실패: ${error.message}`);
    },
    async listFeedbackLogs() {
      const rows: FeedbackRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from('feedback_logs')
          .select('*')
          .order('round', { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`복기 기록 조회 실패: ${error.message}`);
        const page = (data ?? []) as FeedbackRow[];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
      return rows.map(rowToFeedback);
    },
    async saveFeedbackLogs(upserts, removedRounds) {
      if (removedRounds.length > 0) {
        const { error } = await client.from('feedback_logs').delete().in('round', removedRounds);
        if (error) throw new Error(`복기 기록 삭제 실패: ${error.message}`);
      }
      const rows = upserts.map(feedbackToRow);
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await client.from('feedback_logs').upsert(rows.slice(i, i + CHUNK), { onConflict: 'round' });
        if (error) throw new Error(`복기 기록 저장 실패: ${error.message}`);
      }
    },
    async loadLearningSettings() {
      return readLearningSettings(settingsKv);
    },
    async saveLearningSettings(settings) {
      settingsKv.setItem(LEARNING_KEY, JSON.stringify(settings));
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

export async function createStore(env: { url?: string; key?: string }, kv: KeyValueStorage): Promise<LottoStore> {
  if (env.url && env.key) {
    const { createClient } = await import('@supabase/supabase-js');
    return createSupabaseStore(createClient(env.url, env.key), kv);
  }
  return createLocalStore(kv);
}

/** public/data/lotto_initial.tsv (CP949 탭 구분) 를 읽어 기본 데이터셋을 만든다. */
export async function loadInitialDataset(): Promise<{ draws: Draw[]; report: DataReport }> {
  // force-cache 는 예전 파일을 영영 돌려줘 구버전 TSV(배출 방식 열 없음)가 남는다. no-cache 는 매번 ETag 로 확인한다.
  const res = await fetch(INITIAL_DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`기본 데이터를 불러오지 못했습니다 (HTTP ${res.status})`);
  const text = decodeBytes(new Uint8Array(await res.arrayBuffer()));
  return parseDelimitedText(text, 'lotto_initial.tsv');
}
