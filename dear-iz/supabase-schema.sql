-- =====================================================================
-- DEAR IZ — Supabase schema + RLS (v2)
--
-- · 우체통 주인: Supabase 익명 로그인(signInAnonymously)
--   → 우체통을 만든 "그 브라우저"에서만 주인으로 인식됨 (계정·비밀번호 없음)
--   → Dashboard > Authentication > Sign In / Providers 에서
--     "Allow anonymous sign-ins" 를 켜야 함
-- · 편지 보내는 친구: 로그인 없이(anon) 보냄
-- · 편지 본문·색은 만든 사람만, 공개 시각(2027-01-01 00:00 KST) 이후에만 읽음
-- · 색은 IZ PALETTE 12색 중 하나만 고를 수 있고(색 이름 없음), 결과는 가장 많이 받은 색
--
-- 화면/기능 이름
--   DEAR IZ      사이트 이름
--   DEAR LETTER  친구가 편지를 써서 보내는 화면      → letters insert
--   IZ PALETTE   편지와 함께 고르는 12색             → iz_palette
--   IZ MOMENTS   1월 1일에 열리는 받은 편지 모음     → letters select (주인만)
--
-- SQL Editor에 통째로 붙여 넣고 실행하세요. (새 프로젝트 기준)
-- =====================================================================

-- ---------- 1. 설정: 공개 시각 (테스트 때 이 값만 바꾸면 됨) ----------
create table if not exists public.app_config (
  id        boolean primary key default true check (id),  -- 한 줄만 허용
  reveal_at timestamptz not null
);
insert into public.app_config (reveal_at)
values ('2027-01-01 00:00:00+09')
on conflict (id) do nothing;

alter table public.app_config enable row level security;
-- 정책 없음 → 클라이언트는 직접 못 읽고, 아래 함수로만 접근

create or replace function public.reveal_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select reveal_at from public.app_config where id
$$;

-- ---------- 2. IZ PALETTE (12월이니까 12색) ----------
create table if not exists public.iz_palette (
  key      text primary key,
  hex      text not null check (hex ~ '^#[0-9A-Fa-f]{6}$'),
  sort     int  not null unique
);

insert into public.iz_palette (key, hex, sort) values
  ('iz01', '#F4F6FB',  1),
  ('iz02', '#FFC857',  2),
  ('iz03', '#FF8A3D',  3),
  ('iz04', '#E63946',  4),
  ('iz05', '#8E2A4A',  5),
  ('iz06', '#7B4B3A',  6),
  ('iz07', '#2D6A4F',  7),
  ('iz08', '#7FD1B9',  8),
  ('iz09', '#8EC5FF',  9),
  ('iz10', '#B69CFF', 10),
  ('iz11', '#1D2B53', 11),
  ('iz12', '#D4AF37', 12)
on conflict (key) do update
  set hex = excluded.hex, sort = excluded.sort;

alter table public.iz_palette enable row level security;

create policy "anyone reads palette"
  on public.iz_palette for select
  to anon, authenticated
  using (true);

-- ---------- 3. 우체통 ----------
create table if not exists public.mailboxes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null unique default auth.uid()
             references auth.users (id) on delete cascade,  -- 브라우저 1개 = 우체통 1개
  slug       text not null unique
             default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  title      text not null check (char_length(title) between 1 and 30),
  created_at timestamptz not null default now()
);

alter table public.mailboxes enable row level security;

create policy "owner reads own mailbox"
  on public.mailboxes for select
  to authenticated
  using (owner_id = auth.uid());

create policy "owner creates own mailbox"
  on public.mailboxes for insert
  to authenticated
  with check (owner_id = auth.uid());

create policy "owner updates own mailbox"
  on public.mailboxes for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "owner deletes own mailbox"
  on public.mailboxes for delete
  to authenticated
  using (owner_id = auth.uid());

-- ---------- 4. 편지 (DEAR LETTER로 보내고, IZ MOMENTS에서 열람) ----------
create table if not exists public.letters (
  id          uuid primary key default gen_random_uuid(),
  mailbox_id  uuid not null references public.mailboxes (id) on delete cascade,
  sender_name text not null check (char_length(sender_name) between 1 and 20),
  body        text not null check (char_length(body) between 1 and 1000),
  color_key   text not null references public.iz_palette (key),  -- 팔레트 밖 색은 거부
  device_id   uuid,                                               -- 보낸 브라우저의 무작위 ID
  created_at  timestamptz not null default now()
);

create index if not exists letters_mailbox_id_idx on public.letters (mailbox_id);
-- 한 브라우저당 우체통 하나에 편지 한 통
create unique index if not exists letters_one_per_device
  on public.letters (mailbox_id, device_id);

alter table public.letters enable row level security;

-- 누구나(로그인 X 포함) 공개 시각 전까지만 보낼 수 있음
create policy "anyone sends before reveal"
  on public.letters for insert
  to anon, authenticated
  with check (now() < public.reveal_at() and device_id is not null);

-- 만든 사람만, 공개 시각 이후에만 읽을 수 있음
create policy "owner reads after reveal"
  on public.letters for select
  to authenticated
  using (
    now() >= public.reveal_at()
    and exists (
      select 1 from public.mailboxes m
      where m.id = letters.mailbox_id
        and m.owner_id = auth.uid()
    )
  );

-- 편지는 보낸 뒤 수정·삭제 불가
revoke update, delete on public.letters from anon, authenticated;
-- 보내는 사람이 created_at을 조작해 동점 순위를 바꾸지 못하게, 이 네 칸만 넣을 수 있음
revoke insert on public.letters from anon, authenticated;
grant insert (mailbox_id, sender_name, body, color_key, device_id) on public.letters to anon, authenticated;

-- ---------- 5. 공개 전용 함수 (본문·색은 절대 안 내보냄) ----------
-- 편지 쓰기 페이지 / 대기 화면용: slug로 우체통 정보 + 도착한 편지 수
create or replace function public.get_mailbox(p_slug text)
returns table (
  id           uuid,
  title        text,
  letter_count bigint,
  reveal_at    timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         m.title,
         (select count(*) from public.letters l where l.mailbox_id = m.id),
         public.reveal_at()
  from public.mailboxes m
  where m.slug = p_slug
$$;

revoke all on function public.get_mailbox(text) from public;
grant execute on function public.get_mailbox(text) to anon, authenticated;
grant execute on function public.reveal_at() to anon, authenticated;

-- ---------- 6. 결과: 나의 IZ PALETTE (IZ MOMENTS 화면에서 사용) ----------
-- security invoker → letters RLS가 그대로 적용됨
--   (주인이 아니거나 공개 전이면 빈 결과)
-- 많이 받은 순으로 12색 전부 반환, 첫 줄(rank = 1)이 "나의 색"
-- 동점이면 그 개수에 먼저 도달한 색(마지막 편지가 더 일찍 온 색)이 이김
create or replace function public.get_my_palette()
returns table (
  rank      int,
  color_key text,
  hex       text,
  votes     bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (
    select l.color_key, count(*) as votes, max(l.created_at) as last_at
    from public.letters l
    join public.mailboxes m on m.id = l.mailbox_id
    where m.owner_id = auth.uid()
    group by l.color_key
  )
  select (row_number() over (
            order by coalesce(mine.votes, 0) desc, mine.last_at asc nulls last, p.sort
          ))::int,
         p.key, p.hex, coalesce(mine.votes, 0)
  from public.iz_palette p
  left join mine on mine.color_key = p.key
  order by 1
$$;

revoke all on function public.get_my_palette() from public;
grant execute on function public.get_my_palette() to authenticated;
