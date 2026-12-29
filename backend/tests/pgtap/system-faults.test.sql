-- 0016_system_faults.sql (2026-12-29): integrity checks are system faults, never review decisions;
-- decisions distorted by one are annotated, never edited; agreement counts quality checks only and
-- says what it left out; shadow checks are kept beside the reviewer's decisions.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (id, aud, role) values
  ('a1000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated'),
  ('b1000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated');
create function pg_temp.as_user(uid text, role text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated',
      'app_metadata', json_build_object('role', role))::text, true);
$$;
create function pg_temp.admin() returns void language sql as $$
  select pg_temp.as_user('a1000000-0000-4000-8000-00000000000a', 'admin') $$;
create function pg_temp.reviewer() returns void language sql as $$
  select pg_temp.as_user('b1000000-0000-4000-8000-00000000000b', 'reviewer') $$;
create function pg_temp.word(item text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('itemId', item, 'version', 1, 'languageCode', 'xf',
    'kind', 'text', 'contentType', 'text', 'text', 'w', 'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiDrafted', 'provider', 'fixture', 'model', 'm',
      'promptId', 'draft.item', 'promptVersion', '2', 'createdAt', '2026-12-29T12:00:00Z')));
$$;
-- `checks`: checkId → verdict.
create function pg_temp.validation(item text, verdict text, checks jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('runId', 'run-' || item, 'itemId', item, 'itemVersion', 1,
    'at', '2026-12-29T12:00:00Z', 'score', case verdict when 'approve' then 1 else 0 end,
    'verdict', verdict, 'checks', (select jsonb_agg(jsonb_build_object('checkId', key,
      'adapter', 'core', 'adapterVersion', '1', 'verdict', value,
      'score', case value when 'pass' then 1 else 0 end)) from jsonb_each_text(checks)));
$$;
create function pg_temp.ref() returns jsonb language sql as $$
  select '{"policyId":"xf.approval","policyVersion":1,"mode":"shadow"}'::jsonb $$;
create function pg_temp.status(item text) returns text language sql as $$
  select approval_status from public.content_items where item_id = item $$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('b1000000-0000-4000-8000-00000000000b', 'rev-xf-01', array['xf']);
insert into public.approval_policy_state (language_code, content_type, policy_id, declared_version,
  declared_mode, effective_mode, threshold, bar) values
  ('xf', 'text', 'xf.approval', 1, 'shadow', 'shadow', 0.9, '{}');

-- Kinds ------------------------------------------------------------------------------------
select is(public.content_check_kind(jsonb_build_object('checkId', id)), 'integrity', id || ' is integrity')
  from unnest(array['nfc', 'schema', 'media', 'sentence-tiles']) id;
select is(public.content_check_kind(jsonb_build_object('checkId', id)), 'quality', id || ' is quality')
  from unnest(array['marks', 'lexicon', 'plan-form', 'sentence-words', 'audio-length', 'anything-else']) id;
select is(public.content_check_kind('{"checkId":"schema","kind":"quality"}'), 'integrity',
  'a result cannot call a known integrity check quality');

set local role authenticated;

-- A fault holds the item back ----------------------------------------------------------------
select pg_temp.admin();
select public.content_submit_drafts(pg_temp.word('xf.' || n)) from unnest(array['f1', 'q1', 'q2', 'q3', 'e1', 'old']) n;
select public.content_record_checks('xf.f1', 1,
  pg_temp.validation('xf.f1', 'review', '{"schema":"fail","marks":"pass"}'));
select is(pg_temp.status('xf.f1'), 'drafted', 'a faulty item stays drafted: it never reaches review');
select is((select array_agg(c ->> 'checkId') from public.content_item_faults f,
  jsonb_array_elements(f.checks) c where f.item_id = 'xf.f1' and f.resolved_at is null),
  array['schema'], 'the open fault lists the integrity failure only');
select throws_ok($$ select public.content_assign_review(array['xf.f1'], 'rev-xf-01') $$, 'CONFLICT',
  'it cannot be put in review');
select public.content_record_checks('xf.f1', 1,
  pg_temp.validation('xf.f1', 'review', '{"schema":"fail","marks":"pass"}'));
select is((select count(*)::int from public.content_item_faults where item_id = 'xf.f1'), 1,
  'the same fault found again is not reported twice');
select public.content_record_checks('xf.f1', 1,
  pg_temp.validation('xf.f1', 'approve', '{"schema":"pass","marks":"pass"}'));
select is(pg_temp.status('xf.f1'), 'auto_checked', 'once repaired, it goes on');
select is((select count(*)::int from public.content_item_faults
  where item_id = 'xf.f1' and resolved_at is null), 0, 'and the fault is resolved');

-- A fault found on an item already in review blocks its decision.
select public.content_assign_review(array['xf.f1'], 'rev-xf-01');
select public.content_record_recheck('xf.f1', 1,
  pg_temp.validation('xf.f1', 'review', '{"schema":"fail"}'));
select pg_temp.reviewer();
select throws_ok(format($$ select public.content_review_decision('xf.f1', 1, %L, 'n', pg_temp.ref()) $$, d),
  'SYSTEM_FAULT', d || ' is refused while a fault is open') from unnest(array['approve', 'requestChanges']) d;
select pg_temp.admin();
select public.content_record_recheck('xf.f1', 1,
  pg_temp.validation('xf.f1', 'approve', '{"schema":"pass","marks":"pass"}'));

-- Decisions: q1 agrees, q2 is a real disagreement, q3 a real false approval, e1 had a check that
-- could not run, old was decided before faults were held back.
select public.content_record_checks(id, 1, pg_temp.validation(id, v, c::jsonb))
  from (values ('xf.q1', 'approve', '{"nfc":"pass","marks":"pass"}'),
    ('xf.q2', 'review', '{"nfc":"pass","marks":"fail"}'),
    ('xf.q3', 'approve', '{"nfc":"pass","marks":"pass"}'),
    ('xf.e1', 'review', '{"nfc":"pass","marks":"pass","tones":"error"}'),
    ('xf.old', 'approve', '{"schema":"pass","marks":"pass"}')) x (id, v, c);
select is(pg_temp.status('xf.e1'), 'auto_checked', 'a quality check that could not run still goes to a person');
select public.content_assign_review(array['xf.q1', 'xf.q2', 'xf.q3', 'xf.e1', 'xf.old'], 'rev-xf-01');
reset role;
update public.content_items set approval = approval || jsonb_build_object('validation',
  pg_temp.validation('xf.old', 'review', '{"schema":"fail","marks":"pass"}')) where item_id = 'xf.old';
set local role authenticated;
select pg_temp.reviewer();
select public.content_review_decision(id, 1, d, 'n', pg_temp.ref())
  from (values ('xf.q1', 'approve'), ('xf.q2', 'approve'), ('xf.q3', 'requestChanges'),
    ('xf.e1', 'approve'), ('xf.old', 'approve')) x (id, d);
create function pg_temp.ev(item text) returns bigint language sql as $$
  select id from public.content_review_events where item_id = item and human_decision is not null $$;

-- Annotations ----------------------------------------------------------------------------------
select throws_ok($$ select public.content_annotate_events(array[pg_temp.ev('xf.old')], 'r') $$,
  'FORBIDDEN', 'a reviewer cannot annotate');
select pg_temp.admin();
select throws_ok($$ select public.content_annotate_events(array[pg_temp.ev('xf.q2')], 'inconvenient') $$,
  'VALIDATION', 'a decision with no recorded fault cannot be excluded');
select throws_ok($$ select public.content_annotate_events(array[pg_temp.ev('xf.old')], ' ') $$,
  'VALIDATION', 'a reason is required');
select is(public.content_annotate_events(array[pg_temp.ev('xf.old')], 'the schema bug'), 1, 'annotated');
select is(public.content_annotate_events(array[pg_temp.ev('xf.old')], 'the schema bug'), 0,
  'again does nothing');
select results_eq($$ select agreed, human_decision from public.content_review_events
  where id = pg_temp.ev('xf.old') $$, $$ values (false, 'approve') $$, 'the event itself is unchanged');
reset role;
select throws_ok($$ update public.content_event_annotations set reason = 'x' $$, null, null,
  'annotations are append-only');
select throws_ok($$ delete from public.content_event_annotations $$, null, null, 'and never deleted');
set local role authenticated;

-- Shadow checks --------------------------------------------------------------------------------
select pg_temp.admin();
create function pg_temp.shadow(item text, verdict text) returns jsonb language sql as $$
  select jsonb_build_object('checkId', 'check.toneDiacritics', 'adapter', 'ai', 'adapterVersion', '2',
    'verdict', verdict, 'score', case verdict when 'pass' then 1 else 0 end) $$;
select lives_ok($$ select public.content_record_shadow('xf.q1', 1, pg_temp.shadow('xf.q1', 'pass'),
  '{"model":"m"}'), public.content_record_shadow('xf.q3', 1, pg_temp.shadow('xf.q3', 'fail'),
  '{"model":"m"}') $$, 'a shadow check is recorded, also for a decided item');
select throws_ok($$ select public.content_record_shadow('xf.q1', 1,
  '{"checkId":"schema","adapter":"a","adapterVersion":"1","verdict":"pass","score":1}', '{}') $$,
  'VALIDATION', 'an integrity check is never a shadow check');
select is(pg_temp.status('xf.q1'), 'approved', 'it changes nothing about the item');
select pg_temp.reviewer();
select throws_ok($$ select public.content_record_shadow('xf.q1', 1, pg_temp.shadow('xf.q1', 'pass'), '{}') $$,
  'FORBIDDEN', 'a reviewer cannot record one');

-- The report ---------------------------------------------------------------------------------
select pg_temp.admin();
select set_config('test.report', public.content_agreement_report('xf', 'text')::text, true);
create function pg_temp.r() returns jsonb language sql as $$
  select current_setting('test.report')::jsonb $$;
select is((pg_temp.r() ->> 'sampleSize')::int, 3, 'three decisions count');
select is((pg_temp.r() ->> 'agreement')::numeric, 0.3333, 'one of the three agreed');
select is((pg_temp.r() ->> 'falseApproveRate')::numeric, 0.5, 'one of two approvals was false');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.r() -> 'perCheck') k),
  array['check.toneDiacritics', 'marks'], 'only quality checks have an agreement figure');
select is(pg_temp.r() -> 'perCheck' -> 'check.toneDiacritics',
  '{"sampleSize":2,"agreement":1.0000}'::jsonb, 'the shadow check is measured against the decisions');
select is((select jsonb_object_agg(x ->> 'reason', x -> 'count')
  from jsonb_array_elements(pg_temp.r() -> 'excluded' -> 'reasons') x),
  '{"systemFault":1,"checkError":1}'::jsonb, 'what was left out, by reason');
select is((select array_agg(x ->> 'itemId' || ':' || (x ->> 'reason') || ':' || coalesce(x ->> 'note', '-')
    order by x ->> 'itemId') from jsonb_array_elements(pg_temp.r() -> 'excluded' -> 'decisions') x),
  array['xf.e1:checkError:-', 'xf.old:systemFault:the schema bug'], 'and each decision, with its note');

-- Takes: choosing one is not a verdict on the others.
reset role;
insert into public.content_review_events (item_id, version, from_status, to_status, actor_kind,
  actor_id, actor_role, validation, automated_verdict, human_decision, agreed, content_type,
  event_kind, note)
  values ('xf.q1', 1, 'in_review', 'changes_requested', 'human', 'rev-xf-01', 'reviewer',
    pg_temp.validation('xf.q1', 'approve', '{"marks":"pass"}'), 'approve', 'requestChanges', false,
    'text', 'transition', 'another take chosen');
set local role authenticated;
select set_config('test.report', public.content_agreement_report('xf', 'text')::text, true);
select is((pg_temp.r() ->> 'sampleSize')::int, 3, 'a take not chosen is not a disagreement');
select ok(pg_temp.r() -> 'excluded' -> 'reasons' @> '[{"reason":"anotherTake","count":1}]',
  'and is listed as left out');

-- Who may read ---------------------------------------------------------------------------------
select pg_temp.reviewer();
select is((select count(*)::int from public.content_item_faults where item_id like 'xf.%'), 2,
  'a reviewer of the language sees its faults');
select is((select count(*)::int from public.content_event_annotations), 1, 'and annotations');
select pg_temp.as_user('a1000000-0000-4000-8000-00000000000a', 'learner');
select is((select count(*)::int from public.content_item_faults)
  + (select count(*)::int from public.content_event_annotations)
  + (select count(*)::int from public.content_shadow_checks), 0, 'a learner sees none of it');

select * from finish();
rollback;
