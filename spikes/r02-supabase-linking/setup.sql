-- R-02 spike schema. Run once in the Supabase SQL editor of the spike project.
-- Anonymous users get the `authenticated` role, so the same RLS policies cover them.
create table if not exists public.spike_progress (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lesson_id text not null,
  created_at timestamptz not null default now()
);

alter table public.spike_progress enable row level security;

-- Newer Supabase projects do not grant table privileges to the API roles automatically, so RLS
-- policies alone are not enough. Learners (including anonymous ones) are `authenticated`.
grant select, insert on public.spike_progress to authenticated;

drop policy if exists "own rows: select" on public.spike_progress;
create policy "own rows: select" on public.spike_progress
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own rows: insert" on public.spike_progress;
create policy "own rows: insert" on public.spike_progress
  for insert to authenticated with check (user_id = auth.uid());
