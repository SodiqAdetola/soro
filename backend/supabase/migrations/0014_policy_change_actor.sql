-- 0014_policy_change_actor (spec 002, added 2026-12-27): who published each approval-policy
-- change. `policy_publish` records the maintainer's reviewer ID (`content_admin_actor()`, as every
-- other maintainer action is recorded); an automatic reversion, made by the backend, has none.
-- Rows published before this migration keep no actor. Nothing else changes: `policy_publish`
-- below is 0009's with the actor added.

alter table public.approval_policy_changes add column actor text;
comment on column public.approval_policy_changes.actor is
  'Who published the change: the maintainer''s reviewer ID; null for an automatic reversion.';

create or replace function public.policy_publish(language_code text, policy jsonb, changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lang text := policy_publish.language_code;
  ver integer;
  ct text;
  entry jsonb;
  prev public.approval_policy_state;
  had boolean;
  ch jsonb;
  rep public.content_agreement_reports;
begin
  perform public.content_require_admin();
  if jsonb_typeof(policy) <> 'object' or coalesce(lang, '') = ''
    or policy ->> 'languageCode' is distinct from lang
    or coalesce(policy ->> 'policyId', '') = '' or jsonb_typeof(policy -> 'version') <> 'number'
    or jsonb_typeof(policy -> 'contentTypes') <> 'object'
    or jsonb_typeof(coalesce(changes, '[]'::jsonb)) <> 'array' then
    perform public.sync_fail('VALIDATION');
  end if;
  ver := (policy ->> 'version')::integer;
  for ct, entry in select * from jsonb_each(policy -> 'contentTypes') loop
    select * into prev from public.approval_policy_state p
      where p.language_code = lang and p.content_type = ct for update;
    had := found;
    if had and prev.declared_version > ver then perform public.sync_fail('CONFLICT'); end if;
    if entry ->> 'mode' = 'auto_with_audit'
      and not (had and prev.declared_version = ver and prev.effective_mode = 'auto_with_audit') then
      ch := (select c from jsonb_array_elements(coalesce(changes, '[]'::jsonb)) c
        where c ->> 'contentType' = ct and c ->> 'to' = 'auto_with_audit' limit 1);
      select * into rep from public.content_agreement_reports r
        where r.report_id::text = ch -> 'evidence' ->> 'reportId'
          and r.language_code = lang and r.content_type = ct;
      if not found
        or (had and prev.reverted_at is not null and rep.created_at <= prev.reverted_at)
        or rep.threshold is distinct from coalesce((entry ->> 'threshold')::numeric, 0.9)
        or (rep.report ->> 'sampleSize')::integer < (entry -> 'bar' ->> 'minSample')::integer
        or (rep.report ->> 'agreement')::numeric < (entry -> 'bar' ->> 'minAgreement')::numeric
        or (rep.report ->> 'falseApproveRate')::numeric
          > (entry -> 'bar' ->> 'maxFalseApprove')::numeric then
        perform public.sync_fail('EVIDENCE_INSUFFICIENT');
      end if;
    end if;
    insert into public.approval_policy_state as p (language_code, content_type, policy_id,
      declared_version, declared_mode, effective_mode, reverted_at, threshold, audit_rate, bar)
    values (lang, ct, policy ->> 'policyId', ver, entry ->> 'mode', entry ->> 'mode', null,
      coalesce((entry ->> 'threshold')::numeric, 0.9), (entry ->> 'auditRate')::numeric,
      entry -> 'bar')
    on conflict on constraint approval_policy_state_pkey do update set
      policy_id = excluded.policy_id,
      declared_version = excluded.declared_version, declared_mode = excluded.declared_mode,
      effective_mode = excluded.effective_mode,
      reverted_at = case when p.declared_version = excluded.declared_version then p.reverted_at end,
      threshold = excluded.threshold, audit_rate = excluded.audit_rate, bar = excluded.bar,
      updated_at = now();
  end loop;
  for ch in select * from jsonb_array_elements(coalesce(changes, '[]'::jsonb)) loop
    insert into public.approval_policy_changes (id, language_code, content_type, policy_version,
      from_mode, to_mode, reason, rationale, evidence, actor)
    values (ch ->> 'changeId', lang, ch ->> 'contentType', ver, ch ->> 'from', ch ->> 'to',
      ch ->> 'reason', ch ->> 'rationale', ch -> 'evidence', public.content_admin_actor())
    on conflict (id) do nothing;
  end loop;
  return jsonb_build_object('publishedVersion', ver);
end
$$;

