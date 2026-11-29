-- T071: content delivery tables and RPCs (0005_content.sql; data-model.md `packs`,
-- `content_revisions`, `course_outlines`; contracts/backend-api.md "Content delivery").
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, aud, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated', 'authenticated');

select has_table('public', t, t) from unnest(array['packs', 'content_revisions', 'course_outlines']) t;
select ok(bool_and(relrowsecurity), 'RLS is on for every content delivery table')
  from pg_class where relnamespace = 'public'::regnamespace
  and relname in ('packs', 'content_revisions', 'course_outlines');

-- Released content (inserted by the release job, never by learners).
insert into public.packs (pack_id, pack_version, course_id, lesson_id, storage_path, bytes, manifest_sha256)
values
  ('c1.u1.l1', 1, 'c1', 'l1', 'c1.u1.l1@1', 1000, repeat('a', 64)),
  ('c1.u1.l1', 2, 'c1', 'l1', 'c1.u1.l1@2', 1200, repeat('b', 64)),
  ('c1.u1.l2', 1, 'c1', 'l2', 'c1.u1.l2@1', 900, repeat('c', 64)),
  ('c2.u1.l1', 1, 'c2', 'l1', 'c2.u1.l1@1', 500, repeat('d', 64));
insert into public.content_revisions (item_id, action, new_version, affected_packs) values
  ('it.1', 'withdrawn', null, array['c1.u1.l1']),
  ('it.2', 'corrected', 2, array['c1.u1.l2']),
  ('it.3', 'withdrawn', null, array['c2.u1.l1']);
insert into public.course_outlines (course_id, course_version, storage_path) values
  ('c1', '1.0.0', 'outlines/c1@1.0.0'), ('c1', '1.2.0', 'outlines/c1@1.2.0'), ('c1', '1.10.0', 'outlines/c1@1.10.0');

select throws_ok($$ insert into public.content_revisions (item_id, action) values ('it.9', 'deleted') $$,
  '23514', null, 'a revision is only corrected or withdrawn');
select throws_ok($$ insert into public.content_revisions (item_id, action) values ('it.9', 'corrected') $$,
  '23514', null, 'a correction names its new version');

-- No signed-in user: nothing.
set local role anon;
select ok(not has_function_privilege('anon', 'public.content_updates(bigint)', 'execute'),
  'anon cannot call content_updates');
select ok(not has_function_privilege('anon', 'public.list_packs(text)', 'execute'),
  'anon cannot call list_packs');

-- A signed-in learner (anonymous identities included).
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-00000000000a","role":"authenticated","is_anonymous":true}', true);

select is(jsonb_array_length(public.list_packs('c1')), 2, 'list_packs lists each pack of the course once');
select is(public.list_packs('c1') -> 0,
  '{"packId":"c1.u1.l1","packVersion":2,"lessonId":"l1","totalBytes":1200}'::jsonb,
  'list_packs gives the latest version and its size (FR-059)');
select is(jsonb_array_length(public.list_packs('nope')), 0, 'an unknown course lists nothing');

select is(jsonb_array_length(public.content_updates(0)), 3, 'content_updates(0) returns the whole feed');
select is((public.content_updates(0) -> 0 ->> 'revision')::bigint
  < (public.content_updates(0) -> 1 ->> 'revision')::bigint, true, 'in revision order');
select is((public.content_updates(0) -> 1) - 'revision',
  '{"itemId":"it.2","action":"corrected","newVersion":2,"affectedPacks":["c1.u1.l2"]}'::jsonb,
  'each entry carries the contract fields');
select is(jsonb_array_length(public.content_updates(
  (public.content_updates(0) -> 1 ->> 'revision')::bigint)), 1,
  'content_updates returns only revisions after the cursor');
select is(jsonb_array_length(public.content_updates(
  (public.content_updates(0) -> 2 ->> 'revision')::bigint)), 0, 'nothing after the latest');

select is(public.latest_outline('c1'), '{"courseId":"c1","courseVersion":"1.10.0"}'::jsonb,
  'latest_outline compares versions numerically (1.10.0 > 1.2.0)');
select is(public.latest_outline('nope'), null, 'no outline for an unknown course');

select throws_ok($$ insert into public.content_revisions (item_id, action) values ('it.9', 'withdrawn') $$,
  '42501', null, 'a learner cannot write the revision feed');
select throws_ok($$ insert into public.packs (pack_id, pack_version, course_id, lesson_id, storage_path, bytes, manifest_sha256)
  values ('x', 1, 'c', 'l', 'p', 1, repeat('e', 64)) $$, '42501', null, 'a learner cannot add packs');

select * from finish();
rollback;
