-- =====================================================================
-- DEAR IZ 추가 SQL 04: 그룹·선물 끄기 · 욕설 감지 · 차단 · 사용자별 통계
-- 03(관리자·친구)을 실행한 상태에서 이 파일을 실행하세요.
-- 기존 우체통·편지·친구 데이터는 그대로 남아요.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 그룹 · 선물(쪽지) 기능 끄기
--    데이터는 지우지 않고, 새로 만들거나 보내는 것만 막아요.
--    완전히 지우고 싶으면 맨 아래 "선택: 완전 삭제"를 실행하세요.
-- ---------------------------------------------------------------------
revoke execute on function public.create_group(text), public.join_group(text) from public, anon, authenticated;
drop policy if exists "send gift to connected" on public.gifts;
revoke insert on public.gifts from anon, authenticated;

-- 이름 보기 규칙에서 "같은 그룹" 조건 빼기 (이제 나 · 친구 · 친구 신청 주고받은 사람만)
create or replace function public.can_see_profile(viewer uuid, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select viewer = target
      or exists (
        select 1 from public.friendships f
        where (f.requester = viewer and f.addressee = target)
           or (f.requester = target and f.addressee = viewer)
      )
$$;

-- 옆 메뉴에서 우체통 이름만 바꿀 수 있게 (링크 주소·주인은 못 바꿈)
revoke update on public.mailboxes from anon, authenticated;
grant update (title) on public.mailboxes to authenticated;

-- ---------------------------------------------------------------------
-- 2. 친구의 우체통 링크 (친구 목록에서 바로 편지 쓰기)
-- ---------------------------------------------------------------------
create or replace function public.my_friends()
returns table (friendship_id uuid, friend_id uuid, nickname text, slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, p.id, p.nickname, m.slug
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  left join public.mailboxes m on m.owner_id = p.id
  where f.status = 'accepted'
    and (f.requester = auth.uid() or f.addressee = auth.uid())
  order by p.nickname
$$;
revoke all on function public.my_friends() from public, anon;
grant execute on function public.my_friends() to authenticated;

-- ---------------------------------------------------------------------
-- 3. 욕설 목록 · 감지 · 차단
-- ---------------------------------------------------------------------
-- 띄어쓰기·숫자·기호를 빼고 비교 ("시 1 발" → "시발")
create or replace function public._norm(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(coalesce(t, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z]', '', 'g'))
$$;

create table if not exists public.bad_words (
  word       text primary key check (char_length(word) between 1 and 20),
  created_at timestamptz not null default now()
);

-- 기본 목록 (관리자 화면에서 더하고 뺄 수 있어요)
insert into public.bad_words (word) values
  ('시발'), ('씨발'), ('시바'), ('씨바'), ('씨팔'), ('시팔'), ('ㅅㅂ'), ('ㅆㅂ'), ('ㅅㅂㄹㅁ'), ('쓰벌'), ('씌발'), ('십팔'),
  ('병신'), ('븅신'), ('빙신'), ('ㅂㅅ'), ('등신'),
  ('개새끼'), ('개새기'), ('개색기'), ('개색끼'), ('개세끼'), ('개쉐이'), ('ㄱㅅㄲ'), ('새끼'), ('ㅅㄲ'),
  ('좆'), ('좃같'), ('ㅈ같'), ('존나'), ('졸라'), ('ㅈㄴ'), ('지랄'), ('ㅈㄹ'),
  ('미친놈'), ('미친년'), ('미친새끼'), ('ㅁㅊ'), ('또라이'), ('돌아이'),
  ('닥쳐'), ('꺼져'), ('엿먹어'), ('썅'), ('쌍놈'), ('쌍년'), ('호로'),
  ('니미'), ('니애미'), ('느금마'), ('느그엄마'), ('애미'), ('애비'), ('ㄴㄱㅁ'),
  ('찐따'), ('창녀'), ('걸레'), ('씹'), ('ㅗ'),
  ('죽어'), ('뒤져'), ('뒤질'), ('자살해'),
  ('fuck'), ('fck'), ('shit'), ('bitch'), ('asshole'), ('motherfucker')
on conflict (word) do nothing;

create table if not exists public.blocked_devices (
  device_id  uuid primary key,
  reason     text,
  created_at timestamptz not null default now()
);

create table if not exists public.letter_flags (
  id          uuid primary key default gen_random_uuid(),
  letter_id   uuid references public.letters (id) on delete set null,
  mailbox_id  uuid references public.mailboxes (id) on delete cascade,
  device_id   uuid,
  sender_name text,
  words       text[] not null,
  status      text not null default 'open' check (status in ('open', 'dismissed', 'blocked')),
  created_at  timestamptz not null default now()
);
create index if not exists letter_flags_open_idx on public.letter_flags (status, created_at desc);

alter table public.bad_words       enable row level security;
alter table public.blocked_devices enable row level security;
alter table public.letter_flags    enable row level security;
revoke all on public.bad_words, public.blocked_devices, public.letter_flags from anon, authenticated;

-- 편지가 들어오면 욕설 검사 → 걸리면 관리자 알림(letter_flags)
create or replace function public._flag_letter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hay   text := public._norm(new.body) || '|' || public._norm(new.sender_name);
  found text[];
begin
  select array_agg(w.word order by w.word) into found
  from public.bad_words w
  where public._norm(w.word) <> '' and position(public._norm(w.word) in hay) > 0;
  if found is not null then
    insert into public.letter_flags (letter_id, mailbox_id, device_id, sender_name, words)
    values (new.id, new.mailbox_id, new.device_id, new.sender_name, found);
  end if;
  return new;
end
$$;

drop trigger if exists letters_flag on public.letters;
create trigger letters_flag
  after insert on public.letters
  for each row execute function public._flag_letter();

-- 차단된 브라우저는 편지를 못 보냄
create or replace function public.is_blocked_device(p_device uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.blocked_devices b where b.device_id = p_device)
$$;
grant execute on function public.is_blocked_device(uuid) to anon, authenticated;

drop policy if exists "anyone sends before reveal" on public.letters;
create policy "anyone sends before reveal"
  on public.letters for insert
  to anon, authenticated
  with check (
    now() < public.reveal_at()
    and device_id is not null
    and not public.is_blocked_device(device_id)
  );

-- ---------------------------------------------------------------------
-- 4. 관리자 함수
-- ---------------------------------------------------------------------
-- 사용자별: 우체통 이름 · 친구용 이름 · 받은 편지 수 · 친구 수
create or replace function public.admin_users(p_token text)
returns table (
  user_id       uuid,
  mailbox_title text,
  nickname      text,
  letters       bigint,
  friends       bigint,
  created_at    timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query
  with u as (
    select m.owner_id as id from public.mailboxes m
    union
    select p.id from public.profiles p
  )
  select u.id,
         m.title,
         p.nickname,
         coalesce((select count(*) from public.letters l where l.mailbox_id = m.id), 0),
         (select count(*) from public.friendships f
           where f.status = 'accepted' and (f.requester = u.id or f.addressee = u.id)),
         least(m.created_at, p.created_at)
  from u
  left join public.mailboxes m on m.owner_id = u.id
  left join public.profiles  p on p.id = u.id
  order by 6 desc;
end
$$;

drop function if exists public.admin_stats(text);
create function public.admin_stats(p_token text)
returns table (mailboxes bigint, profiles bigint, letters bigint, open_flags bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query select
    (select count(*) from public.mailboxes),
    (select count(*) from public.profiles),
    (select count(*) from public.letters),
    (select count(*) from public.letter_flags where status = 'open');
end
$$;

-- 욕설 알림 목록 (편지 본문은 안 내보냄: 걸린 단어 · 보낸 이름 · 받는 우체통만)
create or replace function public.admin_flags(p_token text)
returns table (
  id            uuid,
  created_at    timestamptz,
  sender_name   text,
  words         text[],
  mailbox_title text,
  device_id     uuid,
  status        text,
  blocked       boolean,
  letter_exists boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query
  select f.id, f.created_at, f.sender_name, f.words, m.title, f.device_id, f.status,
         f.device_id is not null and public.is_blocked_device(f.device_id),
         f.letter_id is not null
  from public.letter_flags f
  left join public.mailboxes m on m.id = f.mailbox_id
  order by (f.status = 'open') desc, f.created_at desc
  limit 200;
end
$$;

create or replace function public.admin_open_flag_count(p_token text)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return (select count(*) from public.letter_flags where status = 'open');
end
$$;

-- 보낸 브라우저 차단 (원하면 그 편지도 지움)
create or replace function public.admin_block_flag(p_token text, p_flag_id uuid, p_delete_letter boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare f public.letter_flags;
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  select * into f from public.letter_flags where id = p_flag_id;
  if not found then raise exception 'not_found'; end if;
  if f.device_id is null then raise exception 'no_device'; end if;
  insert into public.blocked_devices (device_id, reason)
  values (f.device_id, array_to_string(f.words, ', '))
  on conflict (device_id) do nothing;
  if p_delete_letter and f.letter_id is not null then
    delete from public.letters where id = f.letter_id;
  end if;
  -- 같은 브라우저에서 온 다른 알림도 함께 처리
  update public.letter_flags set status = 'blocked'
  where device_id = f.device_id and status = 'open';
  update public.letter_flags set status = 'blocked' where id = f.id;
end
$$;

create or replace function public.admin_dismiss_flag(p_token text, p_flag_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  update public.letter_flags set status = 'dismissed' where id = p_flag_id and status = 'open';
end
$$;

create or replace function public.admin_unblock(p_token text, p_device_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from public.blocked_devices where device_id = p_device_id;
end
$$;

create or replace function public.admin_blocked(p_token text)
returns table (device_id uuid, reason text, created_at timestamptz, last_sender text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query
  select b.device_id, b.reason, b.created_at,
         (select f.sender_name from public.letter_flags f where f.device_id = b.device_id order by f.created_at desc limit 1)
  from public.blocked_devices b
  order by b.created_at desc;
end
$$;

create or replace function public.admin_bad_words(p_token text)
returns table (word text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query select w.word from public.bad_words w order by w.word;
end
$$;

create or replace function public.admin_add_bad_word(p_token text, p_word text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  if public._norm(p_word) = '' then raise exception 'empty_word'; end if;
  insert into public.bad_words (word) values (trim(p_word)) on conflict (word) do nothing;
end
$$;

create or replace function public.admin_remove_bad_word(p_token text, p_word text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from public.bad_words where word = p_word;
end
$$;

grant execute on function
  public.admin_users(text), public.admin_stats(text), public.admin_flags(text),
  public.admin_open_flag_count(text), public.admin_block_flag(text, uuid, boolean),
  public.admin_dismiss_flag(text, uuid), public.admin_unblock(text, uuid),
  public.admin_blocked(text), public.admin_bad_words(text),
  public.admin_add_bad_word(text, text), public.admin_remove_bad_word(text, text)
to anon, authenticated;

-- ---------------------------------------------------------------------
-- 선택: 그룹·선물 데이터까지 완전히 지우고 싶을 때만 아래 주석을 풀고 실행
-- (되돌릴 수 없어요)
-- ---------------------------------------------------------------------
-- drop table if exists public.gifts;
-- drop table if exists public.group_members cascade;
-- drop table if exists public.groups cascade;
