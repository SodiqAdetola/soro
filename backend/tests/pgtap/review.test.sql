-- T127: the approval state machine (0007_review.sql; data-model.md "Approval state machine",
-- `content_items`, `content_review_events`; contracts/backend-api.md "Content review and
-- administration"; constitution Principle IV v2.0.0; FR-062, FR-064).
--
-- Automatic approval, audit and reversion are covered by T181 (approval-policy.test.sql).
begin;
create extension if not exists pgtap with schema extensions;
select plan(84);

-- Users: an admin (the maintainer), two reviewers for different languages, a learner.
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
  select pg_temp.as_user('a0000000-0000-4000-8000-00000000000a', 'admin');
$$;
create function pg_temp.rev_xx() returns void language sql as $$
  select pg_temp.as_user('b0000000-0000-4000-8000-00000000000b', 'reviewer');
$$;
create function pg_temp.rev_qq() returns void language sql as $$
  select pg_temp.as_user('c0000000-0000-4000-8000-00000000000c', 'reviewer');
$$;
create function pg_temp.learner() returns void language sql as $$
  select pg_temp.as_user('d0000000-0000-4000-8000-00000000000d', 'learner');
$$;
create function pg_temp.draft(item text, lang text, body text, ctype text default null)
returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('itemId', item, 'version', 1, 'languageCode', lang,
    'kind', 'text', 'contentType', ctype, 'text', body, 'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiDrafted', 'provider', 'fixture',
      'model', 'm-1', 'promptId', 'draft.sentence', 'promptVersion', '1',
      'createdAt', '2026-11-30T12:00:00Z')));
$$;
create function pg_temp.validation(item text, version int, verdict text) returns jsonb
language sql as $$
  select jsonb_build_object('runId', 'run-1', 'itemId', item, 'itemVersion', version,
    'at', '2026-11-30T12:00:00Z', 'score', 0.9, 'verdict', verdict,
    'checks', jsonb_build_array(jsonb_build_object('checkId', 'core.nfc', 'adapter', 'core',
      'adapterVersion', '1', 'verdict', 'pass', 'score', 1)));
$$;
create function pg_temp.policy(mode text) returns jsonb language sql as $$
  select jsonb_build_object('policyId', 'xx.approval', 'policyVersion', 3, 'mode', mode);
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Reviewers: rev-xx-01 reviews xx; rev-qq-01 reviews qq (written by the maintainer, set up here).
insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('b0000000-0000-4000-8000-00000000000b', 'rev-xx-01', array['xx']),
  ('c0000000-0000-4000-8000-00000000000c', 'rev-qq-01', array['qq']);
-- The effective policy the decisions below must match (0009, T182: content_policy_check compares
-- the policy sent with approval_policy_state).
insert into public.approval_policy_state (language_code, content_type, policy_id, declared_version,
  declared_mode, effective_mode, threshold, bar) values
  ('xx', 'text', 'xx.approval', 3, 'shadow', 'shadow', 0.9, '{}'),
  ('qq', 'text.word', 'qq.approval', 3, 'shadow', 'shadow', 0.9, '{}');

-- Schema -----------------------------------------------------------------------------------
select has_table('public', t, t)
  from unnest(array['content_items', 'content_review_events', 'content_reviewers']) t;
select ok(bool_and(relrowsecurity), 'RLS is on for every review table')
  from pg_class where relnamespace = 'public'::regnamespace
  and relname in ('content_items', 'content_review_events', 'content_reviewers');
select col_type_is('public', 'content_items', 'content_type', 'text',
  'content_type is text, not an enum (new types need no migration)');
select has_column('public', 'content_review_events', c, c)
  from unnest(array['actor_kind', 'actor_id', 'actor_role', 'policy_id', 'policy_version',
    'policy_mode', 'validation', 'automated_verdict', 'human_decision', 'agreed', 'content_type',
    'event_kind', 'note', 'at']) c;

-- Learners and anon cannot reach any of it ----------------------------------------------------
set local role authenticated;
select pg_temp.learner();
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(pg_temp.draft('i.0', 'xx', 'a'))) $$,
  'FORBIDDEN', 'a learner cannot submit drafts');
select is((select count(*) from public.content_items)::int, 0, 'a learner reads no items');
reset role;
select ok(not has_function_privilege('anon', 'public.content_submit_drafts(jsonb)', 'execute'),
  'anon cannot call the review functions');

-- Submit: drafted, with provenance and an event -------------------------------------------
set local role authenticated;
select pg_temp.admin();
select is(public.content_submit_drafts(jsonb_build_array(
    pg_temp.draft('i.1', 'xx', 'one'), pg_temp.draft('i.2', 'xx', 'two'),
    pg_temp.draft('i.3', 'xx', 'three'), pg_temp.draft('i.4', 'qq', 'four', 'text.word'))),
  4, 'content_submit_drafts inserts every draft');
select is((select approval_status from public.content_items where item_id = 'i.1'), 'drafted',
  'a submitted item is drafted');
select is((select approval from public.content_items where item_id = 'i.1'),
  '{"status":"drafted","baseline":"standard"}'::jsonb, 'its approval record starts drafted');
select is((select content_type from public.content_items where item_id = 'i.4'), 'text.word',
  'a finer content type is kept as data');
select is((select content_type from public.content_items where item_id = 'i.1'), 'text',
  'the content type defaults to the kind');
select is((select count(*) from public.content_review_events where item_id = 'i.1'
  and from_status is null and to_status = 'drafted' and actor_kind = 'human')::int, 1,
  'submitting writes a transition event');
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(pg_temp.draft('i.1', 'xx', 'dup'))) $$,
  'CONFLICT', 'an existing item version cannot be submitted again');
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(pg_temp.draft('i.9', 'xx', E'é'))) $$,
  'VALIDATION', 'text must be NFC');
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(
    pg_temp.draft('i.9', 'xx', 'x') || '{"provenance":{"origin":"humanAuthored","createdAt":"2026-11-30T12:00:00Z"}}')) $$,
  'VALIDATION', 'provenance must be complete (humanAuthored needs an author)');
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(
    pg_temp.draft('i.9', 'xx', 'x', 'audio.word'))) $$,
  'VALIDATION', 'the content type must start with the kind');
select throws_ok($$ select public.content_submit_drafts(jsonb_build_array(
    pg_temp.draft('i.9', 'xx', 'x') || '{"kind":"audio","mediaPath":"a.m4a","provenance":{"origin":"humanAuthored","author":"me","createdAt":"2026-11-30T12:00:00Z"}}')) $$,
  'VALIDATION', 'audio is never humanAuthored (no recordings; aiSynthesized only)');

-- Record checks: drafted → auto_checked, never approved ------------------------------------
select lives_ok($$ select public.content_record_checks('i.1', 1, pg_temp.validation('i.1', 1, 'approve')) $$,
  'content_record_checks records a validation result');
select lives_ok($$ select public.content_record_checks('i.2', 1, pg_temp.validation('i.2', 1, 'review')) $$,
  'and another');
select lives_ok($$ select public.content_record_checks('i.3', 1, pg_temp.validation('i.3', 1, 'approve')) $$,
  'and another');
select lives_ok($$ select public.content_record_checks('i.4', 1, pg_temp.validation('i.4', 1, 'approve')) $$,
  'and another');
select is((select approval_status from public.content_items where item_id = 'i.1'), 'auto_checked',
  'an approve verdict leaves the item auto_checked: checks never approve');
select is((select approval -> 'validation' from public.content_items where item_id = 'i.1'),
  pg_temp.validation('i.1', 1, 'approve'), 'the validation result is stored in the approval record');
select is((select count(*) from public.content_review_events where item_id = 'i.1'
  and event_kind = 'validation' and actor_kind = 'automated' and to_status = 'auto_checked'
  and validation = pg_temp.validation('i.1', 1, 'approve') and automated_verdict = 'approve')::int, 1,
  'and in a validation event');
select throws_ok($$ select public.content_record_checks('i.1', 1, pg_temp.validation('i.1', 1, 'approve')) $$,
  'CONFLICT', 'only a drafted item is checked');
select throws_ok($$ select public.content_record_checks('i.9', 1, pg_temp.validation('i.9', 1, 'approve')) $$,
  'NOT_FOUND', 'an unknown item is not found');
select throws_ok($$ select public.content_record_checks('i.1', 1, pg_temp.validation('i.2', 1, 'approve')) $$,
  'VALIDATION', 'the validation result must be for this item and version');
select throws_ok($$ select public.content_record_checks('i.1', 1, '{"verdict":"approve"}') $$,
  'VALIDATION', 'a validation result needs a run ID, score, verdict and checks');
select ok(not exists (select 1 from public.content_items where approval_status = 'approved'),
  'nothing is approved by checks');

-- Assign: auto_checked → in_review, to a reviewer for the item's language -------------------
select throws_ok($$ select public.content_assign_review(array['i.1'], 'rev-qq-01') $$,
  'FORBIDDEN', 'an item is assigned only to a reviewer for its language');
select throws_ok($$ select public.content_assign_review(array['i.1'], 'rev-nobody') $$,
  'NOT_FOUND', 'an unknown reviewer is refused');
select is(public.content_assign_review(array['i.1', 'i.2', 'i.3'], 'rev-xx-01'), 3,
  'content_assign_review assigns the latest version of each item');
select is(public.content_assign_review(array['i.4'], 'rev-qq-01'), 1, 'and for the other language');
select is((select approval_status from public.content_items where item_id = 'i.1'), 'in_review',
  'an assigned item is in_review');

-- Decide: only the assigned reviewer, only for their language --------------------------------
select pg_temp.rev_qq();
select throws_ok($$ select public.content_review_decision('i.1', 1, 'approve', null, pg_temp.policy('shadow')) $$,
  'FORBIDDEN', 'a reviewer cannot decide an item in another language');
select is((select count(*) from public.content_items where language_code = 'xx')::int, 0,
  'a reviewer reads only their own language''s items');
select pg_temp.admin();
select throws_ok($$ select public.content_review_decision('i.1', 1, 'approve', null, pg_temp.policy('shadow')) $$,
  'FORBIDDEN', 'an admin who is not the assigned reviewer cannot approve');
select pg_temp.learner();
select throws_ok($$ select public.content_review_decision('i.1', 1, 'approve', null, pg_temp.policy('shadow')) $$,
  'FORBIDDEN', 'a learner cannot approve');

select pg_temp.rev_xx();
select throws_ok($$ select public.content_review_decision('i.1', 1, 'approve', null, '{"policyId":"xx.approval"}') $$,
  'VALIDATION', 'the decision names the policy in force');
select throws_ok($$ select public.content_review_decision('i.2', 1, 'requestChanges', '', pg_temp.policy('shadow')) $$,
  'VALIDATION', 'a change request needs a note');
select lives_ok($$ select public.content_review_decision('i.1', 1, 'approve', 'fine', pg_temp.policy('shadow')) $$,
  'the assigned reviewer approves');
select is((select approval_status from public.content_items where item_id = 'i.1'), 'approved',
  'the item is approved');
select is((select approval - 'approvedAt' - 'validation' from public.content_items where item_id = 'i.1'),
  '{"status":"approved","baseline":"standard","approver":{"kind":"human","reviewerId":"rev-xx-01"},"policy":{"policyId":"xx.approval","policyVersion":3,"contentType":"text","mode":"shadow"},"agreement":{"automatedVerdict":"approve","humanDecision":"approve","agreed":true}}'::jsonb,
  'the record has the human approver, the policy in force and the agreement');
select ok((select approval ? 'approvedAt' from public.content_items where item_id = 'i.1'),
  'and when it was approved');
select is((select row(actor_kind, actor_id, actor_role, policy_id, policy_version, policy_mode,
    automated_verdict, human_decision, agreed, note)::text
  from public.content_review_events where item_id = 'i.1' and to_status = 'approved'),
  '(human,rev-xx-01,reviewer,xx.approval,3,shadow,approve,approve,t,fine)',
  'the approval event records the actor, the policy and the agreement');

select lives_ok($$ select public.content_review_decision('i.2', 1, 'approve', null, pg_temp.policy('shadow')) $$,
  'a reviewer may approve against a review verdict');
select is((select (approval -> 'agreement')::text from public.content_items where item_id = 'i.2'),
  '{"agreed": false, "humanDecision": "approve", "automatedVerdict": "review"}',
  'and the disagreement is recorded (FR-062)');
select lives_ok($$ select public.content_review_decision('i.3', 1, 'requestChanges', 'tone on word 2', pg_temp.policy('shadow')) $$,
  'the reviewer requests changes');
select is((select approval_status from public.content_items where item_id = 'i.3'),
  'changes_requested', 'the item is changes_requested');
select is((select agreed from public.content_review_events where item_id = 'i.3' and to_status = 'changes_requested'),
  false, 'and an approve verdict with a change request is a disagreement');
select throws_ok($$ select public.content_review_decision('i.1', 1, 'approve', null, pg_temp.policy('shadow')) $$,
  'CONFLICT', 'only an item in review is decided');

-- Every transition writes an event, and the trail is append-only ---------------------------
select is((select count(*) from public.content_review_events where item_id = 'i.1')::int, 4,
  'i.1 has submit, check, assign and approve events');
reset role;
select throws_ok($$ update public.content_review_events set note = 'x' $$,
  'P0001', 'content_review_events is append-only', 'events cannot be changed');
select throws_ok($$ delete from public.content_review_events $$,
  'P0001', 'content_review_events is append-only', 'events cannot be deleted');
set local role authenticated;

-- Correct: v+1 in drafted; the corrected revision is appended once it is approved ----------
select pg_temp.admin();
select is(public.content_correct('i.1', 'one, better', 'typo',
    '{"origin":"humanAuthored","author":"maintainer","createdAt":"2026-11-30T13:00:00Z"}'), 2,
  'content_correct creates version 2');
select is((select approval_status from public.content_items where item_id = 'i.1' and version = 2),
  'drafted', 'version 2 starts drafted');
select is((select approval_status from public.content_items where item_id = 'i.1' and version = 1),
  'approved', 'version 1 stays approved until version 2 is approved');
select is((select count(*) from public.content_revisions where item_id = 'i.1')::int, 0,
  'no revision is published before the correction is approved');
select public.content_record_checks('i.1', 2, pg_temp.validation('i.1', 2, 'approve'));
select public.content_assign_review(array['i.1'], 'rev-xx-01');
select pg_temp.rev_xx();
select public.content_review_decision('i.1', 2, 'approve', null, pg_temp.policy('shadow'));
reset role;
select is((select row(action, new_version)::text from public.content_revisions where item_id = 'i.1'),
  '(corrected,2)', 'approving the correction appends a corrected revision');
set local role authenticated;
select pg_temp.admin();
select throws_ok($$ select public.content_correct('i.2', 'x', '', null) $$,
  'VALIDATION', 'a correction needs a reason and provenance');

-- Withdraw ---------------------------------------------------------------------------------
select throws_ok($$ select public.content_withdraw('i.2', ' ') $$, 'VALIDATION',
  'a withdrawal needs a reason');
select lives_ok($$ select public.content_withdraw('i.2', 'offensive in some regions') $$,
  'content_withdraw withdraws the item');
select is((select row(approval_status, withdrawn)::text from public.content_items where item_id = 'i.2'),
  '(withdrawn,t)', 'it is withdrawn');
reset role;
select is((select action from public.content_revisions where item_id = 'i.2'), 'withdrawn',
  'and a withdrawn revision is appended');
set local role authenticated;
select pg_temp.admin();
select is((select note from public.content_review_events where item_id = 'i.2' and to_status = 'withdrawn'),
  'offensive in some regions', 'the reason is recorded');

-- Audit: history and provenance ----------------------------------------------------------
select is(jsonb_array_length(public.content_audit('i.1') -> 'versions'), 2,
  'content_audit shows every version');
select is(jsonb_array_length(public.content_audit('i.1') -> 'events'), 8,
  'and every event');
select pg_temp.rev_qq();
select throws_ok($$ select public.content_audit('i.1') $$, 'FORBIDDEN',
  'a reviewer audits only their own language');

select * from finish();
rollback;
