-- Spec 002 T048 (research O1; FR-022, FR-023): the reviewer picks one of several takes of a clip.
-- Takes are versions of one audio item, each with `provenance.take`. Every take waiting for review
-- is assigned together (0013_assign_takes.sql), so `content_review_decision` can approve version 1
-- while versions 2 and 3 are in review, then request changes on the others ("another take
-- chosen"). An item without takes keeps the rule of 0007: only its latest version is assigned.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated');

create function pg_temp.as_user(uid text, role text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated',
      'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.admin() returns void language sql as $$
  select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin');
$$;
create function pg_temp.rev_xx() returns void language sql as $$
  select pg_temp.as_user('b0000000-0000-4000-8000-00000000000b', 'reviewer');
$$;
create function pg_temp.take(item text, version int, n int) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'version', version, 'languageCode', 'xx',
    'kind', 'audio', 'contentType', 'audio', 'text', 'w', 'mediaPath', 'media/' || item || '.v' || version || '.wav',
    'sha256', repeat('b', 64), 'bytes', 1200,
    'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiSynthesized', 'provider', 'fixture',
      'model', 'tts-1', 'voiceId', 'voice-1', 'sourceItemId', 'xx.w1',
      'take', jsonb_build_object('index', n, 'of', 3),
      'fingerprint', repeat('a', 63) || n::text, 'createdAt', '2026-12-27T12:00:00Z'));
$$;
create function pg_temp.text_draft(item text, version int) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'version', version, 'languageCode', 'xx',
    'kind', 'text', 'text', 'v' || version, 'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiDrafted', 'provider', 'fixture',
      'model', 'm-1', 'promptId', 'draft.sentence', 'promptVersion', '1',
      'createdAt', '2026-12-27T12:00:00Z'));
$$;
create function pg_temp.validation(item text, version int) returns jsonb language sql as $$
  select jsonb_build_object('runId', 'run-' || version, 'itemId', item, 'itemVersion', version,
    'at', '2026-12-27T12:00:00Z', 'score', 0.9, 'verdict', 'review',
    'checks', jsonb_build_array(jsonb_build_object('checkId', 'core.nfc', 'adapter', 'core',
      'adapterVersion', '1', 'verdict', 'pass', 'score', 1)));
$$;
create function pg_temp.policy() returns jsonb language sql as $$
  select jsonb_build_object('policyId', 'xx.approval', 'policyVersion', 3, 'mode', 'shadow');
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('b0000000-0000-4000-8000-00000000000b', 'rev-xx-01', array['xx']);
insert into public.approval_policy_state (language_code, content_type, policy_id, declared_version,
  declared_mode, effective_mode, threshold, bar) values
  ('xx', 'audio', 'xx.approval', 3, 'shadow', 'shadow', 0.9, '{}'),
  ('xx', 'text', 'xx.approval', 3, 'shadow', 'shadow', 0.9, '{}');

set local role authenticated;
select pg_temp.admin();
select is(public.content_submit_drafts(jsonb_build_array(
    pg_temp.take('xx.a1', 1, 1), pg_temp.take('xx.a1', 2, 2), pg_temp.take('xx.a1', 3, 3))),
  3, 'three takes are three versions of one audio item');
select lives_ok($$ select public.content_record_checks('xx.a1', v, pg_temp.validation('xx.a1', v))
  from generate_series(1, 3) v $$, 'each take is checked');

select is(public.content_assign_review(array['xx.a1'], 'rev-xx-01'), 3,
  'assigning the clip assigns every take waiting for review');
select is((select array_agg(approval_status order by version) from public.content_items
  where item_id = 'xx.a1'), array['in_review', 'in_review', 'in_review'],
  'all three takes are in review');

select pg_temp.rev_xx();
select lives_ok($$ select public.content_review_decision('xx.a1', 1, 'approve', null, pg_temp.policy()) $$,
  'the reviewer approves version 1 while versions 2 and 3 are in review (O1)');
select is((select approval_status from public.content_items where item_id = 'xx.a1' and version = 1),
  'approved', 'take 1 is approved');
select is((select array_agg(approval_status order by version) from public.content_items
  where item_id = 'xx.a1' and version > 1), array['in_review', 'in_review'],
  'takes 2 and 3 are still in review');
select lives_ok($$ select public.content_review_decision('xx.a1', v, 'requestChanges',
  'another take chosen', pg_temp.policy()) from generate_series(2, 3) v $$,
  'the other takes get changes requested');
select is((select array_agg(approval_status order by version) from public.content_items
  where item_id = 'xx.a1'), array['approved', 'changes_requested', 'changes_requested'],
  'one take approved, the others changes requested');
select is((select count(*) from public.content_review_events where item_id = 'xx.a1'
  and human_decision = 'requestChanges' and note = 'another take chosen')::int, 2,
  'each with the note');
select throws_ok($$ select public.content_review_decision('xx.a1', 2, 'approve', null, pg_temp.policy()) $$,
  'CONFLICT', 'a decided take cannot be decided again');

-- An item without takes: only the latest version is assigned, as before.
select pg_temp.admin();
select is(public.content_submit_drafts(jsonb_build_array(pg_temp.text_draft('xx.t1', 1),
  pg_temp.text_draft('xx.t1', 2))), 2, 'two versions of a text item');
select lives_ok($$ select public.content_record_checks('xx.t1', v, pg_temp.validation('xx.t1', v))
  from generate_series(1, 2) v $$, 'both checked');
select is(public.content_assign_review(array['xx.t1'], 'rev-xx-01'), 1,
  'without takes, only the latest version is assigned');

select * from finish();
rollback;
