-- T071 and T208: progress tables, owner-only access, and the sync RPCs (0003_progress.sql,
-- 0004_sync_rpc.sql; data-model.md §2; contracts/backend-api.md "Sync").
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

-- Two registered learners (progress rows belong to learner_identities since T090).
insert into auth.users (id, aud, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'authenticated', 'authenticated');
insert into public.learner_identities (id, age_band, age_policy_version, country) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'adult', '1.0.0', 'GB'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'adult', '1.0.0', 'GB');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'is_anonymous', true)::text, true);
$$;
create function pg_temp.hlc(ms bigint, dev text default 'dev-a') returns text language sql as $$
  select lpad(ms::text, 15, '0') || '.00000.' || dev;
$$;
create function pg_temp.op(kind text, op_id text, ms bigint, body jsonb, dev text default 'dev-a')
returns jsonb language sql as $$
  select jsonb_build_object('opId', op_id, 'kind', kind, 'hlc', pg_temp.hlc(ms, dev),
    'deviceId', dev) || body;
$$;
create function pg_temp.push(ops jsonb) returns jsonb language sql as $$
  select public.sync_push(jsonb_build_object('ops', ops));
$$;

grant execute on function pg_temp.as_user(text), pg_temp.hlc(bigint, text),
  pg_temp.op(text, text, bigint, jsonb, text), pg_temp.push(jsonb) to authenticated;

-- Schema and RLS ---------------------------------------------------------------------------
select has_table('public', t, t) from unnest(array['lesson_completions', 'lesson_unlocks',
  'lesson_attempts', 'learner_settings', 'learning_item_outcomes', 'sync_ops_applied']) t;
select ok(bool_and(relrowsecurity), 'RLS is on for every progress table')
  from pg_class where relnamespace = 'public'::regnamespace and relname in ('lesson_completions',
  'lesson_unlocks', 'lesson_attempts', 'learner_settings', 'learning_item_outcomes',
  'sync_ops_applied', 'sync_clocks');
select ok(not has_table_privilege('authenticated', 'public.sync_ops_applied', 'select'),
  'sync_ops_applied: no access for learners');
select ok(not has_table_privilege('authenticated', 'public.' || t, 'insert')
  and not has_table_privilege('authenticated', 'public.' || t, 'update')
  and not has_table_privilege('authenticated', 'public.' || t, 'delete'),
  t || ': writes only through sync_push')
  from unnest(array['lesson_completions', 'lesson_unlocks', 'lesson_attempts',
    'learner_settings', 'learning_item_outcomes']) t;
select hasnt_column('public', 'learning_item_outcomes', c, 'learning_item_outcomes has no ' || c)
  from unnest(array['text', 'answer', 'value', 'input']) c;
select ok(not has_function_privilege('anon', 'public.sync_push(jsonb)', 'execute'),
  'anon cannot call sync_push');

-- sync_push: apply, ack and idempotence ----------------------------------------------------
set local role authenticated;
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-00000000000a');

select is(
  pg_temp.push(jsonb_build_array(
    pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000001', 20, '{"lessonId":"l1"}'),
    pg_temp.op('unlockLesson', '0190a000-0000-7000-8000-000000000002', 20, '{"lessonId":"l2"}'),
    pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000003', 21,
      '{"lessonId":"l2","state":{"v":1,"lessonId":"l2","queue":["e1"],"answered":[],"skipped":[],"skippedModalities":[],"position":0}}'),
    pg_temp.op('putSetting', '0190a000-0000-7000-8000-000000000004', 22, '{"key":"theme","value":"dark"}'),
    pg_temp.op('putSetting', '0190a000-0000-7000-8000-000000000005', 23, '{"key":"micConsent","value":true}'),
    pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000006', 24,
      '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000a1","learningItemId":"li.1","outcome":"incorrect","dimensionIds":["tone"]}]}')
  )) -> 'appliedOpIds',
  '["0190a000-0000-7000-8000-000000000001","0190a000-0000-7000-8000-000000000002","0190a000-0000-7000-8000-000000000003","0190a000-0000-7000-8000-000000000004","0190a000-0000-7000-8000-000000000005","0190a000-0000-7000-8000-000000000006"]'::jsonb,
  'every op is acknowledged, including the ignored micConsent');

select is((select count(*)::int from public.lesson_completions), 1, 'the completion is stored');
select is((select count(*)::int from public.learner_settings), 1, 'micConsent is never stored');
select is((select count(*)::int from public.learning_item_outcomes), 1, 'the item outcome is stored');

-- The same ops again: acknowledged, nothing duplicated.
select is(
  jsonb_array_length(pg_temp.push(jsonb_build_array(
    pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000001', 20, '{"lessonId":"l1"}'),
    pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000006', 24,
      '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000a1","learningItemId":"li.1","outcome":"incorrect","dimensionIds":["tone"]}]}')
  )) -> 'appliedOpIds'), 2, 'replayed ops are acknowledged again');
select is((select count(*)::int from public.lesson_completions), 1, 'replay: no duplicate completion');
select is((select count(*)::int from public.learning_item_outcomes), 1, 'replay: no duplicate outcome');

-- A new op with an outcome ID already present: ignored (grow-only set by outcomeId).
select lives_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000007', 25,
    '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000a1","learningItemId":"li.1","outcome":"correct","dimensionIds":[]},{"outcomeId":"0190a000-0000-7000-8000-0000000000a2","learningItemId":"li.2","outcome":"correct","dimensionIds":[]}]}'))) $$,
  'a duplicate outcome ID in a new op is accepted');
select is((select outcome from public.learning_item_outcomes
  where outcome_id = '0190a000-0000-7000-8000-0000000000a1'), 'incorrect',
  'a duplicate outcome ID never overwrites the stored outcome');
select is((select count(*)::int from public.learning_item_outcomes), 2, 'the new outcome is added');

-- Merge semantics.
select pg_temp.push(jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000010', 5, '{"lessonId":"l1"}', 'dev-b'),
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000011', 10, '{"lessonId":"l2","state":{"v":1,"position":9}}', 'dev-b'),
  pg_temp.op('putSetting', '0190a000-0000-7000-8000-000000000012', 99, '{"key":"theme","value":"light"}', 'dev-b')
));
select is((select first_completed_hlc::text from public.lesson_completions where lesson_id = 'l1'),
  pg_temp.hlc(5, 'dev-b'), 'a completion keeps its earliest HLC');
select is((select state from public.lesson_attempts where lesson_id = 'l2'),
  '{"v":1,"lessonId":"l2","queue":["e1"],"answered":[],"skipped":[],"skippedModalities":[],"position":0}'::jsonb,
  'an older attempt does not overwrite a newer one');
select is((select value from public.learner_settings where key = 'theme'), '"light"'::jsonb,
  'a newer setting wins');
select pg_temp.push(jsonb_build_array(
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000013', 21, '{"lessonId":"l2","state":null}', 'dev-b')));
select is((select state from public.lesson_attempts where lesson_id = 'l2'), 'null'::jsonb,
  'an HLC tie is broken by device ID (dev-b > dev-a), and a cleared attempt is stored');

-- T270: the state the engine saves (Session.serialize(), backend/tests/fixtures/attempt-state.json)
-- is accepted, `missed` included; before 0011 it was refused as VALIDATION, with its whole batch.
select lives_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000030', 26, '{"lessonId":"l7"}'),
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000031', 26,
    '{"lessonId":"l1","state":{"v":1,"lessonId":"l1","queue":["e4","e1"],"answered":["e2"],"skipped":[{"exerciseId":"e3","reason":"modality"}],"skippedModalities":["listening"],"position":2,"seenItems":["li.e1","li.e2"],"missed":["e1"]}}'))) $$,
  'an attempt state as the engine serializes it, with missed, is accepted');
select is((select state from public.lesson_attempts where lesson_id = 'l1'),
  '{"v":1,"lessonId":"l1","queue":["e4","e1"],"answered":["e2"],"skipped":[{"exerciseId":"e3","reason":"modality"}],"skippedModalities":["listening"],"position":2,"seenItems":["li.e1","li.e2"],"missed":["e1"]}'::jsonb, 'and stored as sent');
select is((select count(*)::int from public.lesson_completions where lesson_id = 'l7'), 1,
  'and the rest of its batch is applied');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000032', 27,
    '{"lessonId":"l1","state":{"v":1,"missed":["the answer was ọmọ"]}}'))) $$,
  'P0001', 'VALIDATION', 'free text in missed is rejected: it is a list of IDs');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000033', 27,
    '{"lessonId":"l1","state":{"v":1,"missed":"e1"}}'))) $$,
  'P0001', 'VALIDATION', 'missed that is not a list is rejected');

-- Payload validation: nothing that could carry answer text (FR-073).
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000020', 30,
    '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","text":"ọmọ","items":[]}'))) $$,
  'P0001', 'VALIDATION', 'an op with an extra text field is rejected');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000021', 30,
    '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000b1","learningItemId":"li.1","outcome":"correct","dimensionIds":[],"answer":"ọmọ"}]}'))) $$,
  'P0001', 'VALIDATION', 'an item with an extra answer field is rejected');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000022', 30,
    '{"courseId":"c1","lessonId":"l2","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000b2","learningItemId":"the answer was ọmọ","outcome":"correct","dimensionIds":[]}]}'))) $$,
  'P0001', 'VALIDATION', 'free text in an ID field is rejected');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000023', 30,
    '{"lessonId":"l2","state":{"v":1,"answers":[{"input":{"value":"ọmọ"}}]}}'))) $$,
  'P0001', 'VALIDATION', 'an attempt state carrying answers is rejected');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-0000000000c1', 30, '{"lessonId":"l9"}'),
  pg_temp.op('completeLesson', 'not-a-uuid', 30, '{"lessonId":"l9"}'))) $$,
  'P0001', 'VALIDATION', 'an op ID that is not a UUID is rejected, with its whole batch');
select throws_ok($$ select pg_temp.push(jsonb_build_array(jsonb_build_object(
  'opId', '0190a000-0000-7000-8000-000000000024', 'kind', 'completeLesson',
  'hlc', pg_temp.hlc(30, 'dev-x'), 'deviceId', 'dev-a', 'lessonId', 'l9'))) $$,
  'P0001', 'VALIDATION', 'an HLC from another device than the op''s is rejected');
select throws_ok($$ select pg_temp.push(jsonb_build_array(
  pg_temp.op('dropTable', '0190a000-0000-7000-8000-000000000025', 30, '{}'))) $$,
  'P0001', 'VALIDATION', 'an unknown op kind is rejected');
select is((select count(*)::int from public.lesson_completions where lesson_id = 'l9'), 0,
  'a rejected batch applies nothing');

-- sync_pull ---------------------------------------------------------------------------------
select is(jsonb_array_length(public.sync_pull(null) -> 'itemOutcomes'), 2,
  'sync_pull from the start returns every item outcome');
select is((public.sync_pull(null) -> 'settings' -> 0 ->> 'key'), 'theme', 'and the settings');
select ok(public.sync_pull(null) ? 'serverHlc', 'and the server clock');
select is(public.sync_pull(public.sync_pull(null) ->> 'serverHlc')
  - 'serverHlc', '{"completions":[],"unlocks":[],"attempts":[],"settings":[],"itemOutcomes":[]}'::jsonb,
  'sync_pull after the latest server clock returns nothing new');
select is(public.sync_pull(null) -> 'itemOutcomes' -> 0 ?& array['outcomeId', 'learningItemId',
  'outcome', 'dimensionIds', 'courseId', 'lessonId', 'exerciseId', 'inputKind', 'hlc'], true,
  'pulled item outcomes carry the op fields');

-- Owner only -------------------------------------------------------------------------------
select pg_temp.as_user('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.lesson_completions)
  + (select count(*)::int from public.learning_item_outcomes)
  + (select count(*)::int from public.learner_settings)
  + (select count(*)::int from public.lesson_attempts), 0,
  'another learner sees none of these rows');
select is(jsonb_array_length(public.sync_pull(null) -> 'itemOutcomes'), 0,
  'and sync_pull returns none of them');
select pg_temp.push(jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000001', 20, '{"lessonId":"lb"}')));
select is((select count(*)::int from public.lesson_completions), 1,
  'the same op ID from another learner is applied for that learner');
select throws_ok($$ update public.learning_item_outcomes set outcome = 'correct' $$, '42501', null,
  'a learner cannot update item outcomes');
select throws_ok($$ delete from public.learning_item_outcomes $$, '42501', null,
  'a learner cannot delete item outcomes');

-- delete_identity (T090) removes every row, and the auth user.
reset role;
select public.delete_identity('aaaaaaaa-0000-4000-8000-00000000000a', 'app');
select is((select count(*)::int from public.learning_item_outcomes
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.lesson_completions
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.lesson_unlocks
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.lesson_attempts
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.learner_settings
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.sync_ops_applied
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.sync_clocks
  where identity_id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from public.learner_identities
  where id = 'aaaaaaaa-0000-4000-8000-00000000000a')
  + (select count(*)::int from auth.users
  where id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 0,
  'delete_identity removes the identity, its progress, outcomes, applied ops, clock and auth user');

-- Pruning sync_ops_applied after 30 days.
update public.sync_ops_applied set applied_at = now() - interval '31 days';
select public.sync_prune_applied();
select is((select count(*)::int from public.sync_ops_applied), 0, 'applied ops older than 30 days are pruned');
select is((select count(*)::int from cron.job where jobname = 'sync-ops-applied-prune'), 1,
  'the prune job is scheduled');

select * from finish();
rollback;
