-- T051: ai_calls and ai_budgets are admin-only and hold no learner audio or text (0002_ai_usage.sql).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

select columns_are('public', 'ai_calls',
  array['request_id', 'task', 'provider', 'model', 'prompt_id', 'prompt_version', 'cost_usd', 'latency_ms', 'env', 'at', 'actor'],
  'ai_calls has only cost-accounting columns (no learner audio or text)');
select columns_are('public', 'ai_budgets', array['env', 'task', 'period', 'limit_usd'], 'ai_budgets columns');
select ok((select relrowsecurity from pg_class where oid = 'public.ai_calls'::regclass), 'RLS is on for ai_calls');
select ok((select relrowsecurity from pg_class where oid = 'public.ai_budgets'::regclass), 'RLS is on for ai_budgets');

-- Seed as the table owner (the gateway writes with the service role).
insert into public.ai_calls (request_id, task, provider, model, cost_usd, latency_ms, env, actor)
values ('req-1', 'draft.sentence', 'p', 'm', 0.0012, 340, 'dev', 'tools');
insert into public.ai_budgets values ('dev', 'draft.sentence', 'month', 5);

-- anon: nothing.
set local role anon;
select throws_ok('select * from public.ai_calls', '42501', null, 'anon cannot read ai_calls');
select throws_ok('select * from public.ai_budgets', '42501', null, 'anon cannot read ai_budgets');

-- A learner sees nothing and changes nothing.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","app_metadata":{"role":"learner"}}', true);
select is_empty('select * from public.ai_calls', 'a learner sees no ai_calls');
select is_empty('select * from public.ai_budgets', 'a learner sees no ai_budgets');
select throws_ok($$insert into public.ai_calls (request_id, task, provider, model, cost_usd, latency_ms, env, actor) values ('x', 't', 'p', 'm', 0, 0, 'dev', 'me')$$, '42501', null, 'a learner cannot write ai_calls');
select throws_ok($$insert into public.ai_budgets values ('dev', 't', 'day', 1)$$, '42501', null, 'a learner cannot write ai_budgets');

-- A reviewer is not an admin.
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","app_metadata":{"role":"reviewer"}}', true);
select is_empty('select * from public.ai_calls', 'a reviewer sees no ai_calls');

-- An admin reads both and manages budgets, but cannot write the cost log.
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","app_metadata":{"role":"admin"}}', true);
select results_eq('select request_id from public.ai_calls', $$values ('req-1'::text)$$, 'an admin reads ai_calls');
select lives_ok($$insert into public.ai_budgets values ('prod', 'check.toneDiacritics', 'day', 2)$$, 'an admin adds a budget');
select lives_ok($$update public.ai_budgets set limit_usd = 3 where env = 'prod'$$, 'an admin updates a budget');
select throws_ok($$insert into public.ai_calls (request_id, task, provider, model, cost_usd, latency_ms, env, actor) values ('y', 't', 'p', 'm', 0, 0, 'dev', 'me')$$, '42501', null, 'the cost log is written only by the service role');
select throws_ok($$insert into public.ai_budgets values ('dev', 't', 'week', 1)$$, '23514', null, 'period must be day or month');

select * from finish();
rollback;
