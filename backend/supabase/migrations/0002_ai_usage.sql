-- 0002_ai_usage (T051): AI cost logging and spending limits (data-model.md `ai_calls`,
-- `ai_budgets`; research A14; contracts/ai-interface.md "Cost").
--
-- Admin-only. The AI gateway (T121) writes with the service role, which bypasses RLS. These
-- tables never hold learner audio or learner text: only what is needed to account for cost.

create table public.ai_calls (
  request_id text primary key,
  task text not null,
  provider text not null,
  model text not null,
  prompt_id text,
  prompt_version text,
  cost_usd numeric(12, 6) not null check (cost_usd >= 0),
  latency_ms integer not null check (latency_ms >= 0),
  env text not null check (env in ('dev', 'prod')),
  at timestamptz not null default now(),
  -- Who made the call: 'tools' (content pipeline), 'gateway', or a learner's identity ID.
  actor text not null
);
alter table public.ai_calls enable row level security;

create index ai_calls_env_task_at on public.ai_calls (env, task, at);

create table public.ai_budgets (
  env text not null check (env in ('dev', 'prod')),
  task text not null,
  period text not null check (period in ('day', 'month')),
  limit_usd numeric(12, 2) not null check (limit_usd >= 0),
  primary key (env, task, period)
);
alter table public.ai_budgets enable row level security;

grant select on public.ai_calls to authenticated;
grant select, insert, update, delete on public.ai_budgets to authenticated;

create policy ai_calls_select_admin on public.ai_calls
  for select to authenticated
  using ((select public.auth_role()) = 'admin');

create policy ai_budgets_select_admin on public.ai_budgets
  for select to authenticated
  using ((select public.auth_role()) = 'admin');

create policy ai_budgets_insert_admin on public.ai_budgets
  for insert to authenticated
  with check ((select public.auth_role()) = 'admin');

create policy ai_budgets_update_admin on public.ai_budgets
  for update to authenticated
  using ((select public.auth_role()) = 'admin')
  with check ((select public.auth_role()) = 'admin');

create policy ai_budgets_delete_admin on public.ai_budgets
  for delete to authenticated
  using ((select public.auth_role()) = 'admin');
