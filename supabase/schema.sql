-- =====================================================================
-- 로또 6/45 분석기 2.0 Supabase 스키마
-- Supabase 대시보드 → SQL Editor 에 붙여 넣고 실행하세요.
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
  mode          text not null check (mode in ('A', 'B', 'C', 'manual')),
  numbers       jsonb not null,                     -- [1, 2, 3, 4, 5, 6] 형태
  memo          text not null default '',
  created_at    timestamptz not null default now(),
  constraint saved_picks_numbers_shape check (
    jsonb_typeof(numbers) = 'array' and jsonb_array_length(numbers) = 6
  )
);

create index if not exists saved_picks_target_round_idx on public.saved_picks (target_round);
create index if not exists saved_picks_created_at_idx on public.saved_picks (created_at desc);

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

-- ---- 개인용 정책 (anon 전체 허용) -----------------------------------------
drop policy if exists "lotto_draws_anon_all" on public.lotto_draws;
create policy "lotto_draws_anon_all" on public.lotto_draws
  for all to anon using (true) with check (true);

drop policy if exists "saved_picks_anon_all" on public.saved_picks;
create policy "saved_picks_anon_all" on public.saved_picks
  for all to anon using (true) with check (true);
-- ---- 개인용 정책 끝 ------------------------------------------------------
