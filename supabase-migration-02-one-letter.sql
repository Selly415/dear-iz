-- =====================================================================
-- DEAR IZ 추가 SQL: 한 브라우저당 편지 한 통
-- supabase-schema.sql을 "이미 실행한" 경우에만 이 파일을 실행하세요.
-- (처음 설치라면 supabase-schema.sql만 실행하면 이미 포함돼 있어요)
-- =====================================================================

alter table public.letters add column if not exists device_id uuid;

create unique index if not exists letters_one_per_device
  on public.letters (mailbox_id, device_id);

drop policy if exists "anyone sends before reveal" on public.letters;
create policy "anyone sends before reveal"
  on public.letters for insert
  to anon, authenticated
  with check (now() < public.reveal_at() and device_id is not null);

revoke insert on public.letters from anon, authenticated;
grant insert (mailbox_id, sender_name, body, color_key, device_id) on public.letters to anon, authenticated;
