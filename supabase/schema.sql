-- Musike sync: one row per account holding its whole library (favorites, playlists, history, followed channels and
-- where long videos were left), as the app's backup format stores it. Run once in the Supabase dashboard:
-- SQL Editor → New query → paste this → Run.

create table if not exists public.libraries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Signed-in people may use the table at all (newer projects don't grant this on new tables by themselves); which rows
-- they can touch is decided by the policies below. Visitors who aren't signed in get nothing.
grant select, insert, update, delete on public.libraries to authenticated;
revoke all on public.libraries from anon;

-- Row Level Security: each signed-in person can read and write their own row, and nobody else's. This is what makes
-- the publishable key safe to ship inside the app.
alter table public.libraries enable row level security;

drop policy if exists "Read own library" on public.libraries;
create policy "Read own library" on public.libraries
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Create own library" on public.libraries;
create policy "Create own library" on public.libraries
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Update own library" on public.libraries;
create policy "Update own library" on public.libraries
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own library" on public.libraries;
create policy "Delete own library" on public.libraries
  for delete to authenticated using ((select auth.uid()) = user_id);

-- The server sets the time of every write, so devices with wrong clocks can't confuse which version is newer.
create or replace function public.libraries_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists libraries_touch on public.libraries;
create trigger libraries_touch before insert or update on public.libraries
  for each row execute function public.libraries_touch();
