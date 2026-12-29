-- 0015_media_records.sql (2026-12-29): a media item's fingerprint and size are kept with it, can be
-- filled in once for media submitted before, and an item not decided yet can be checked again.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated');
create function pg_temp.as_user(uid text, role text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated',
      'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.clip(item text, media jsonb) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'version', 1, 'languageCode', 'xx',
    'kind', 'audio', 'contentType', 'audio', 'text', 'w', 'mediaPath', 'media/a.wav',
    'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiSynthesized', 'provider', 'fixture',
      'model', 'tts-1', 'voiceId', 'voice-1', 'sourceItemId', 'xx.w1',
      'createdAt', '2026-12-29T12:00:00Z')) || media;
$$;
create function pg_temp.validation(item text, verdict text) returns jsonb language sql as $$
  select jsonb_build_object('runId', 'run-' || verdict, 'itemId', item, 'itemVersion', 1,
    'at', '2026-12-29T12:00:00Z', 'score', 1, 'verdict', verdict,
    'checks', jsonb_build_array(jsonb_build_object('checkId', 'schema', 'adapter', 'core',
      'adapterVersion', '1', 'verdict', 'pass', 'score', 1)));
$$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('b0000000-0000-4000-8000-00000000000b', 'rev-xx-01', array['xx']);
insert into public.approval_policy_state (language_code, content_type, policy_id, declared_version,
  declared_mode, effective_mode, threshold, bar) values
  ('xx', 'audio', 'xx.approval', 3, 'shadow', 'shadow', 0.9, '{}');

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin');

select throws_ok(format('select public.content_submit_drafts(jsonb_build_array(pg_temp.clip(''xx.bad'', %L)))', m),
  'VALIDATION', 'media is refused with ' || m)
  from unnest(array['{}', '{"bytes":12}', '{"sha256":"abc","bytes":12}',
    format('{"sha256":"%s","bytes":0}', repeat('a', 64))]) m;
select is(public.content_submit_drafts(jsonb_build_array(pg_temp.clip('xx.a1',
  jsonb_build_object('sha256', repeat('a', 64), 'bytes', 36044)))), 1, 'a whole record is accepted');
select results_eq($$ select sha256, bytes from public.content_items where item_id = 'xx.a1' $$,
  $$ values (repeat('a', 64), 36044::bigint) $$, 'its fingerprint and size are kept');

-- Media submitted before the migration has neither.
reset role;
update public.content_items set sha256 = null, bytes = null where item_id = 'xx.a1';
set local role authenticated;
select throws_ok($$ select public.content_record_media('xx.a1', 1, 'abc', 12) $$,
  'VALIDATION', 'only a real fingerprint is filled in');
select is(public.content_record_media('xx.a1', 1, repeat('c', 64), 99), true, 'filled in once');
select is(public.content_record_media('xx.a1', 1, repeat('c', 64), 99), false, 'the same again does nothing');
select throws_ok($$ select public.content_record_media('xx.a1', 1, repeat('d', 64), 99) $$,
  'CONFLICT', 'a recorded fingerprint is never replaced');
select throws_ok($$ select public.content_record_media('xx.none', 1, repeat('d', 64), 99) $$,
  'NOT_FOUND', 'an unknown item is refused');

select throws_ok($$ select public.content_record_recheck('xx.a1', 1, pg_temp.validation('xx.a1', 'review')) $$,
  'CONFLICT', 'a drafted item is checked, not checked again');
select public.content_record_checks('xx.a1', 1, pg_temp.validation('xx.a1', 'review'));
select public.content_assign_review(array['xx.a1'], 'rev-xx-01');
select lives_ok($$ select public.content_record_recheck('xx.a1', 1, pg_temp.validation('xx.a1', 'approve')) $$,
  'an item in review is checked again');
select results_eq($$ select approval_status, approval ->> 'status', approval -> 'validation' ->> 'verdict'
  from public.content_items where item_id = 'xx.a1' $$,
  $$ values ('in_review', 'in_review', 'approve') $$, 'the result changes, the status does not');
select is((select array_agg(automated_verdict order by id) from public.content_review_events
  where item_id = 'xx.a1' and event_kind = 'validation'), array['review', 'approve'],
  'both results are in the history');

select pg_temp.as_user('b0000000-0000-4000-8000-00000000000b', 'reviewer');
select throws_ok($$ select public.content_record_media('xx.a1', 1, repeat('c', 64), 99) $$,
  'FORBIDDEN', 'a reviewer cannot fill in a record');
select throws_ok($$ select public.content_record_recheck('xx.a1', 1, pg_temp.validation('xx.a1', 'approve')) $$,
  'FORBIDDEN', 'a reviewer cannot record a check');
select lives_ok($$ select public.content_review_decision('xx.a1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":3,"mode":"shadow"}') $$, 'the reviewer approves it');
select is((select approval #>> '{agreement,agreed}' from public.content_items where item_id = 'xx.a1'),
  'true', 'the agreement is with the new result');

select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin');
select throws_ok($$ select public.content_record_recheck('xx.a1', 1, pg_temp.validation('xx.a1', 'review')) $$,
  'CONFLICT', 'a decided item is not checked again');
select public.content_correct('xx.a1', 'w2', 'typo', pg_temp.clip('xx.a1', '{}') -> 'provenance');
select is((select sha256 from public.content_items where item_id = 'xx.a1' and version = 2),
  repeat('c', 64), 'a correction keeps the file’s fingerprint with the file');

select * from finish();
rollback;
