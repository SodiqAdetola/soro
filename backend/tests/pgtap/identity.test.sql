-- T085: identity, deletion and support recovery (0006_identity.sql; data-model.md §2;
-- contracts/backend-api.md "Identity and accounts"; FR-040, FR-043, FR-044, FR-048, FR-049).
--
-- Usage events (FR-056) join the cascade when T139 adds `usage_events` (0008); that task extends
-- this file.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

insert into auth.users (id, aud, role, is_anonymous) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', true),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', true),
  ('cccccccc-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', false);

create function pg_temp.as_user(uid text, role text default null) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'is_anonymous', true,
      'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.register(body jsonb) returns jsonb language sql as $$
  select public.register_identity(body);
$$;
create function pg_temp.hlc(ms bigint) returns text language sql as $$
  select lpad(ms::text, 15, '0') || '.00000.dev-a';
$$;
create function pg_temp.op(kind text, op_id text, ms bigint, body jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('opId', op_id, 'kind', kind, 'hlc', pg_temp.hlc(ms),
    'deviceId', 'dev-a') || body;
$$;
grant execute on function pg_temp.as_user(text, text), pg_temp.register(jsonb),
  pg_temp.hlc(bigint), pg_temp.op(text, text, bigint, jsonb) to authenticated;

-- Schema ------------------------------------------------------------------------------------
select has_table('public', t, t) from unnest(array['learner_identities', 'deletion_requests',
  'support_recovery_requests', 'email_code_events']) t;
select columns_are('public', 'learner_identities',
  array['id', 'created_at', 'age_band', 'age_policy_version', 'country', 'reinstall_safe'],
  'learner_identities holds only the age band, never a date of birth (FR-044)');
select ok(not exists (select 1 from information_schema.columns where table_schema = 'public'
  and column_name ~* '(birth|dob)'), 'no table has a date-of-birth column');
select ok(bool_and(relrowsecurity), 'RLS is on for every identity table')
  from pg_class where relnamespace = 'public'::regnamespace and relname in
  ('learner_identities', 'deletion_requests', 'support_recovery_requests', 'email_code_events');
select ok(not has_table_privilege('authenticated', 'public.learner_identities', 'insert')
  and not has_table_privilege('authenticated', 'public.learner_identities', 'update')
  and not has_table_privilege('authenticated', 'public.learner_identities', 'delete'),
  'learner_identities: writes only through register_identity');
select ok(not has_table_privilege('authenticated', 'public.' || t, 'select'),
  t || ': no access for learners')
  from unnest(array['deletion_requests', 'email_code_events']) t;
select ok(not has_function_privilege('authenticated', f, 'execute')
  and not has_function_privilege('anon', f, 'execute'), f || ': service role only')
  from unnest(array['public.delete_identity(uuid, text)',
    'public.merge_identity(uuid, uuid, jsonb)', 'public.email_code_take_request(text)',
    'public.email_code_locked(text)', 'public.email_code_record_wrong(text)',
    'public.email_code_release_request(text)',
    'public.support_recovery_resolve(uuid, uuid, uuid)']) f;

-- register_identity ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-00000000000a');
select is(pg_temp.register('{"ageBand":"13-17","agePolicyVersion":"1.0.0","country":"GB",
  "deviceId":"dev-a","reinstallSafe":true}') ->> 'identityId',
  'aaaaaaaa-0000-4000-8000-00000000000a', 'register_identity returns the caller''s ID');
select is((select age_band || ' ' || country || ' ' || reinstall_safe::text
  from public.learner_identities), '13-17 GB true', 'the age band, country and reinstall flag are stored');
select lives_ok($$ select pg_temp.register('{"ageBand":"adult","agePolicyVersion":"1.0.1",
  "country":"US","deviceId":"dev-b","reinstallSafe":false}') $$, 'registering again is accepted');
select is((select age_band || ' ' || reinstall_safe::text from public.learner_identities),
  '13-17 false', 'registering again keeps the first age band and updates the reinstall flag');
select throws_ok($$ select pg_temp.register('{"ageBand":"13-17","agePolicyVersion":"1.0.0",
  "country":"GB","deviceId":"dev-a","reinstallSafe":true,"dateOfBirth":"2010-01-01"}') $$,
  'P0001', 'VALIDATION', 'a date of birth is rejected');
select throws_ok($$ select pg_temp.register('{"ageBand":"12","agePolicyVersion":"1.0.0",
  "country":"GB","deviceId":"dev-a","reinstallSafe":true}') $$,
  'P0001', 'VALIDATION', 'an unknown age band is rejected');
select throws_ok($$ select pg_temp.register('{"ageBand":"adult","agePolicyVersion":"one",
  "country":"gb","deviceId":"dev-a","reinstallSafe":"yes"}') $$,
  'P0001', 'VALIDATION', 'malformed fields are rejected');

select pg_temp.as_user('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.learner_identities), 0,
  'another learner cannot see the identity');
select throws_ok($$ select public.sync_push(jsonb_build_object('ops', jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-0000000000f1', 1, '{"lessonId":"l1"}')))) $$,
  'P0001', 'FORBIDDEN', 'sync_push is refused before register_identity');
select lives_ok($$ select pg_temp.register('{"ageBand":"adult","agePolicyVersion":"1.0.0",
  "country":"CA","deviceId":"dev-b","reinstallSafe":false}') $$, 'learner B registers');
select is((select count(*)::int from public.learner_identities), 1, 'B sees only its own identity');
select throws_ok($$ update public.learner_identities set age_band = 'adult' $$, '42501', null,
  'a learner cannot change the identity directly');

select pg_temp.as_user('cccccccc-0000-4000-8000-00000000000c', 'admin');
select is((select count(*)::int from public.learner_identities), 2, 'an admin can read identities');

-- Progress for A and B.
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($$ select public.sync_push(jsonb_build_object('ops', jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000001', 10, '{"lessonId":"l1"}'),
  pg_temp.op('unlockLesson', '0190a000-0000-7000-8000-000000000002', 10, '{"lessonId":"l2"}'),
  pg_temp.op('putAttempt', '0190a000-0000-7000-8000-000000000003', 11, '{"lessonId":"l2","state":null}'),
  pg_temp.op('putSetting', '0190a000-0000-7000-8000-000000000004', 12, '{"key":"theme","value":"dark"}'),
  pg_temp.op('recordItemOutcomes', '0190a000-0000-7000-8000-000000000005', 13,
    '{"courseId":"c1","lessonId":"l1","exerciseId":"e1","inputKind":"typed","items":[{"outcomeId":"0190a000-0000-7000-8000-0000000000a1","learningItemId":"li.1","outcome":"correct","dimensionIds":[]}]}')
))) $$, 'A pushes progress after registering');
select pg_temp.as_user('bbbbbbbb-0000-4000-8000-00000000000b');
select lives_ok($$ select public.sync_push(jsonb_build_object('ops', jsonb_build_array(
  pg_temp.op('completeLesson', '0190a000-0000-7000-8000-000000000011', 10, '{"lessonId":"l1"}'),
  pg_temp.op('putSetting', '0190a000-0000-7000-8000-000000000012', 12, '{"key":"theme","value":"light"}')
))) $$, 'B pushes progress');

-- delete_identity ---------------------------------------------------------------------------
reset role;
create function pg_temp.rows_of(uid uuid) returns integer language sql as $$
  select ((select count(*) from public.learner_identities where id = uid)
    + (select count(*) from public.lesson_completions where identity_id = uid)
    + (select count(*) from public.lesson_unlocks where identity_id = uid)
    + (select count(*) from public.lesson_attempts where identity_id = uid)
    + (select count(*) from public.learner_settings where identity_id = uid)
    + (select count(*) from public.learning_item_outcomes where identity_id = uid)
    + (select count(*) from public.sync_ops_applied where identity_id = uid)
    + (select count(*) from public.sync_clocks where identity_id = uid)
    + (select count(*) from auth.users where id = uid))::integer
$$;
select is(pg_temp.rows_of('aaaaaaaa-0000-4000-8000-00000000000a'), 13, 'A has rows everywhere');

-- Transactional: a failure at the last step leaves everything in place.
create function pg_temp.refuse() returns trigger language plpgsql as $$
begin raise exception 'simulated failure'; end $$;
create trigger refuse_delete before delete on auth.users
  for each row when (old.id = 'bbbbbbbb-0000-4000-8000-00000000000b') execute function pg_temp.refuse();
select throws_ok($$ select public.delete_identity('bbbbbbbb-0000-4000-8000-00000000000b', 'app') $$,
  'P0001', 'simulated failure', 'a deletion that fails part-way raises');
select is(pg_temp.rows_of('bbbbbbbb-0000-4000-8000-00000000000b'), 7,
  'and nothing of B was deleted (FR-049)');
select is((select count(*)::int from public.deletion_requests), 0,
  'and no deletion was recorded');
drop trigger refuse_delete on auth.users;

select isnt(public.delete_identity('aaaaaaaa-0000-4000-8000-00000000000a', 'app'), null,
  'delete_identity returns the deletion request ID');
select is(pg_temp.rows_of('aaaaaaaa-0000-4000-8000-00000000000a'), 0,
  'every row of A is gone, including the auth user (FR-048)');
select is(pg_temp.rows_of('bbbbbbbb-0000-4000-8000-00000000000b'), 7, 'B is untouched');
select is((select source || ' ' || (completed_at is not null)::text || ' '
  || coalesce(identity_id::text, 'anonymised') from public.deletion_requests),
  'app true anonymised', 'the deletion is recorded as completed, with the identity anonymised');
select throws_ok($$ select public.delete_identity('aaaaaaaa-0000-4000-8000-00000000000a', 'app') $$,
  'P0001', 'NOT_FOUND', 'deleting an identity that does not exist is NOT_FOUND');
select lives_ok($$ select public.delete_identity('bbbbbbbb-0000-4000-8000-00000000000b', 'web') $$,
  'a web deletion runs the same path');
select is((select count(*)::int from public.deletion_requests where source = 'web'), 1,
  'and is recorded with source web');
select throws_ok($$ select public.delete_identity('cccccccc-0000-4000-8000-00000000000c', 'email') $$,
  'P0001', 'VALIDATION', 'the source must be app or web');
select throws_ok($$ insert into public.deletion_requests (source) values ('email') $$, '23514',
  null, 'deletion_requests.source is limited to app or web');

-- Support recovery -------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('cccccccc-0000-4000-8000-00000000000c');
select throws_ok($$ select public.support_recovery_open('lost@example.com', null) $$,
  'P0001', 'FORBIDDEN', 'a learner cannot open a recovery request');
select is((select count(*)::int from public.support_recovery_requests), 0,
  'a learner cannot read recovery requests');
select pg_temp.as_user('cccccccc-0000-4000-8000-00000000000c', 'admin');
select isnt(public.support_recovery_open('lost@example.com', 'ticket 12'), null,
  'an admin opens a recovery request');
select is((select status from public.support_recovery_requests), 'open', 'and can read it');

-- Email-code counters, keyed by an email hash (T089) ---------------------------------------
reset role;
select is((select array_agg(public.email_code_take_request(repeat('a', 64))) from generate_series(1, 5)),
  array[null, null, null, null, null]::integer[], 'five code requests in an hour are allowed');
select cmp_ok(public.email_code_take_request(repeat('a', 64)), '>', 0,
  'the sixth returns a retry time');
select public.email_code_release_request(repeat('a', 64));
select is(public.email_code_take_request(repeat('a', 64)), null,
  'a request Supabase refused is released, so it does not count');
select is(public.email_code_take_request(repeat('b', 64)), null, 'another email is unaffected');
select is(public.email_code_locked(repeat('b', 64)), null, 'no wrong attempts: not locked');
select public.email_code_record_wrong(repeat('b', 64)) from generate_series(1, 5);
select isnt(public.email_code_locked(repeat('b', 64)), null,
  'five wrong attempts lock the code');
select throws_ok($$ select public.email_code_take_request('someone@example.com') $$,
  'P0001', 'VALIDATION', 'counters accept only a hash, never an address');
update public.email_code_events set at = now() - interval '25 hours';
select public.email_code_prune();
select is((select count(*)::int from public.email_code_events), 0,
  'counter rows are deleted after 24 hours');
select is((select count(*)::int from cron.job where jobname = 'email-code-events-prune'), 1,
  'the prune job is scheduled');

select * from finish();
rollback;
