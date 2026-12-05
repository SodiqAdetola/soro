-- T279 (TDD): problem reports (0012_problem_reports.sql; contracts/backend-api.md "Problem reports
-- and error rates"; data-model.md `content_problem_reports`; FR-098, SC-035). Exact fields only; a
-- UUIDv4 report ID; a typed answer of at most 200 code points after NFC; idempotent; only the date
-- kept; nothing links a report to its sender; caps keyed to no one; reviewers see their own
-- languages; learners read nothing; a retention job.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated');
create function pg_temp.as_user(uid text, role text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated',
      'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.admin() returns void language sql as $$
  select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin'); $$;
create function pg_temp.rev_yo() returns void language sql as $$
  select pg_temp.as_user('b0000000-0000-4000-8000-00000000000b', 'reviewer'); $$;
create function pg_temp.rev_qq() returns void language sql as $$
  select pg_temp.as_user('c0000000-0000-4000-8000-00000000000c', 'reviewer'); $$;
create function pg_temp.learner() returns void language sql as $$
  select pg_temp.as_user('d0000000-0000-4000-8000-00000000000d', 'learner'); $$;
-- A valid report; `over` replaces fields.
create function pg_temp.report(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('reportId', gen_random_uuid()::text, 'languageCode', 'yo',
    'courseId', 'yo-from-en', 'lessonId', 'l1', 'packVersion', 3, 'exerciseId', 'l1.e01',
    'itemIds', jsonb_build_array('yo.w1', 'en.w1'), 'reason', 'correctRejected',
    'typedAnswer', 'test answer') || over;
$$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('b0000000-0000-4000-8000-00000000000b', 'rev-yo-01', array['yo']),
  ('c0000000-0000-4000-8000-00000000000c', 'rev-qq-01', array['qq']);

-- Shape: nothing links a report to a sender.
select columns_are('public', 'content_problem_reports', array['report_id', 'language_code',
  'course_id', 'lesson_id', 'pack_version', 'exercise_id', 'item_ids', 'reason', 'typed_answer',
  'status', 'resolved_by', 'resolution', 'resolution_note', 'at'],
  'exactly these columns: no identity, device or HLC');
select col_type_is('public', 'content_problem_reports', 'at', 'date', 'only the date is kept');
select hasnt_table('public', 'problem_report_quotas', 'no per-identity quota table');

set local role authenticated;
select pg_temp.learner();
select is(public.report_problem(pg_temp.report('{"reportId": "4b0c2f3e-8d1a-4c5b-9e7f-0a1b2c3d4e5f"}')),
  '{"accepted": true}'::jsonb, 'a learner sends a report');
select is(public.report_problem(pg_temp.report('{"reportId": "4b0c2f3e-8d1a-4c5b-9e7f-0a1b2c3d4e5f"}')),
  '{"accepted": true}'::jsonb, 'sending it again is accepted');
select is((select count(*) from public.content_problem_reports)::int, 0, 'a learner reads no reports');

-- Fields.
select throws_ok($$ select public.report_problem(pg_temp.report('{"identityId": "x"}')) $$,
  'VALIDATION', 'an extra field is refused');
select throws_ok($$ select public.report_problem(pg_temp.report() - 'reason') $$,
  'VALIDATION', 'a missing field is refused');
select throws_ok($$ select public.report_problem(pg_temp.report('{"reportId": "01938a2b-7c4d-7e5f-8a9b-0c1d2e3f4a5b"}')) $$,
  'VALIDATION', 'a UUIDv7 report ID is refused');
select throws_ok($$ select public.report_problem(pg_temp.report('{"reportId": "not-a-uuid"}')) $$,
  'VALIDATION', 'a report ID that is not a UUID is refused');
select throws_ok($$ select public.report_problem(pg_temp.report('{"reason": "spam"}')) $$,
  'VALIDATION', 'an unknown reason is refused');
select lives_ok($$ select public.report_problem(pg_temp.report('{"typedAnswer": null}')) $$,
  'no typed answer (tiles, choices, speech)');
select throws_ok($$ select public.report_problem(pg_temp.report(jsonb_build_object('typedAnswer', U&'e\0301'))) $$,
  'VALIDATION', 'a typed answer that is not NFC is refused');

-- 200 code points after NFC, counted as char_length counts them.
select lives_ok($$ select public.report_problem(pg_temp.report(jsonb_build_object('typedAnswer', repeat('a', 200)))) $$,
  '200 code points are accepted');
select throws_ok($$ select public.report_problem(pg_temp.report(jsonb_build_object('typedAnswer', repeat('a', 201)))) $$,
  'VALIDATION', '201 are refused');
select is(char_length(normalize(U&'\1EB9\0301', NFC)), 2, 'ẹ́ is two code points after NFC');
select lives_ok($$ select public.report_problem(pg_temp.report(jsonb_build_object('typedAnswer', repeat('a', 198) || U&'\1EB9\0301'))) $$,
  '200 code points ending in a stacked-mark letter are accepted');
select throws_ok($$ select public.report_problem(pg_temp.report(jsonb_build_object('typedAnswer', repeat('a', 198) || U&'\1EB9\0301\1EB9\0301'))) $$,
  'VALIDATION', 'one more such letter is refused');

-- Reviewers see their own languages, with typed answers; others are refused.
reset role;
select is((select at from public.content_problem_reports limit 1), current_date, 'the date of receipt');
select is((select status from public.content_problem_reports limit 1), 'open', 'a report starts open');
set local role authenticated;
select pg_temp.rev_yo();
select is((select count(*) from public.content_problem_reports)::int, 4, 'rev-yo-01 reads the yo reports');
select is(jsonb_array_length(public.problem_reports_list('{"status": "open"}')), 1,
  'grouped by exercise');
select is(public.problem_reports_list('{"status": "open"}') -> 0 -> 'reasons' ->> 'correctRejected', '4',
  'with reason counts');
select ok(public.problem_reports_list('{"status": "open"}') -> 0 -> 'answers' @> '[{"typedAnswer": "test answer"}]',
  'and the typed answers');
-- The yo report IDs, kept for rev-qq-01's attempt to resolve them (it cannot read them).
create temp table yo_ids as select jsonb_agg(report_id) as ids from public.content_problem_reports;
select pg_temp.rev_qq();
select is((select count(*) from public.content_problem_reports)::int, 0, 'rev-qq-01 reads no yo reports');
select is(jsonb_array_length(public.problem_reports_list('{"languageCode": "yo", "status": "open"}')), 0,
  'and lists none');
select throws_ok($$ select public.problem_reports_resolve(jsonb_build_object('exerciseId', 'l1.e01',
  'reportIds', (select ids from yo_ids), 'resolution', 'noAction', 'note', 'x')) $$,
  'FORBIDDEN', 'nor resolves them');
select pg_temp.learner();
select throws_ok($$ select public.problem_reports_list('{"status": "open"}') $$, 'FORBIDDEN',
  'a learner cannot list reports');

-- Resolving.
select pg_temp.rev_yo();
select is(public.problem_reports_resolve(jsonb_build_object('exerciseId', 'l1.e01',
  'reportIds', (select jsonb_agg(report_id) from public.content_problem_reports),
  'resolution', 'corrected', 'note', 'fixed the accepted answers')) ->> 'resolved', '4',
  'rev-yo-01 resolves them');
select is(jsonb_array_length(public.problem_reports_list('{"status": "open"}')), 0, 'none left open');
select throws_ok($$ select public.problem_reports_resolve('{"exerciseId": "l1.e01", "reportIds": [], "resolution": "maybe", "note": ""}') $$,
  'VALIDATION', 'an unknown resolution is refused');
reset role;
select throws_ok($$ update public.content_problem_reports set status = 'pending' $$, '23514',
  null, 'an unknown status is refused');

-- Caps, keyed to no one: 100 open reports for one exercise, 2,000 a day in all.
insert into public.content_problem_reports (report_id, language_code, course_id, lesson_id,
  pack_version, exercise_id, item_ids, reason)
select gen_random_uuid(), 'yo', 'yo-from-en', 'l2', 1, 'l2.e01', '{}', 'other'
from generate_series(1, 100);
set local role authenticated;
select pg_temp.learner();
select throws_ok($$ select public.report_problem(pg_temp.report('{"exerciseId": "l2.e01"}')) $$,
  'RATE_LIMITED', '100 open reports for one exercise');
select lives_ok($$ select public.report_problem(pg_temp.report('{"exerciseId": "l2.e02"}')) $$,
  'another exercise is still accepted');
reset role;
insert into public.content_problem_reports (report_id, language_code, course_id, lesson_id,
  pack_version, exercise_id, item_ids, reason)
select gen_random_uuid(), 'yo', 'yo-from-en', 'l3', 1, 'l3.e' || g, '{}', 'other'
from generate_series(1, 1900) g;
set local role authenticated;
select pg_temp.learner();
select throws_ok($$ select public.report_problem(pg_temp.report('{"exerciseId": "l4.e01"}')) $$,
  'RATE_LIMITED', '2,000 reports in a day');

-- Retention: deleted 13 months after receipt.
reset role;
update public.content_problem_reports set at = current_date - interval '13 months' - interval '1 day'
  where exercise_id = 'l1.e01';
select public.problem_reports_prune();
select is((select count(*) from public.content_problem_reports where exercise_id = 'l1.e01')::int, 0,
  'reports older than 13 months are deleted');
select isnt((select count(*) from public.content_problem_reports)::int, 0, 'newer ones are kept');
select ok(exists (select 1 from cron.job where jobname = 'problem-reports-prune'), 'the retention job is scheduled');

select * from finish();
rollback;
