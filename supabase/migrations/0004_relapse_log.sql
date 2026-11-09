-- Bullstreet Academy - 0004: Relapse Log
-- Public check-in feed: students admit when they broke their own trading
-- rules; the community upvotes the most honest relapses.
-- Idempotent and pure ASCII, like every migration before it.

-- ============================================================================
-- 1. Tables
-- ============================================================================
create table if not exists public.relapse_logs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  -- Display name stamped by the relapse_logs_stamp_author trigger below
  -- (profiles is RLS-gated, so the feed cannot join it for other users).
  author_name  text not null default 'Anonymous',
  rule_broken  text not null,
  note         text not null check (char_length(note) between 1 and 1000),
  created_at   timestamptz not null default now()
);

create table if not exists public.relapse_votes (
  log_id     uuid not null references public.relapse_logs(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (log_id, user_id)
);

create index if not exists relapse_logs_created_idx
  on public.relapse_logs (created_at desc);
create index if not exists relapse_votes_log_idx
  on public.relapse_votes (log_id);

-- ============================================================================
-- 2. Author name is stamped server-side (security definer reads profiles,
--    bypassing RLS) so a student cannot post under someone else's name.
-- ============================================================================
create or replace function public.stamp_relapse_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select coalesce(nullif(full_name, ''), 'Anonymous')
    into new.author_name
    from public.profiles
    where id = new.user_id;
  if new.author_name is null then
    new.author_name := 'Anonymous';
  end if;
  return new;
end;
$$;

drop trigger if exists relapse_logs_stamp_author on public.relapse_logs;
create trigger relapse_logs_stamp_author
  before insert on public.relapse_logs
  for each row execute function public.stamp_relapse_author();

-- ============================================================================
-- 3. Self-upvote guard: honesty cannot be farmed by upvoting yourself
-- ============================================================================
create or replace function public.guard_relapse_self_vote()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.relapse_logs where id = new.log_id and user_id = new.user_id) then
    raise exception 'You cannot upvote your own relapse';
  end if;
  return new;
end;
$$;

drop trigger if exists relapse_votes_no_self on public.relapse_votes;
create trigger relapse_votes_no_self
  before insert on public.relapse_votes
  for each row execute function public.guard_relapse_self_vote();

-- ============================================================================
-- 4. Row Level Security
-- ============================================================================
alter table public.relapse_logs  enable row level security;
alter table public.relapse_votes enable row level security;

-- The feed is community-wide: every signed-in user reads every relapse.
drop policy if exists relapse_logs_read on public.relapse_logs;
create policy relapse_logs_read on public.relapse_logs
  for select using (auth.role() = 'authenticated');

-- You post as yourself. The server-side trigger derives the display name.
drop policy if exists relapse_logs_insert_own on public.relapse_logs;
create policy relapse_logs_insert_own on public.relapse_logs
  for insert with check (user_id = auth.uid());

-- Edit or delete only your own honesty.
drop policy if exists relapse_logs_update_own on public.relapse_logs;
create policy relapse_logs_update_own on public.relapse_logs
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists relapse_logs_delete_own on public.relapse_logs;
create policy relapse_logs_delete_own on public.relapse_logs
  for delete using (user_id = auth.uid());

-- Votes: readable by all, cast only as yourself (self-vote blocked by trigger),
-- withdrawable (toggle off).
drop policy if exists relapse_votes_read on public.relapse_votes;
create policy relapse_votes_read on public.relapse_votes
  for select using (auth.role() = 'authenticated');

drop policy if exists relapse_votes_insert_own on public.relapse_votes;
create policy relapse_votes_insert_own on public.relapse_votes
  for insert with check (user_id = auth.uid());

drop policy if exists relapse_votes_delete_own on public.relapse_votes;
create policy relapse_votes_delete_own on public.relapse_votes
  for delete using (user_id = auth.uid());
