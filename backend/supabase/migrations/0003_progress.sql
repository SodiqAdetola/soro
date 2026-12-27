-- 0003_progress (T073, T209): learner progress on the server (data-model.md §2; research A8;
-- FR-037, FR-046, FR-073).
--
-- Every row belongs to one identity. Until T090 adds `learner_identities` (0006_identity.sql),
-- `identity_id` references `auth.users` with ON DELETE CASCADE; T090 repoints these foreign keys
-- to `learner_identities(id)` so that `delete_identity` removes everything in one transaction.
--
-- Learners may only READ their own rows. Every write goes through `sync_push`
-- (0004_sync_rpc.sql), which validates each op, so the payload rules (no answer text, FR-073)
-- cannot be bypassed with a direct insert.
--
-- Clocks: `hlc` columns hold the device HLC (engine/src/sync/hlc.ts) used by the merge.
-- `server_hlc` is the server's own clock at the moment the row last changed, assigned per
-- identity under a row lock (`sync_clocks`), so `sync_pull(sinceHlc)` never misses a row that
-- arrives late with an old device clock. HLCs compare as text with COLLATE "C".

create extension if not exists pg_cron;

create domain public.hlc as text collate "C"
  check (value ~ '^\d{15}\.\d{5}\.[A-Za-z0-9_-]*$');
create domain public.sync_id as text collate "C"
  check (value ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$');

-- The server clock per identity. Locking this row serialises one identity's pushes, so their
-- server HLCs are in commit order.
create table public.sync_clocks (
  identity_id uuid primary key references auth.users (id) on delete cascade,
  last_hlc public.hlc not null
);
alter table public.sync_clocks enable row level security;

-- Grow-only set (FR-037). Never deleted except with the identity.
create table public.lesson_completions (
  identity_id uuid not null references auth.users (id) on delete cascade,
  lesson_id public.sync_id not null,
  first_completed_hlc public.hlc not null,
  server_hlc public.hlc not null,
  primary key (identity_id, lesson_id)
);
alter table public.lesson_completions enable row level security;

-- Grow-only set. `first_unlocked_hlc` mirrors the device table and the engine state.
create table public.lesson_unlocks (
  identity_id uuid not null references auth.users (id) on delete cascade,
  lesson_id public.sync_id not null,
  first_unlocked_hlc public.hlc not null,
  server_hlc public.hlc not null,
  primary key (identity_id, lesson_id)
);
alter table public.lesson_unlocks enable row level security;

-- Last writer wins by (hlc, device_id); the device ID is the last part of the HLC. `state` is the
-- engine AttemptState only (never the saved answers, which may hold answer text), or JSON null
-- for a cleared attempt.
create table public.lesson_attempts (
  identity_id uuid not null references auth.users (id) on delete cascade,
  lesson_id public.sync_id not null,
  state jsonb not null,
  hlc public.hlc not null,
  device_id text not null,
  server_hlc public.hlc not null,
  primary key (identity_id, lesson_id)
);
alter table public.lesson_attempts enable row level security;

-- Last writer wins per key. micConsent never leaves the device.
create table public.learner_settings (
  identity_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$' and key <> 'micConsent'),
  value jsonb not null,
  hlc public.hlc not null,
  device_id text not null,
  server_hlc public.hlc not null,
  primary key (identity_id, key)
);
alter table public.learner_settings enable row level security;

-- Per-item history (FR-073): append-only, merged by union on outcome_id, no answer text.
create table public.learning_item_outcomes (
  outcome_id uuid primary key,
  identity_id uuid not null references auth.users (id) on delete cascade,
  course_id public.sync_id not null,
  lesson_id public.sync_id not null,
  exercise_id public.sync_id not null,
  learning_item_id public.sync_id not null,
  outcome text not null
    check (outcome in ('correct', 'acceptedWithDifferences', 'incorrect', 'skipped')),
  dimension_ids text[] not null default '{}' check (cardinality(dimension_ids) <= 16),
  input_kind text not null check (input_kind in ('typed', 'tiles', 'selected', 'spoken')),
  hlc public.hlc not null,
  device_id text not null,
  server_hlc public.hlc not null
);
alter table public.learning_item_outcomes enable row level security;

create index learning_item_outcomes_item on public.learning_item_outcomes
  (identity_id, learning_item_id, hlc);
create index learning_item_outcomes_pull on public.learning_item_outcomes (identity_id, server_hlc);
create index lesson_completions_pull on public.lesson_completions (identity_id, server_hlc);
create index lesson_unlocks_pull on public.lesson_unlocks (identity_id, server_hlc);
create index lesson_attempts_pull on public.lesson_attempts (identity_id, server_hlc);
create index learner_settings_pull on public.learner_settings (identity_id, server_hlc);

-- Makes sync idempotent: an op already applied for this identity is acknowledged and skipped.
-- Keyed per identity, so one learner's op IDs can never suppress another's.
create table public.sync_ops_applied (
  identity_id uuid not null references auth.users (id) on delete cascade,
  op_id uuid not null,
  applied_at timestamptz not null default now(),
  primary key (identity_id, op_id)
);
alter table public.sync_ops_applied enable row level security;
create index sync_ops_applied_at on public.sync_ops_applied (applied_at);

-- Owner-only reads. No insert, update or delete grants: writes go through sync_push.
grant select on public.lesson_completions, public.lesson_unlocks, public.lesson_attempts,
  public.learner_settings, public.learning_item_outcomes to authenticated;

create policy lesson_completions_select_owner on public.lesson_completions
  for select to authenticated using (identity_id = (select auth.uid()));
create policy lesson_unlocks_select_owner on public.lesson_unlocks
  for select to authenticated using (identity_id = (select auth.uid()));
create policy lesson_attempts_select_owner on public.lesson_attempts
  for select to authenticated using (identity_id = (select auth.uid()));
create policy learner_settings_select_owner on public.learner_settings
  for select to authenticated using (identity_id = (select auth.uid()));
create policy learning_item_outcomes_select_owner on public.learning_item_outcomes
  for select to authenticated using (identity_id = (select auth.uid()));

-- Pruning: applied op IDs are kept 30 days. A retry after that is applied again, which is
-- harmless because every op is idempotent by construction (engine/src/sync/merge.ts).
create function public.sync_prune_applied()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.sync_ops_applied where applied_at < now() - interval '30 days' returning 1
  )
  select count(*)::integer from gone
$$;

select cron.schedule('sync-ops-applied-prune', '17 3 * * *', 'select public.sync_prune_applied()');
