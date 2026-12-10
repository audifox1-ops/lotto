-- =====================================================================
-- 로또 6/45 분석기 2.0 Supabase 스키마
-- Supabase 대시보드 → SQL Editor 에 붙여 넣고 실행하세요.
-- 이미 1.x 버전 스키마를 실행한 프로젝트는 파일 끝의 "기존 프로젝트 업그레이드" 블록을 실행하면 됩니다.
-- =====================================================================

-- 회차 데이터 -------------------------------------------------------------
create table if not exists public.lotto_draws (
  round            integer primary key,            -- 회차 (PK, upsert 기준)
  draw_date        date,                            -- 추첨일
  n1               smallint not null check (n1 between 1 and 45),
  n2               smallint not null check (n2 between 1 and 45),
  n3               smallint not null check (n3 between 1 and 45),
  n4               smallint not null check (n4 between 1 and 45),
  n5               smallint not null check (n5 between 1 and 45),
  n6               smallint not null check (n6 between 1 and 45),
  bonus            smallint not null check (bonus between 1 and 45),
  -- 1~5등 당첨금·당첨자 수 (등수별 1인당 당첨금 계산에 사용)
  first_win_amt    bigint,
  first_winners    integer,
  second_win_amt   bigint,
  second_winners   integer,
  third_win_amt    bigint,
  third_winners    integer,
  fourth_win_amt   bigint,
  fourth_winners   integer,
  fifth_win_amt    bigint,
  fifth_winners    integer,
  total_sales      bigint,
  -- 1등 배출 방식별 당첨자 수 (npm run enrich:wintypes 또는 주간 동기화로 채움, 미수집이면 null)
  auto_winners     integer,
  manual_winners   integer,
  semi_auto_winners integer,
  updated_at       timestamptz not null default now(),
  constraint lotto_draws_numbers_distinct check (
    n1 <> n2 and n1 <> n3 and n1 <> n4 and n1 <> n5 and n1 <> n6 and
    n2 <> n3 and n2 <> n4 and n2 <> n5 and n2 <> n6 and
    n3 <> n4 and n3 <> n5 and n3 <> n6 and
    n4 <> n5 and n4 <> n6 and
    n5 <> n6
  ),
  constraint lotto_draws_bonus_not_main check (
    bonus <> n1 and bonus <> n2 and bonus <> n3 and bonus <> n4 and bonus <> n5 and bonus <> n6
  )
);

-- 추천 보관함 -------------------------------------------------------------
create table if not exists public.saved_picks (
  id            uuid primary key default gen_random_uuid(),
  target_round  integer not null,                   -- 목표 회차 (기본: 최신 회차 + 1)
  mode          text not null check (mode in ('A', 'B', 'C', 'D', 'manual')),
  numbers       jsonb not null,                     -- [1, 2, 3, 4, 5, 6] 형태
  memo          text not null default '',
  created_at    timestamptz not null default now(),
  constraint saved_picks_numbers_shape check (
    jsonb_typeof(numbers) = 'array' and jsonb_array_length(numbers) = 6
  )
);

create index if not exists saved_picks_target_round_idx on public.saved_picks (target_round);
create index if not exists saved_picks_created_at_idx on public.saved_picks (created_at desc);

-- 실제 구매 내역 (구매 복기 & 자가학습) -------------------------------------
-- games 는 게임별 6개 번호 배열의 배열이며 1~10게임까지 허용합니다.
create table if not exists public.purchase_tickets (
  id            uuid primary key default gen_random_uuid(),
  round         integer not null,                   -- 구매 대상 회차
  source        text not null check (source in ('manual', 'auto', 'semi_auto', 'mixed', 'mode_A', 'mode_B', 'mode_C', 'mode_D')),
  games         jsonb not null,                     -- [[1,2,3,4,5,6], ...]
  game_sources  text[],                             -- 게임별 구매 방식 (QR 영수증 q/m/s 보존), 없으면 null
  cost          integer not null default 1000 check (cost >= 0),
  memo          text not null default '',
  created_at    timestamptz not null default now(),
  constraint purchase_tickets_games_shape check (
    jsonb_typeof(games) = 'array' and jsonb_array_length(games) between 1 and 10
  )
);

create index if not exists purchase_tickets_round_idx on public.purchase_tickets (round);
create index if not exists purchase_tickets_created_at_idx on public.purchase_tickets (created_at desc);

-- 회차별 사후 분석 기록 (회차당 1건, 구매 내역이 바뀌면 재계산) ------------------
create table if not exists public.feedback_logs (
  id                uuid primary key default gen_random_uuid(),
  round             integer not null unique,
  ticket_count      integer not null,
  total_games       integer not null,
  hit_summary       jsonb not null,                 -- 등수 분포, 평균 적중, 누적 상금 등
  failure_tags      jsonb not null,                 -- [{ tag, count, share }]
  deviations        jsonb not null,                 -- 합계·홀짝·구간 등 평균 편차
  diagnosis_summary text[] not null default '{}',   -- 한국어 진단 문장
  applied_profile   jsonb,                          -- 그 회차까지 누적된 AdaptiveProfile 스냅샷
  updated_at        timestamptz not null default now()
);

create index if not exists feedback_logs_round_idx on public.feedback_logs (round);

-- RLS (Row Level Security) ------------------------------------------------
-- 이 앱은 Supabase anon key 를 브라우저에 노출하는 구조입니다.
-- 아래 정책은 "개인용(본인만 사용)" 전제로 anon 역할에 읽기·쓰기를 허용합니다.
--
-- ⚠ 공개 배포(누구나 접속해 데이터를 바꿀 수 있는 상태)로 운영하려면
--   아래 "개인용 정책" 블록을 지우고, Supabase Auth 를 도입한 뒤
--   auth.uid() 기반 정책으로 바꾸세요. 회차 데이터는 select 만 공개하고
--   insert/update 는 관리자 계정만 허용하는 구성이 안전합니다.

alter table public.lotto_draws enable row level security;
alter table public.saved_picks enable row level security;
alter table public.purchase_tickets enable row level security;
alter table public.feedback_logs enable row level security;

-- ---- 개인용 정책 (anon 전체 허용) -----------------------------------------
drop policy if exists "lotto_draws_anon_all" on public.lotto_draws;
create policy "lotto_draws_anon_all" on public.lotto_draws
  for all to anon using (true) with check (true);

drop policy if exists "saved_picks_anon_all" on public.saved_picks;
create policy "saved_picks_anon_all" on public.saved_picks
  for all to anon using (true) with check (true);

drop policy if exists "purchase_tickets_anon_all" on public.purchase_tickets;
create policy "purchase_tickets_anon_all" on public.purchase_tickets
  for all to anon using (true) with check (true);

drop policy if exists "feedback_logs_anon_all" on public.feedback_logs;
create policy "feedback_logs_anon_all" on public.feedback_logs
  for all to anon using (true) with check (true);
-- ---- 개인용 정책 끝 ------------------------------------------------------

-- ---- 기존 프로젝트 업그레이드 (이미 1.x/2.0 스키마가 있을 때만 실행) ----------
-- saved_picks 의 mode 제약에 'D'(적응형 앙상블)를 추가합니다. 여러 번 실행해도 안전합니다.
alter table public.saved_picks drop constraint if exists saved_picks_mode_check;
alter table public.saved_picks add constraint saved_picks_mode_check
  check (mode in ('A', 'B', 'C', 'D', 'manual'));
-- 회차 데이터: 1~5등 당첨금·당첨자 수와 1등 배출 방식(자동·수동·반자동) 컬럼을 보장합니다.
alter table public.lotto_draws add column if not exists second_win_amt bigint;
alter table public.lotto_draws add column if not exists second_winners integer;
alter table public.lotto_draws add column if not exists third_win_amt bigint;
alter table public.lotto_draws add column if not exists third_winners integer;
alter table public.lotto_draws add column if not exists fourth_win_amt bigint;
alter table public.lotto_draws add column if not exists fourth_winners integer;
alter table public.lotto_draws add column if not exists fifth_win_amt bigint;
alter table public.lotto_draws add column if not exists fifth_winners integer;
alter table public.lotto_draws add column if not exists auto_winners integer;
alter table public.lotto_draws add column if not exists manual_winners integer;
alter table public.lotto_draws add column if not exists semi_auto_winners integer;
-- 구매 내역: 게임별 구매 방식 컬럼과 'mixed'(영수증 혼합) 출처를 추가합니다.
alter table public.purchase_tickets add column if not exists game_sources text[];
alter table public.purchase_tickets drop constraint if exists purchase_tickets_source_check;
alter table public.purchase_tickets add constraint purchase_tickets_source_check
  check (source in ('manual', 'auto', 'semi_auto', 'mixed', 'mode_A', 'mode_B', 'mode_C', 'mode_D'));
-- ---- 업그레이드 끝 -------------------------------------------------------
