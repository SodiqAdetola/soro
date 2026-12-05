-- T133: registering published packs and outlines (0007_review.sql `content_publish_pack`,
-- `content_publish_outline`; contracts/tools-cli.md `soro pack publish`).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated');
create function pg_temp.as_user(uid text, role text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated',
    'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.pack(sha text) returns jsonb language sql as $$
  select jsonb_build_object('packId', 'c1.u1.l1', 'packVersion', 3, 'courseId', 'c1',
    'lessonId', 'l1', 'storagePath', 'c1.u1.l1@3', 'bytes', 1234, 'manifestSha256', sha);
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

select pg_temp.as_user('d0000000-0000-4000-8000-00000000000d', 'learner');
select throws_ok($$ select public.content_publish_pack(pg_temp.pack(repeat('a', 64))) $$,
  'FORBIDDEN', 'a learner cannot publish packs');
select throws_ok($$ select public.content_publish_outline('c1', '1.0.0') $$,
  'FORBIDDEN', 'or outlines');

select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin');
select is(public.content_publish_pack(pg_temp.pack(repeat('a', 64))), true, 'an admin publishes a pack');
select is((select row(course_id, lesson_id, storage_path, bytes)::text from public.packs
  where pack_id = 'c1.u1.l1' and pack_version = 3), '(c1,l1,c1.u1.l1@3,1234)', 'the row is recorded');
select is(public.content_publish_pack(pg_temp.pack(repeat('a', 64))), false,
  'publishing the same version again is a no-op');
select throws_ok($$ select public.content_publish_pack(pg_temp.pack(repeat('b', 64))) $$,
  'CONFLICT', 'a released version never changes');
select throws_ok($$ select public.content_publish_pack(pg_temp.pack(repeat('a', 64)) || '{"storagePath":"elsewhere"}') $$,
  'VALIDATION', 'the storage path is <packId>@<packVersion>');
select throws_ok($$ select public.content_publish_pack(pg_temp.pack('nothex')) $$,
  'VALIDATION', 'the manifest hash is checked');
select is(public.content_publish_outline('c1', '1.2.0'), true, 'an admin publishes an outline');
select is(public.latest_outline('c1'), '{"courseId":"c1","courseVersion":"1.2.0"}'::jsonb,
  'it is the latest outline');
select throws_ok($$ select public.content_publish_outline('c1', 'v1') $$, 'VALIDATION',
  'the course version is semver');

select * from finish();
rollback;
