-- Spec 002 (added 2026-12-27): approving an item end to end, on the real migrations, after the
-- languages' approval policies are published the intended way (`soro policy publish`, which calls
-- `policy_publish` from the maintainer's session). Before publishing, every human decision is
-- refused with POLICY_MISMATCH (the server has no policy state for the language), which is what a
-- fresh local stack does until the policies are published. After it, the effective mode is
-- shadow, each change records who published it, and a decision made as the console's bridge makes
-- it (`review decide`: the bundle's policyId, version and mode) is recorded.
--
-- The policies below are the bundles' own (content/languages/yo and en: approval-policy.json and
-- this version's policy-changelog.json entries); tools/tests/policy-pgtap-sync.test.ts fails if
-- they drift. Between the BEGIN/END markers, one JSON document per line.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- BEGIN BUNDLE POLICIES
create function pg_temp.yo_policy() returns jsonb language sql as $$ select '{"languageCode":"yo","policyId":"yo.approval","version":1,"contentTypes":{"text":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"audio":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"image":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":100,"maxFalseApprove":0.01,"auditWindow":50}}}}'::jsonb $$;
create function pg_temp.yo_changes() returns jsonb language sql as $$ select '[{"changeId":"yo.created.text","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"text","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"},{"changeId":"yo.created.audio","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"audio","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"},{"changeId":"yo.created.image","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"image","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":100,"maxFalseApprove":0.01,"auditWindow":50}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"}]'::jsonb $$;
create function pg_temp.en_policy() returns jsonb language sql as $$ select '{"languageCode":"en","policyId":"en.approval","version":1,"contentTypes":{"text":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"audio":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"image":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":100,"maxFalseApprove":0.01,"auditWindow":50}}}}'::jsonb $$;
create function pg_temp.en_changes() returns jsonb language sql as $$ select '[{"changeId":"en.created.text","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"text","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"},{"changeId":"en.created.audio","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"audio","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":300,"maxFalseApprove":0.01,"auditWindow":100}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"},{"changeId":"en.created.image","at":"2026-11-28T00:00:00Z","policyVersion":1,"contentType":"image","from":null,"to":"shadow","entry":{"mode":"shadow","threshold":0.9,"bar":{"minAgreement":0.98,"minSample":100,"maxFalseApprove":0.01,"auditWindow":50}},"reason":"created","rationale":"Launch policy: shadow for every content type (constitution v2.0.0). The bar values are placeholders until the first move to auto_with_audit.","evidence":null,"actor":"maintainer"}]'::jsonb $$;
-- END BUNDLE POLICIES

-- The maintainer, rev-yo-01: an admin who also reviews Yoruba and English. On a fresh database (as
-- in CI) it is created here; on a developer's local stack the existing one is used. Either way the
-- transaction is rolled back at the end.
insert into auth.users (id, aud, role) values
  ('d0000000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated')
  on conflict do nothing;
insert into public.content_reviewers (user_id, reviewer_id, language_codes) values
  ('d0000000-0000-4000-8000-00000000000d', 'rev-yo-01', array['yo', 'en'])
  on conflict (reviewer_id) do nothing;
select set_config('test.maintainer',
  (select user_id::text from public.content_reviewers where reviewer_id = 'rev-yo-01'), true);
create function pg_temp.maintainer() returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', current_setting('test.maintainer'), 'role', 'authenticated',
      'app_metadata', json_build_object('role', 'admin'))::text, true);
$$;
-- As a fresh database has it: no policy state for yo or en (a no-op in CI).
delete from public.approval_policy_state where language_code in ('yo', 'en');
create function pg_temp.draft(item text, lang text, body text) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'version', 1, 'languageCode', lang, 'kind', 'text',
    'contentType', 'text', 'text', body, 'baseline', 'standard',
    'provenance', jsonb_build_object('origin', 'aiDrafted', 'provider', 'google',
      'model', 'gemini-4-neon', 'promptId', 'draft.item', 'promptVersion', '2',
      'createdAt', '2026-12-27T20:04:45Z'));
$$;
create function pg_temp.checks(item text) returns jsonb language sql as $$
  select jsonb_build_object('runId', 'run-' || item, 'itemId', item, 'itemVersion', 1,
    'at', '2026-12-27T20:05:00Z', 'score', 1, 'verdict', 'approve',
    'checks', jsonb_build_array(jsonb_build_object('checkId', 'nfc', 'adapter', 'core',
      'adapterVersion', '1', 'verdict', 'pass', 'score', 1)));
$$;
-- What `review decide` sends: the bundle's policy reference for the item's content type.
create function pg_temp.ref(policy jsonb) returns jsonb language sql as $$
  select jsonb_build_object('policyId', policy ->> 'policyId',
    'policyVersion', (policy ->> 'version')::int,
    'mode', policy -> 'contentTypes' -> 'text' ->> 'mode');
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- A drafted learning item's form and meaning, checked and in the maintainer's queue, as the
-- console's draft job leaves them.
select pg_temp.maintainer();
select public.content_submit_drafts(jsonb_build_array(
  pg_temp.draft('draft.u01.r.li.kaaaro-e.form', 'yo', 'Ẹ káàárọ̀'),
  pg_temp.draft('draft.u01.r.li.kaaaro-e.meaning', 'en', 'Good morning')));
select public.content_record_checks('draft.u01.r.li.kaaaro-e.form', 1,
  pg_temp.checks('draft.u01.r.li.kaaaro-e.form'));
select public.content_record_checks('draft.u01.r.li.kaaaro-e.meaning', 1,
  pg_temp.checks('draft.u01.r.li.kaaaro-e.meaning'));
select public.content_assign_review(
  array['draft.u01.r.li.kaaaro-e.form', 'draft.u01.r.li.kaaaro-e.meaning'], 'rev-yo-01');

-- Before the policies are published ------------------------------------------------------------
select is((select count(*)::int from public.approval_policy_state
  where language_code in ('yo', 'en')), 0, 'a fresh database has no policy state for yo or en');
select throws_ok($$ select public.content_review_decision('draft.u01.r.li.kaaaro-e.form', 1,
  'approve', null, pg_temp.ref(pg_temp.yo_policy())) $$, 'POLICY_MISMATCH',
  'so every decision is refused: POLICY_MISMATCH');

-- Publishing the bundles' policies, as the maintainer (`soro policy publish`) ------------------
select is((public.policy_publish('yo', pg_temp.yo_policy(), pg_temp.yo_changes())
  ->> 'publishedVersion')::int, 1, 'yo''s policy is published');
select is((public.policy_publish('en', pg_temp.en_policy(), pg_temp.en_changes())
  ->> 'publishedVersion')::int, 1, 'en''s policy is published');
select is((select array_agg(content_type || ':' || effective_mode order by content_type)
  from public.approval_policy_state where language_code = 'yo'),
  array['audio:shadow', 'image:shadow', 'text:shadow'], 'yo is shadow for every content type');
select is((select count(*)::int from public.approval_policy_state
  where effective_mode = 'auto_with_audit'), 0, 'nothing is auto_with_audit');
select is((select array_agg(distinct actor) from public.approval_policy_changes
  where language_code in ('yo', 'en')), array['rev-yo-01'],
  'each change records who published it');
select is((select reason || ':' || coalesce(from_mode, '-') || '>' || to_mode
  from public.approval_policy_changes where id = 'yo.created.text'), 'created:->shadow',
  'the change log is the bundle''s');

-- Approving, as the console does ---------------------------------------------------------------
select lives_ok($$ select public.content_review_decision('draft.u01.r.li.kaaaro-e.form', 1,
  'approve', null, pg_temp.ref(pg_temp.yo_policy())) $$, 'the Yoruba form is approved');
select lives_ok($$ select public.content_review_decision('draft.u01.r.li.kaaaro-e.meaning', 1,
  'approve', null, pg_temp.ref(pg_temp.en_policy())) $$, 'and its English meaning');
select is((select array_agg(approval_status order by item_id) from public.content_items
  where item_id like 'draft.u01.r.li.kaaaro-e.%'), array['approved', 'approved'],
  'both parts are approved');
select throws_ok($$ select public.content_review_decision('draft.u01.r.li.kaaaro-e.form', 1,
  'approve', null, '{"policyId":"yo.approval","policyVersion":1,"mode":"auto_with_audit"}') $$,
  'POLICY_MISMATCH', 'a decision claiming another mode is still refused');

select * from finish();
rollback;
