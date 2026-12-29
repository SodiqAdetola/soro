-- T181: the approval policy on the server (0009_approval_policy.sql; contracts/backend-api.md
-- "Content review and administration"; contracts/language-bundle.md; FR-061 to FR-064;
-- constitution Principle IV). Automatic approval, sampling, audit, reversion, agreement reports,
-- publishing, the server-side policy check, and RLS. Keyed by content-type text throughout.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, aud, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('b0000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated'),
  ('c0000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated');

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
create function pg_temp.draft(item text, lang text, ctype text) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'version', 1, 'languageCode', lang, 'kind', 'text',
    'contentType', ctype, 'text', 'word ' || item, 'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiDrafted', 'provider', 'fixture',
      'model', 'm-1', 'promptId', 'draft.item', 'promptVersion', '1',
      'createdAt', '2026-12-04T12:00:00Z'));
$$;
create function pg_temp.validation(item text, score numeric, check_verdict text) returns jsonb
language sql as $$
  select jsonb_build_object('runId', 'run-' || item, 'itemId', item, 'itemVersion', 1,
    'at', '2026-12-04T12:00:00Z', 'score', score,
    'verdict', case when score >= 0.9 and check_verdict in ('pass', 'flag') then 'approve' else 'review' end,
    'checks', jsonb_build_array(jsonb_build_object('checkId', 'marks', 'adapter', 'core',
      'adapterVersion', '1', 'verdict', check_verdict, 'score', score)));
$$;
-- Submits and checks an item, as tools/ does.
create function pg_temp.checked(item text, lang text, ctype text, score numeric default 1,
  check_verdict text default 'pass') returns void language sql as $$
  select public.content_submit_drafts(jsonb_build_array(pg_temp.draft(item, lang, ctype)));
  select public.content_record_checks(item, 1, pg_temp.validation(item, score, check_verdict));
$$;
create function pg_temp.bar() returns jsonb language sql as $$
  select '{"minAgreement":0.9,"minSample":2,"maxFalseApprove":0.1,"auditWindow":3}'::jsonb;
$$;
create function pg_temp.policy(ver int, entries jsonb) returns jsonb language sql as $$
  select jsonb_build_object('languageCode', 'xx', 'policyId', 'xx.approval', 'version', ver,
    'contentTypes', entries);
$$;
-- A seed whose draw for the item is under (hit) or at or over (miss) 0.5: the same draw as
-- content_audit_draw, recomputed here so the test chooses seeds reproducibly.
create function pg_temp.seed_for(item text, hit boolean) returns text language sql as $$
  select s from generate_series(1, 1000) g, lateral (select 'k' || g as s) x
    where ((('x' || substr(md5(s || ':' || item || ':1'), 1, 8))::bit(32)::bigint)::numeric
      / 4294967296 < 0.5) = hit
    order by g limit 1;
$$;
create function pg_temp.rep() returns jsonb language sql as $$
  select current_setting('test.rep')::jsonb;
$$;
grant execute on all functions in schema pg_temp to authenticated;

insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('a0000000-0000-4000-8000-00000000000a', 'rev-admin-01', array['xx', 'qq']),
  ('b0000000-0000-4000-8000-00000000000b', 'rev-xx-01', array['xx']),
  ('c0000000-0000-4000-8000-00000000000c', 'rev-qq-01', array['qq']);

-- Schema: keyed by content-type text ---------------------------------------------------------
select has_table('public', t, t) from unnest(array['approval_policy_state',
  'approval_policy_changes', 'content_audit_queue', 'content_agreement_reports']) t;
select col_type_is('public', 'approval_policy_state', 'content_type', 'text',
  'policy state is keyed by content-type text, not an enum');
select ok(bool_and(relrowsecurity), 'RLS is on for every policy table')
  from pg_class where relnamespace = 'public'::regnamespace and relname in
  ('approval_policy_state', 'approval_policy_changes', 'content_audit_queue',
   'content_agreement_reports');

set local role authenticated;

-- Publishing ---------------------------------------------------------------------------------
select pg_temp.rev_xx();
select throws_ok($$ select public.policy_publish('xx', pg_temp.policy(1,
  jsonb_build_object('text', jsonb_build_object('mode', 'shadow', 'threshold', 0.9, 'bar', pg_temp.bar()))), '[]') $$,
  'FORBIDDEN', 'only an admin publishes a policy');
select pg_temp.admin();
select is((public.policy_publish('xx', pg_temp.policy(1, jsonb_build_object(
    'text', jsonb_build_object('mode', 'shadow', 'threshold', 0.9, 'bar', pg_temp.bar()),
    'text.word', jsonb_build_object('mode', 'shadow', 'threshold', 0.9, 'bar', pg_temp.bar()),
    'text.sentence', jsonb_build_object('mode', 'human', 'threshold', 0.9, 'bar', pg_temp.bar()))),
  '[{"changeId":"c1","contentType":"text.word","from":null,"to":"shadow","reason":"created"}]')
  ->> 'publishedVersion')::int, 1, 'a policy is published');
select is((select count(*)::int from public.approval_policy_state where language_code = 'xx'), 3,
  'a new type such as text.word works with no migration');
select is((select effective_mode from public.approval_policy_state
  where language_code = 'xx' and content_type = 'text.word'), 'shadow', 'the effective mode is set');
select is((select reason from public.approval_policy_changes where id = 'c1'), 'created',
  'policy_publish writes the change log');
select throws_ok($$ select public.policy_publish('xx', pg_temp.policy(2, jsonb_build_object('text.word',
  jsonb_build_object('mode', 'auto_with_audit', 'threshold', 0.9, 'auditRate', 0.5, 'bar', pg_temp.bar()))),
  '[{"changeId":"c2","contentType":"text.word","from":"shadow","to":"auto_with_audit","reason":"manual"}]') $$,
  'EVIDENCE_INSUFFICIENT', 'auto_with_audit is refused without a qualifying reportId');

-- The server-side policy check on human decisions --------------------------------------------
select pg_temp.checked('w.1', 'xx', 'text.word');
select pg_temp.checked('s.1', 'xx', 'text.sentence');
select pg_temp.checked('p.1', 'xx', 'text.phrase');
select public.content_assign_review(array['w.1', 's.1', 'p.1'], 'rev-xx-01');
select pg_temp.rev_xx();
select throws_ok($$ select public.content_review_decision('w.1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":1,"mode":"human"}') $$,
  'POLICY_MISMATCH', 'a decision whose mode does not match the effective mode is refused');
select throws_ok($$ select public.content_review_decision('w.1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":9,"mode":"shadow"}') $$,
  'POLICY_MISMATCH', 'and one whose version does not match');
select throws_ok($$ select public.content_review_decision('p.1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":1,"mode":"shadow"}') $$,
  'POLICY_MISMATCH', 'a content type with no policy on the server is refused');
select lives_ok($$ select public.content_review_decision('w.1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":1,"mode":"shadow"}') $$,
  'a decision matching the effective policy is accepted');
select lives_ok($$ select public.content_review_decision('s.1', 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":1,"mode":"human"}') $$,
  'the exact type decides: text.sentence is human');

-- Automatic approval is refused outside auto_with_audit ---------------------------------------
select pg_temp.admin();
select pg_temp.checked('w.2', 'xx', 'text.word');
select throws_ok($$ select public.content_auto_approve('w.2', 1, 'seed') $$, 'FORBIDDEN',
  'content_auto_approve is refused under shadow');

-- Agreement reports ---------------------------------------------------------------------------
-- More human decisions on words, all agreeing with an approve verdict.
select pg_temp.checked('w.3', 'xx', 'text.word');
select pg_temp.checked('w.4', 'xx', 'text.word');
select public.content_assign_review(array['w.3', 'w.4'], 'rev-xx-01');
select pg_temp.rev_xx();
select public.content_review_decision(i, 1, 'approve', null,
  '{"policyId":"xx.approval","policyVersion":1,"mode":"shadow"}') from unnest(array['w.3', 'w.4']) i;
select throws_ok($$ select public.content_agreement_report('qq', null, null, now() - interval '1 day', now()) $$,
  'FORBIDDEN', 'a reviewer reports only on their own languages');
select set_config('test.rep',
  public.content_agreement_report('xx', null, null, now() - interval '1 day', now())::text, true);
-- Evidence for a policy entry is about one exact type, under its threshold.
select set_config('test.rep_word',
  public.content_agreement_report('xx', 'text.word', 0.9, now() - interval '1 day', now())::text, true);
select is((current_setting('test.rep_word')::jsonb ->> 'sampleSize')::int, 3,
  'the evidence figures cover the exact type');
select is((current_setting('test.rep_word')::jsonb ->> 'threshold')::numeric, 0.9,
  'and name the threshold they were measured under');
select ok(jsonb_array_length(pg_temp.rep() -> 'rows') > 0, 'the report has rows');
select is((select (x ->> 'sampleSize')::int from jsonb_array_elements(pg_temp.rep() -> 'rows') x
    where x ->> 'contentType' = 'text.word' and x ->> 'checkId' is null), 3,
  'it reports sample size per exact content type');
select is((select (x ->> 'agreement')::numeric from jsonb_array_elements(pg_temp.rep() -> 'rows') x
    where x ->> 'contentType' = 'text.word' and x ->> 'checkId' is null), 1.0, 'and agreement');
select is((select x -> 'confusion' ->> 'autoApproveHumanApprove'
    from jsonb_array_elements(pg_temp.rep() -> 'rows') x
    where x ->> 'contentType' = 'text.word' and x ->> 'checkId' is null), '3', 'and the confusion matrix');
select ok(exists (select 1 from jsonb_array_elements(pg_temp.rep() -> 'rows') x
    where x ->> 'contentType' = 'text.word' and x ->> 'checkId' = 'marks'), 'and per check');
select ok(exists (select 1 from jsonb_array_elements(pg_temp.rep() -> 'rows') x
    where x ->> 'contentType' = 'text.sentence'), 'grouped by exact type');

-- Publishing auto_with_audit with qualifying evidence -----------------------------------------
select pg_temp.admin();
select throws_ok(format($$ select public.policy_publish('xx', pg_temp.policy(2, jsonb_build_object('text.word',
  jsonb_build_object('mode', 'auto_with_audit', 'threshold', 0.8, 'auditRate', 0.5, 'bar', pg_temp.bar()))),
  jsonb_build_array(jsonb_build_object('changeId', 'c2', 'contentType', 'text.word', 'from', 'shadow',
    'to', 'auto_with_audit', 'reason', 'manual', 'evidence',
    jsonb_build_object('reportId', %L, 'threshold', 0.9)))) $$, (current_setting('test.rep_word')::jsonb ->> 'reportId')),
  'EVIDENCE_INSUFFICIENT', 'evidence measured under another threshold is refused');
select lives_ok(format($$ select public.policy_publish('xx', pg_temp.policy(2, jsonb_build_object('text.word',
  jsonb_build_object('mode', 'auto_with_audit', 'threshold', 0.9, 'auditRate', 0.5, 'bar', pg_temp.bar()))),
  jsonb_build_array(jsonb_build_object('changeId', 'c2', 'contentType', 'text.word', 'from', 'shadow',
    'to', 'auto_with_audit', 'reason', 'manual', 'evidence',
    jsonb_build_object('reportId', %L, 'threshold', 0.9)))) $$, (current_setting('test.rep_word')::jsonb ->> 'reportId')),
  'auto_with_audit is published with a qualifying report');
select is((select effective_mode from public.approval_policy_state
  where language_code = 'xx' and content_type = 'text.word'), 'auto_with_audit', 'words are automated');
select is((select effective_mode from public.approval_policy_state
  where language_code = 'xx' and content_type = 'text.sentence'), 'human', 'sentences are not');

-- Automatic approval and sampling --------------------------------------------------------------
select pg_temp.checked('w.5', 'xx', 'text.word', 0.5);
select throws_ok($$ select public.content_auto_approve('w.5', 1, 'seed') $$, 'FORBIDDEN',
  'a review verdict (score under the threshold) is refused');
select pg_temp.checked('w.6', 'xx', 'text.word', 1, 'fail');
select throws_ok($$ select public.content_auto_approve('w.6', 1, 'seed') $$, 'FORBIDDEN',
  'a failed check is refused');
select pg_temp.checked('s.2', 'xx', 'text.sentence');
select throws_ok($$ select public.content_auto_approve('s.2', 1, 'seed') $$, 'FORBIDDEN',
  'a sentence (human) is refused');
select pg_temp.checked('w.7', 'xx', 'text.word');
select pg_temp.checked('w.8', 'xx', 'text.word');
select is((public.content_auto_approve('w.7', 1, pg_temp.seed_for('w.7', true)) ->> 'sampled')::boolean, true,
  'an approval drawn under audit_rate is sampled');
select is((public.content_auto_approve('w.8', 1, pg_temp.seed_for('w.8', false)) ->> 'sampled')::boolean, false,
  'one drawn over it is not');
select is((select approval -> 'approver' from public.content_items where item_id = 'w.7'),
  '{"kind":"automated","policyId":"xx.approval","policyVersion":2}'::jsonb,
  'it records the automated approver and the policy version');
select is((select seed from public.content_audit_queue where item_id = 'w.7'), pg_temp.seed_for('w.7', true),
  'the seed of the draw is recorded');
select is((select count(*)::int from public.content_audit_queue where item_id = 'w.8'), 0,
  'an unsampled approval is not queued');

-- RLS: reviewers see only their own language's queue ------------------------------------------
select pg_temp.rev_qq();
select is((select count(*)::int from public.content_audit_queue), 0,
  'a reviewer of another language sees none of the queue');
select throws_ok($$ select public.content_audit_decision('w.7', 1, 'confirm', null) $$, 'FORBIDDEN',
  'nor decides it');
select pg_temp.rev_xx();
select is((select count(*)::int from public.content_audit_queue), 1, 'the language''s reviewer sees it');

-- Audit decisions and automatic reversion ------------------------------------------------------
select is((public.content_audit_decision('w.7', 1, 'confirm', null) ->> 'reverted')::boolean, false,
  'a confirmed audit keeps automation');
select is((select agreed from public.content_review_events where item_id = 'w.7' and event_kind = 'audit'),
  true, 'and records agreement');
select pg_temp.admin();
select pg_temp.checked('w.9', 'xx', 'text.word');
select public.content_auto_approve('w.9', 1, pg_temp.seed_for('w.9', true));
select pg_temp.rev_xx();
select throws_ok($$ select public.content_audit_decision('w.9', 1, 'reject', '') $$, 'VALIDATION',
  'a rejection needs a note');
select is((public.content_audit_decision('w.9', 1, 'reject', 'wrong tone') ->> 'reverted')::boolean, true,
  'agreement below the bar reverts the type');
select is((select effective_mode from public.approval_policy_state
  where language_code = 'xx' and content_type = 'text.word'), 'shadow',
  'effective_mode becomes shadow in the same transaction');
select is((select declared_mode from public.approval_policy_state
  where language_code = 'xx' and content_type = 'text.word'), 'auto_with_audit',
  'the declared mode is unchanged');
select is((select count(*)::int from public.approval_policy_changes
  where reason = 'autoRevert' and content_type = 'text.word' and not synced_to_bundle), 1,
  'an autoRevert change is written, not yet synced to the bundle');
select is((select approval_status from public.content_items where item_id in ('w.7', 'w.9')
  group by approval_status), 'approved', 'already approved items are unchanged');
select pg_temp.admin();
select pg_temp.checked('w.10', 'xx', 'text.word');
select throws_ok($$ select public.content_auto_approve('w.10', 1, 'seed') $$, 'FORBIDDEN',
  'after reversion content_auto_approve is refused');
select throws_ok($$ select public.policy_publish('xx', pg_temp.policy(2, jsonb_build_object('text.word',
  jsonb_build_object('mode', 'auto_with_audit', 'threshold', 0.9, 'auditRate', 0.5, 'bar', pg_temp.bar()))),
  jsonb_build_array(jsonb_build_object('changeId', 'c3', 'contentType', 'text.word', 'from', 'shadow',
    'to', 'auto_with_audit', 'reason', 'manual', 'evidence',
    jsonb_build_object('reportId', (current_setting('test.rep_word')::jsonb ->> 'reportId'), 'threshold', 0.9)))) $$,
  'EVIDENCE_INSUFFICIENT', 're-enabling needs evidence produced after the reversion');

-- The change log is append-only -----------------------------------------------------------------
reset role;
select throws_ok($$ update public.approval_policy_changes set rationale = 'x' where id = 'c1' $$,
  'approval_policy_changes is append-only', 'changes cannot be edited');
select lives_ok($$ update public.approval_policy_changes set synced_to_bundle = true where id = 'c1' $$,
  'but synced_to_bundle can be set');
select throws_ok($$ delete from public.approval_policy_changes where id = 'c1' $$,
  'approval_policy_changes is append-only', 'nor deleted');

select * from finish();
rollback;
