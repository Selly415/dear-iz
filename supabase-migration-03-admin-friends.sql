-- =====================================================================
-- DEAR IZ 추가 SQL 03: 관리자 패널 · 공지 · IZ FRIENDS(친구·그룹·선물)
-- supabase-schema.sql을 이미 실행한 상태에서 이 파일을 실행하세요.
-- 기존 우체통·편지·IZ PALETTE·IZ MOMENTS는 건드리지 않아요.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. 관리자 (비밀번호는 해시로만 저장, 로그인하면 12시간짜리 세션 토큰 발급)
-- ---------------------------------------------------------------------
create table if not exists public.admin_config (
  id            boolean primary key default true check (id),
  password_hash text not null
);
-- 처음 비밀번호: letters1234  → 관리자 패널에서 꼭 바꿔주세요
insert into public.admin_config (password_hash)
values (extensions.crypt('letters1234', extensions.gen_salt('bf')))
on conflict (id) do nothing;

create table if not exists public.admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);
create table if not exists public.admin_attempts (
  at timestamptz not null default now()
);

alter table public.admin_config   enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.admin_attempts enable row level security;
-- 정책 없음 → 클라이언트는 직접 못 읽음. 아래 함수로만 접근.
revoke all on public.admin_config, public.admin_sessions, public.admin_attempts from anon, authenticated;

create or replace function public._admin_ok(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_sessions s
    where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
      and s.expires_at > now()
  )
$$;
revoke all on function public._admin_ok(text) from public, anon, authenticated;

-- 비밀번호 확인 → 토큰 반환 (틀리면 null). 10분에 10번 넘게 틀리면 잠시 잠김.
create or replace function public.admin_login(p_password text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash  text;
  v_token text;
begin
  if (select count(*) from public.admin_attempts where at > now() - interval '10 minutes') >= 10 then
    raise exception 'too_many_attempts';
  end if;
  select password_hash into v_hash from public.admin_config where id;
  if v_hash is null or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    insert into public.admin_attempts default values;
    return null;
  end if;
  delete from public.admin_sessions where expires_at < now();
  delete from public.admin_attempts where at < now() - interval '1 day';
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.admin_sessions (token_hash, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '12 hours');
  return v_token;
end
$$;

create or replace function public.admin_logout(p_token text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.admin_sessions
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create or replace function public.admin_change_password(p_token text, p_old text, p_new text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_hash text;
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  select password_hash into v_hash from public.admin_config where id;
  if extensions.crypt(coalesce(p_old, ''), v_hash) <> v_hash then raise exception 'wrong_password'; end if;
  if char_length(coalesce(p_new, '')) < 8 then raise exception 'too_short'; end if;
  update public.admin_config set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf')) where id;
  -- 바꾸면 지금 세션만 남기고 다른 곳에서 로그인한 관리자는 로그아웃
  delete from public.admin_sessions
  where token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');
end
$$;

-- 누가 우체통을 만들었는지 (이름·만든 시각만. 편지·색은 절대 안 내보냄)
create or replace function public.admin_mailboxes(p_token text)
returns table (title text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query select m.title, m.created_at from public.mailboxes m order by m.created_at desc;
end
$$;

create or replace function public.admin_stats(p_token text)
returns table (mailboxes bigint, profiles bigint, groups bigint)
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
    (select count(*) from public.groups);
end
$$;

-- ---------------------------------------------------------------------
-- 2. 공지 (관리자만 쓰고, 모두가 홈에서 봄)
-- ---------------------------------------------------------------------
create table if not exists public.notices (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 40),
  body       text not null check (char_length(body) between 1 and 1000),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.notices enable row level security;

create policy "anyone reads active notices"
  on public.notices for select
  to anon, authenticated
  using (active);

create or replace function public.admin_notices(p_token text)
returns setof public.notices
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query select * from public.notices n order by n.created_at desc;
end
$$;

create or replace function public.admin_post_notice(p_token text, p_title text, p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  insert into public.notices (title, body) values (trim(p_title), trim(p_body)) returning id into v_id;
  return v_id;
end
$$;

create or replace function public.admin_set_notice_active(p_token text, p_id uuid, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  update public.notices set active = p_active where id = p_id;
end
$$;

create or replace function public.admin_delete_notice(p_token text, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public._admin_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from public.notices where id = p_id;
end
$$;

grant execute on function
  public.admin_login(text), public.admin_logout(text),
  public.admin_change_password(text, text, text),
  public.admin_mailboxes(text), public.admin_stats(text),
  public.admin_notices(text), public.admin_post_notice(text, text, text),
  public.admin_set_notice_active(text, uuid, boolean), public.admin_delete_notice(text, uuid)
to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. IZ FRIENDS: 프로필 · 친구 · 그룹 · 선물
--    (우체통과 같은 익명 로그인 = 한 브라우저가 한 사람)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  nickname    text not null check (char_length(nickname) between 1 and 20),
  friend_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_at  timestamptz not null default now()
);

create table if not exists public.friendships (
  id         uuid primary key default gen_random_uuid(),
  requester  uuid not null references public.profiles (id) on delete cascade,
  addressee  uuid not null references public.profiles (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair
  on public.friendships (least(requester, addressee), greatest(requester, addressee));

create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 20),
  invite_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.gifts (
  id         uuid primary key default gen_random_uuid(),
  sender     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient  uuid not null references public.profiles (id) on delete cascade,
  gift_key   text not null check (gift_key in ('gift', 'cake', 'coffee', 'teddy', 'flower', 'choco', 'tree', 'star')),
  message    text not null check (char_length(message) between 1 and 300),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists gifts_recipient_idx on public.gifts (recipient, created_at desc);

-- 관계 확인용 함수 (정책 안에서 씀)
create or replace function public.is_friend(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
  )
$$;

create or replace function public.is_group_member(g uuid, u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m where m.group_id = g and m.user_id = u)
$$;

create or replace function public.shares_group(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members x
    join public.group_members y on y.group_id = x.group_id
    where x.user_id = a and y.user_id = b
  )
$$;

-- 내가 이름을 볼 수 있는 사람: 나, 친구, 같은 그룹, 친구 신청을 주고받은 사람
create or replace function public.can_see_profile(viewer uuid, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select viewer = target
      or public.shares_group(viewer, target)
      or exists (
        select 1 from public.friendships f
        where (f.requester = viewer and f.addressee = target)
           or (f.requester = target and f.addressee = viewer)
      )
$$;

grant execute on function public.is_friend(uuid, uuid), public.is_group_member(uuid, uuid),
  public.shares_group(uuid, uuid), public.can_see_profile(uuid, uuid) to authenticated;

alter table public.profiles      enable row level security;
alter table public.friendships   enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.gifts         enable row level security;

-- profiles
create policy "see connected profiles" on public.profiles for select to authenticated
  using (public.can_see_profile(auth.uid(), id));
create policy "create own profile" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke insert, update on public.profiles from anon, authenticated;
grant insert (nickname) on public.profiles to authenticated;
grant update (nickname) on public.profiles to authenticated;

-- friendships: 보기·지우기(거절/취소/친구 끊기)만 직접, 신청·수락은 함수로
create policy "see own friendships" on public.friendships for select to authenticated
  using (requester = auth.uid() or addressee = auth.uid());
create policy "remove own friendships" on public.friendships for delete to authenticated
  using (requester = auth.uid() or addressee = auth.uid());
revoke insert, update on public.friendships from anon, authenticated;

-- groups / members: 만들기·참여는 함수로
create policy "members see group" on public.groups for select to authenticated
  using (public.is_group_member(id, auth.uid()));
create policy "owner deletes group" on public.groups for delete to authenticated
  using (owner_id = auth.uid());
revoke insert, update on public.groups from anon, authenticated;

create policy "members see members" on public.group_members for select to authenticated
  using (public.is_group_member(group_id, auth.uid()));
create policy "leave group" on public.group_members for delete to authenticated
  using (user_id = auth.uid());
revoke insert, update on public.group_members from anon, authenticated;

-- gifts: 친구이거나 같은 그룹인 사람에게만 보낼 수 있음
create policy "send gift to connected" on public.gifts for insert to authenticated
  with check (
    sender = auth.uid() and recipient <> auth.uid()
    and (public.is_friend(auth.uid(), recipient) or public.shares_group(auth.uid(), recipient))
  );
create policy "see own gifts" on public.gifts for select to authenticated
  using (sender = auth.uid() or recipient = auth.uid());
create policy "recipient marks read" on public.gifts for update to authenticated
  using (recipient = auth.uid()) with check (recipient = auth.uid());
revoke insert, update, delete on public.gifts from anon, authenticated;
grant insert (recipient, gift_key, message) on public.gifts to authenticated;
grant update (read_at) on public.gifts to authenticated;

revoke all on public.profiles, public.friendships, public.groups, public.group_members, public.gifts from anon;

-- 친구 코드로 신청 (상대가 먼저 나에게 신청했으면 바로 친구가 됨)
create or replace function public.send_friend_request(p_code text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target uuid;
  existing public.friendships;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'no_profile'; end if;
  select id into target from public.profiles where friend_code = upper(trim(p_code));
  if target is null then return 'not_found'; end if;
  if target = me then return 'self'; end if;
  select * into existing from public.friendships
   where least(requester, addressee) = least(me, target) and greatest(requester, addressee) = greatest(me, target);
  if found then
    if existing.status = 'pending' and existing.requester = target then
      update public.friendships set status = 'accepted' where id = existing.id;
      return 'accepted';
    end if;
    return case when existing.status = 'accepted' then 'already_friends' else 'already_sent' end;
  end if;
  insert into public.friendships (requester, addressee) values (me, target);
  return 'sent';
end
$$;

create or replace function public.accept_friend_request(p_id uuid)
returns void
language sql volatile security definer set search_path = '' as $$
  update public.friendships set status = 'accepted'
  where id = p_id and addressee = auth.uid() and status = 'pending'
$$;

create or replace function public.create_group(p_name text)
returns table (id uuid, invite_code text)
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); g public.groups;
begin
  if me is null or not exists (select 1 from public.profiles p where p.id = me) then raise exception 'no_profile'; end if;
  if (select count(*) from public.groups x where x.owner_id = me) >= 10 then raise exception 'too_many_groups'; end if;
  insert into public.groups (name, owner_id) values (trim(p_name), me) returning * into g;
  insert into public.group_members (group_id, user_id) values (g.id, me);
  return query select g.id, g.invite_code;
end
$$;

create or replace function public.join_group(p_code text)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); gid uuid;
begin
  if me is null or not exists (select 1 from public.profiles p where p.id = me) then raise exception 'no_profile'; end if;
  select g.id into gid from public.groups g where g.invite_code = upper(trim(p_code));
  if gid is null then return null; end if;
  if (select count(*) from public.group_members m where m.group_id = gid) >= 50 then raise exception 'group_full'; end if;
  insert into public.group_members (group_id, user_id) values (gid, me) on conflict do nothing;
  return gid;
end
$$;

grant execute on function public.send_friend_request(text), public.accept_friend_request(uuid),
  public.create_group(text), public.join_group(text) to authenticated;
revoke execute on function public.send_friend_request(text), public.accept_friend_request(uuid),
  public.create_group(text), public.join_group(text) from anon, public;
