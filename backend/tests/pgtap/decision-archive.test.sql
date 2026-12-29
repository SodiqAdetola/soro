-- 0017_decision_archive.sql (2026-12-29): decisions kept after their content was cleared still
-- count in the agreement report, marked with their label; nothing can edit or add them by the API.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, aud, role) values
  ('a1000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated');
create function pg_temp.admin() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', 'a1000000-0000-4000-8000-00000000000a', 'role', 'authenticated',
    'app_metadata', json_build_object('role', 'admin'))::text, true);
$$;
create function pg_temp.checks(marks text, media text) returns jsonb language sql as $$
  select jsonb_build_object('verdict', 'approve', 'score', 1, 'checks', jsonb_build_array(
    jsonb_build_object('checkId', 'marks', 'verdict', marks, 'score', 1),
    jsonb_build_object('checkId', 'media', 'verdict', media, 'score', 1)));
$$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.content_decision_archive (event_id, label, item_id, version, language_code,
  content_type, event_kind, actor_id, validation, automated_verdict, human_decision, agreed,
  shadow_checks, at) values
  (900001, 'before reset', 'xf.gone1', 1, 'xf', 'text', 'transition', 'rev-xf-01',
    pg_temp.checks('pass', 'pass'), 'approve', 'approve', true,
    '[{"checkId":"check.x","verdict":"fail"}]', '2026-12-01T00:00:00Z'),
  (900002, 'before reset', 'xf.gone2', 1, 'xf', 'text', 'transition', 'rev-xf-01',
    pg_temp.checks('pass', 'pass'), 'approve', 'requestChanges', false,
    '[{"checkId":"check.x","verdict":"error"}]', '2026-12-01T00:00:00Z'),
  (900003, 'before reset', 'xf.gone3', 1, 'xf', 'text', 'transition', 'rev-xf-01',
    pg_temp.checks('pass', 'fail'), 'approve', 'approve', true, '[]', '2026-12-01T00:00:00Z'),
  (900004, 'before reset', 'yg.gone', 1, 'yg', 'text', 'transition', 'rev-xf-01',
    pg_temp.checks('pass', 'pass'), 'approve', 'approve', true, '[]', '2026-12-01T00:00:00Z');

select throws_ok($$ update public.content_decision_archive set agreed = true $$, 'P0001',
  'content_decision_archive is append-only', 'an archived decision is never edited');
select throws_ok($$ delete from public.content_decision_archive $$, 'P0001',
  'content_decision_archive is append-only', 'nor deleted');

set local role authenticated;
select pg_temp.admin();
select throws_ok($$ insert into public.content_decision_archive (event_id, label, item_id, version,
  language_code, content_type, event_kind, actor_id, automated_verdict, human_decision, agreed, at)
  values (1, 'x', 'x', 1, 'xf', 'text', 'transition', 'x', 'approve', 'approve', true, now()) $$,
  '42501', null, 'no API adds one, not even the maintainer''s');
create temp table r as select public.content_agreement_report('xf') as report;
select is((select (report ->> 'sampleSize')::int from r), 2,
  'archived decisions of the language count, less the one a system fault distorted');
select is((select (report ->> 'agreement')::numeric from r), 0.5, 'with their agreement');
select is((select (report -> 'perCheck' -> 'marks' ->> 'sampleSize')::int from r), 2,
  'per quality check');
select is((select (report -> 'perCheck' -> 'check.x' ->> 'sampleSize')::int from r), 1,
  'and per shadow check that ran');
select is((select report -> 'archived' from r), '[{"label":"before reset","count":2}]'::jsonb,
  'the report says how many are archived, and under which label');
select is((select report -> 'excluded' -> 'reasons' from r),
  '[{"reason":"systemFault","count":1}]'::jsonb, 'and why one is left out');
select * from finish();
rollback;
