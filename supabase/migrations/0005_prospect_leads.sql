-- Bullstreet Academy - 0005: Prospect Chart Challenge Leads
-- Public chart-reading funnel (prospect.html) captures guest leads without
-- creating auth accounts (no self-registration rule preserved).
-- Idempotent and pure ASCII, safe to paste in the Supabase SQL Editor.

-- ============================================================================
-- 1. Table
-- ============================================================================
create table if not exists public.prospect_leads (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  email         text not null check (char_length(email) between 3 and 254),
  phone         text not null check (char_length(phone) between 7 and 24),
  phone_country text not null default 'UG' check (char_length(phone_country) = 2),
  trades_alone  boolean,
  score         int not null check (score between 0 and 8),
  max_score     int not null default 8 check (max_score between 1 and 20),
  stops_hit     int not null default 0 check (stops_hit between 0 and 4),
  picks         jsonb not null default '[]'::jsonb
                check (jsonb_typeof(picks) = 'array' and pg_column_size(picks) <= 8000),
  experience    text check (experience is null or experience in ('beginner', 'intermediate', 'advanced')),
  readiness     text not null default 'indecisive' check (readiness in ('now', 'week', 'month', 'indecisive')),
  contact_pref  text not null default 'text' check (contact_pref in ('call', 'text')),
  best_time     text check (best_time is null or char_length(best_time) <= 40),
  status        text not null default 'new' check (status in ('new', 'contacted', 'enrolled', 'archived')),
  created_at    timestamptz not null default now()
);

create index if not exists prospect_leads_created_idx
  on public.prospect_leads (created_at desc);

-- ============================================================================
-- 2. Privileges + Row Level Security
-- Guests (anon) and signed-in users may INSERT a fresh lead only.
-- Only tutors/admins may read or update leads (uses recursion-safe current_role()).
-- Nobody can DELETE via the API.
-- ============================================================================
alter table public.prospect_leads enable row level security;

revoke all on public.prospect_leads from anon, authenticated;
grant insert on public.prospect_leads to anon, authenticated;
grant select, update on public.prospect_leads to authenticated;

drop policy if exists prospect_leads_insert_public on public.prospect_leads;
create policy prospect_leads_insert_public on public.prospect_leads
  for insert to anon, authenticated
  with check (status = 'new');

drop policy if exists prospect_leads_select_tutor on public.prospect_leads;
create policy prospect_leads_select_tutor on public.prospect_leads
  for select to authenticated
  using (public.current_role() in ('tutor', 'admin'));

drop policy if exists prospect_leads_update_tutor on public.prospect_leads;
create policy prospect_leads_update_tutor on public.prospect_leads
  for update to authenticated
  using (public.current_role() in ('tutor', 'admin'))
  with check (public.current_role() in ('tutor', 'admin'));
