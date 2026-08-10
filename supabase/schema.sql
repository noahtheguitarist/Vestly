-- Vestly account storage.
--
-- Run this once, in the Supabase dashboard -> SQL Editor -> New query -> Run.
-- It is safe to run again; every statement is idempotent.
--
-- Supabase Auth already owns emails, password hashes and sessions in its own
-- `auth.users` table, which this app never writes to directly. What's missing is
-- somewhere to keep the parts that are ours: the display name, and the saved app
-- state (intake, plan, portfolio, day-trading book) that lets a signed-in user pick
-- up on another device.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  -- One JSON blob rather than a column per feature: the app already stores this
  -- shape in localStorage, and it changes shape as features land. Reads and writes
  -- are always the whole document for one user, so there is nothing to gain from
  -- normalising it.
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Row-level security is what actually keeps one account's portfolio away from
-- another's. The app talks to Supabase with the publishable key, which is visible
-- to anyone — these policies, not the key, are the boundary. Without them the key
-- would read the whole table.
alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own"
  on public.profiles for select
  using ((select auth.uid()) = id);

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own"
  on public.profiles for insert
  with check ((select auth.uid()) = id);

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "profiles: delete own" on public.profiles;
create policy "profiles: delete own"
  on public.profiles for delete
  using ((select auth.uid()) = id);

-- Keep updated_at honest without the app having to remember.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Give every new account its profile row at signup. Without this the row would
-- only appear on the user's first save, which would leave anyone who confirmed
-- their email but never came back missing from the roster export.
--
-- security definer because the trigger runs during signup, before there is a
-- session to satisfy the insert policy above. search_path is pinned so the
-- elevated function can't be redirected at a table someone else controls.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
