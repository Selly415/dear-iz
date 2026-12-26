-- =====================================================================
-- DEAR IZ 추가 SQL 05: 우체통 200개 · 편지 1000개 제한, 1월 7일 닫기
-- 04를 실행한 상태에서 이 파일을 실행하세요.
--
-- 숫자나 날짜를 바꾸고 싶으면 나중에 이 한 줄만 고쳐서 실행하면 돼요:
--   update app_config set mailbox_limit = 200, letter_limit = 1000,
--     close_at = '2027-01-07 00:00:00+09';
-- =====================================================================

alter table public.app_config add column if not exists mailbox_limit int not null default 200;
alter table public.app_config add column if not exists letter_limit  int not null default 1000;
alter table public.app_config add column if not exists close_at timestamptz not null default '2027-01-07 00:00:00+09';

-- 공개: 2027-01-01 00:00 (한국 시간)  /  닫힘: 2027-01-07 00:00 (한국 시간)
update public.app_config
   set reveal_at = '2027-01-01 00:00:00+09',
       close_at  = '2027-01-07 00:00:00+09'
 where id;

create or replace function public.close_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select close_at from public.app_config where id
$$;
grant execute on function public.close_at() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. 사이트 상태 (누구나): 우체통·편지 수와 한도, 공개·닫힘 시각
-- ---------------------------------------------------------------------
create or replace function public.site_status()
returns table (
  mailbox_count bigint,
  mailbox_limit int,
  letter_count  bigint,
  letter_limit  int,
  reveal_at     timestamptz,
  close_at      timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.mailboxes),
         c.mailbox_limit,
         (select count(*) from public.letters),
         c.letter_limit,
         c.reveal_at,
         c.close_at
  from public.app_config c
  where c.id
$$;
grant execute on function public.site_status() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 한도 넘으면 DB가 거절 (동시에 눌러도 넘치지 않게 잠금)
-- ---------------------------------------------------------------------
create or replace function public._limit_mailboxes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('dear-iz:mailboxes'));
  if (select count(*) from public.mailboxes) >= (select mailbox_limit from public.app_config where id) then
    raise exception 'mailbox_limit';
  end if;
  return new;
end
$$;

drop trigger if exists mailboxes_limit on public.mailboxes;
create trigger mailboxes_limit
  before insert on public.mailboxes
  for each row execute function public._limit_mailboxes();

create or replace function public._limit_letters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('dear-iz:letters'));
  if (select count(*) from public.letters) >= (select letter_limit from public.app_config where id) then
    raise exception 'letter_limit';
  end if;
  return new;
end
$$;

drop trigger if exists letters_limit on public.letters;
create trigger letters_limit
  before insert on public.letters
  for each row execute function public._limit_letters();

-- ---------------------------------------------------------------------
-- 3. 1월 7일 0시가 지나면 IZ MOMENTS(편지 읽기)도 닫힘
-- ---------------------------------------------------------------------
drop policy if exists "owner reads after reveal" on public.letters;
create policy "owner reads after reveal"
  on public.letters for select
  to authenticated
  using (
    now() >= public.reveal_at()
    and now() < public.close_at()
    and exists (
      select 1 from public.mailboxes m
      where m.id = letters.mailbox_id
        and m.owner_id = auth.uid()
    )
  );

-- get_mailbox에 닫힘 시각 추가 (반환 칸이 바뀌어서 지우고 다시 만듦)
drop function if exists public.get_mailbox(text);
create function public.get_mailbox(p_slug text)
returns table (
  id           uuid,
  title        text,
  letter_count bigint,
  reveal_at    timestamptz,
  close_at     timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         m.title,
         (select count(*) from public.letters l where l.mailbox_id = m.id),
         public.reveal_at(),
         public.close_at()
  from public.mailboxes m
  where m.slug = p_slug
$$;
revoke all on function public.get_mailbox(text) from public;
grant execute on function public.get_mailbox(text) to anon, authenticated;
