-- 0009_approval_policy (T182): the effective approval policy, automatic approval with audit,
-- automatic reversion, agreement reports and publishing (contracts/backend-api.md "Content review
-- and administration"; contracts/language-bundle.md "Approval policy"; data-model.md
-- `approval_policy_state`, `approval_policy_changes`, `content_audit_queue`; research A18;
-- constitution Principle IV; FR-061 to FR-064).
--
-- Everything is keyed by `content_type` text, never an enum, so a finer type such as `text.word`
-- needs no migration. It also replaces 0007's `content_policy_check`, which only checked the shape
-- of the policy `tools/` sends: from here the server compares it with `approval_policy_state`.

-- Tables -----------------------------------------------------------------------------------

create table public.approval_policy_state (
  language_code text not null,
  content_type text not null check (content_type ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$'),
  policy_id text not null,
  declared_version integer not null check (declared_version >= 1),
  declared_mode text not null check (declared_mode in ('human', 'shadow', 'auto_with_audit')),
  effective_mode text not null check (effective_mode in ('human', 'shadow', 'auto_with_audit')),
  reverted_at timestamptz,
  threshold numeric not null check (threshold between 0 and 1),
  audit_rate numeric check (audit_rate is null or (audit_rate > 0 and audit_rate <= 1)),
  bar jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (language_code, content_type),
  check (effective_mode <> 'auto_with_audit' or audit_rate is not null)
);
alter table public.approval_policy_state enable row level security;

create table public.approval_policy_changes (
  -- The bundle's `changeId`; an automatic reversion makes its own.
  id text primary key,
  language_code text not null,
  content_type text not null,
  policy_version integer not null,
  from_mode text,
  to_mode text not null check (to_mode in ('human', 'shadow', 'auto_with_audit')),
  reason text not null check (reason in ('created', 'manual', 'autoRevert')),
  rationale text,
  evidence jsonb,
  at timestamptz not null default now(),
  synced_to_bundle boolean not null default false
);
alter table public.approval_policy_changes enable row level security;

-- Append-only, except that `synced_to_bundle` may go from false to true (the policy-drift job).
create function public.approval_policy_changes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'approval_policy_changes is append-only'; end if;
  if (to_jsonb(new) - 'synced_to_bundle') <> (to_jsonb(old) - 'synced_to_bundle')
    or (old.synced_to_bundle and not new.synced_to_bundle) then
    raise exception 'approval_policy_changes is append-only';
  end if;
  return new;
end
$$;
create trigger approval_policy_changes_guard
  before update or delete on public.approval_policy_changes
  for each row execute function public.approval_policy_changes_guard();

create table public.content_audit_queue (
  item_id text not null,
  version integer not null,
  language_code text not null,
  content_type text not null,
  policy_id text not null,
  policy_version integer not null,
  -- The seeded draw that sampled it, recorded so the sample can be reproduced.
  seed text not null,
  draw numeric not null check (draw >= 0 and draw < 1),
  sampled_at timestamptz not null default now(),
  assigned_to uuid references public.content_reviewers (user_id),
  decided_at timestamptz,
  decision text check (decision in ('confirm', 'reject')),
  note text,
  primary key (item_id, version),
  foreign key (item_id, version) references public.content_items (item_id, version),
  check ((decision is null) = (decided_at is null))
);
alter table public.content_audit_queue enable row level security;

-- Agreement reports, so a report can be cited as evidence by `reportId` (FR-063).
create table public.content_agreement_reports (
  report_id uuid primary key default gen_random_uuid(),
  language_code text not null,
  content_type text,
  -- The threshold the automated verdicts were recomputed under (null: as recorded).
  threshold numeric,
  window_from timestamptz not null,
  window_to timestamptz not null,
  -- The whole report as returned, so it can be re-checked when cited.
  report jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.content_agreement_reports enable row level security;

grant select on public.approval_policy_state, public.approval_policy_changes,
  public.content_audit_queue, public.content_agreement_reports to authenticated;
create policy approval_policy_state_select on public.approval_policy_state
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));
create policy approval_policy_changes_select on public.approval_policy_changes
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));
create policy content_audit_queue_select on public.content_audit_queue
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));
create policy content_agreement_reports_select on public.content_agreement_reports
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));

-- Helpers ----------------------------------------------------------------------------------

-- The policy in force for a human decision, compared with the server's effective policy for the
-- item's language and exact content type: the same policy ID and declared version, and the
-- effective mode (after any reversion). A type with no policy there is refused.
create or replace function public.content_policy_check(policy jsonb, lang text, ctype text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.approval_policy_state;
begin
  if jsonb_typeof(policy) <> 'object' or coalesce(policy ->> 'policyId', '') = ''
    or jsonb_typeof(policy -> 'policyVersion') <> 'number'
    or (policy ->> 'policyVersion')::numeric < 1
    or (policy ->> 'policyVersion')::numeric <> floor((policy ->> 'policyVersion')::numeric)
    or coalesce(policy ->> 'mode', '') not in ('human', 'shadow', 'auto_with_audit') then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into s from public.approval_policy_state p
    where p.language_code = lang and p.content_type = ctype;
  if not found or s.policy_id <> policy ->> 'policyId'
    or s.declared_version <> (policy ->> 'policyVersion')::integer
    or s.effective_mode <> policy ->> 'mode' then
    perform public.sync_fail('POLICY_MISMATCH');
  end if;
  return jsonb_build_object('policyId', s.policy_id, 'policyVersion', s.declared_version,
    'contentType', ctype, 'mode', s.effective_mode);
end
$$;

-- A reproducible draw in [0, 1) from a seed and the item.
create function public.content_audit_draw(seed text, item text, ver integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select (('x' || substr(md5(seed || ':' || item || ':' || ver::text), 1, 8))::bit(32)::bigint)::numeric
    / 4294967296
$$;

-- The automated verdict under a threshold: no non-informational check failed or errored, and the
-- score at or above the threshold (content-schema `automatedVerdict`).
create function public.content_automated_verdict(validation jsonb, threshold numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when (validation ->> 'score')::numeric >= threshold
    and not exists (select 1 from jsonb_array_elements(validation -> 'checks') c
      where coalesce((c ->> 'informational')::boolean, false) = false
        and c ->> 'verdict' in ('fail', 'error'))
    then 'approve' else 'review' end
$$;

-- Functions --------------------------------------------------------------------------------

-- auto_checked → approved by the effective policy, only under `auto_with_audit` and an `approve`
-- verdict under that version's threshold. Samples the item into the audit queue at `audit_rate`
-- with a seeded, recorded draw. Returns {approved, sampled, draw}.
create function public.content_auto_approve(item_id text, version integer, seed text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
  s public.approval_policy_state;
  pol jsonb;
  d numeric;
  sampled boolean;
begin
  perform public.content_require_admin();
  if coalesce(seed, '') = '' then perform public.sync_fail('VALIDATION'); end if;
  select * into c from public.content_items i
    where i.item_id = content_auto_approve.item_id and i.version = content_auto_approve.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if c.approval_status <> 'auto_checked' then perform public.sync_fail('CONFLICT'); end if;
  select * into s from public.approval_policy_state p
    where p.language_code = c.language_code and p.content_type = c.content_type;
  if not found or s.effective_mode <> 'auto_with_audit'
    or c.approval -> 'validation' is null
    or public.content_automated_verdict(c.approval -> 'validation', s.threshold) <> 'approve' then
    perform public.sync_fail('FORBIDDEN');
  end if;

  pol := jsonb_build_object('policyId', s.policy_id, 'policyVersion', s.declared_version,
    'contentType', c.content_type, 'mode', 'auto_with_audit');
  update public.content_items i set approval_status = 'approved',
      approval = c.approval || jsonb_build_object('status', 'approved',
        'approver', jsonb_build_object('kind', 'automated', 'policyId', s.policy_id,
          'policyVersion', s.declared_version),
        'policy', pol,
        'approvedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
      updated_at = now()
    where i.item_id = c.item_id and i.version = c.version;
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, policy_id, policy_version, policy_mode, validation,
    automated_verdict, content_type, event_kind)
  values (c.item_id, c.version, 'auto_checked', 'approved', 'automated',
    s.policy_id || '@' || s.declared_version, 'admin', s.policy_id, s.declared_version,
    'auto_with_audit', c.approval -> 'validation', 'approve', c.content_type, 'transition');

  d := public.content_audit_draw(seed, c.item_id, c.version);
  sampled := d < s.audit_rate;
  if sampled then
    insert into public.content_audit_queue (item_id, version, language_code, content_type,
      policy_id, policy_version, seed, draw)
    values (c.item_id, c.version, c.language_code, c.content_type, s.policy_id,
      s.declared_version, seed, d);
  end if;
  return jsonb_build_object('approved', true, 'sampled', sampled, 'draw', d);
end
$$;

-- A reviewer for the item's language confirms or rejects a sampled automated approval. Records
-- agreement, then recomputes agreement over the policy's `auditWindow` (audits since the policy
-- last changed); below the bar it reverts the type to `shadow` in the same transaction and appends
-- an `autoRevert` change. Approved items stay approved. Returns {agreement, sample, reverted}.
create function public.content_audit_decision(item_id text, version integer, decision text,
  note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.content_audit_queue;
  r public.content_reviewers;
  s public.approval_policy_state;
  win integer;
  agree numeric;
  n integer;
  reverted boolean := false;
begin
  if public.auth_role() not in ('reviewer', 'admin') then perform public.sync_fail('FORBIDDEN'); end if;
  select * into r from public.content_reviewers x where x.user_id = auth.uid() and x.active;
  if not found then perform public.sync_fail('FORBIDDEN'); end if;
  if decision not in ('confirm', 'reject')
    or (decision = 'reject' and coalesce(btrim(note), '') = '') then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into q from public.content_audit_queue a
    where a.item_id = content_audit_decision.item_id and a.version = content_audit_decision.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if not q.language_code = any (r.language_codes) then perform public.sync_fail('FORBIDDEN'); end if;
  if q.decision is not null then perform public.sync_fail('CONFLICT'); end if;

  update public.content_audit_queue a set decision = content_audit_decision.decision,
      decided_at = now(), assigned_to = r.user_id, note = nullif(btrim(content_audit_decision.note), '')
    where a.item_id = q.item_id and a.version = q.version;
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, policy_id, policy_version, policy_mode,
    automated_verdict, human_decision, agreed, content_type, event_kind, note)
  values (q.item_id, q.version, 'approved', 'approved', 'human', r.reviewer_id,
    public.auth_role(), q.policy_id, q.policy_version, 'auto_with_audit', 'approve',
    case decision when 'confirm' then 'approve' else 'requestChanges' end,
    decision = 'confirm', q.content_type, 'audit', nullif(btrim(note), ''));

  select * into s from public.approval_policy_state p
    where p.language_code = q.language_code and p.content_type = q.content_type for update;
  win := coalesce((s.bar ->> 'auditWindow')::integer, 100);
  select count(*), avg(case when e.agreed then 1 else 0 end) into n, agree
    from (select ev.agreed from public.content_review_events ev
      where ev.event_kind = 'audit' and ev.content_type = q.content_type
        and ev.policy_id = s.policy_id and ev.policy_version = s.declared_version
        and exists (select 1 from public.content_items i where i.item_id = ev.item_id
          and i.version = ev.version and i.language_code = q.language_code)
        and ev.at >= coalesce(s.reverted_at, '-infinity'::timestamptz)
      order by ev.id desc limit win) e;
  if s.effective_mode = 'auto_with_audit'
    and agree < coalesce((s.bar ->> 'minAgreement')::numeric, 1) then
    update public.approval_policy_state p set effective_mode = 'shadow', reverted_at = now(),
        updated_at = now()
      where p.language_code = s.language_code and p.content_type = s.content_type;
    insert into public.approval_policy_changes (id, language_code, content_type, policy_version,
      from_mode, to_mode, reason, rationale, evidence)
    values ('autoRevert-' || gen_random_uuid()::text, s.language_code, s.content_type,
      s.declared_version, 'auto_with_audit', 'shadow', 'autoRevert',
      'agreement over the audit window fell below the bar',
      jsonb_build_object('agreement', agree, 'sampleSize', n, 'auditWindow', win));
    reverted := true;
  end if;
  return jsonb_build_object('agreement', agree, 'sample', n, 'reverted', reverted);
end
$$;

-- Agreement per language, content type and check over a window, from content_review_events
-- (FR-062). With `threshold`, each automated verdict is recomputed from its recorded validation
-- under that threshold, so the evidence is about the exact rule auto_with_audit would enable.
-- Stored, so its `reportId` can be cited as evidence. Reviewers may report on their own languages.
-- Returns the evidence shape (contracts/language-bundle.md: reportId, window, threshold,
-- sampleSize, agreement, falseApproveRate, perCheck) for the content type (or all types), plus
-- `rows` per exact content type and check with the confusion matrix.
create function public.content_agreement_report(language_code text, content_type text default null,
  threshold numeric default null, window_from timestamptz default null,
  window_to timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lang text := content_agreement_report.language_code;
  ctype text := content_agreement_report.content_type;
  wfrom timestamptz := coalesce(window_from, 'epoch'::timestamptz);
  wto timestamptz := coalesce(window_to, now());
  thr numeric;
  rows_ jsonb;
  top jsonb;
  per_check jsonb;
  rid uuid := gen_random_uuid();
  result jsonb;
  iso text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  if public.auth_role() = 'reviewer' then
    if not lang = any (public.content_reviewer_languages()) then
      perform public.sync_fail('FORBIDDEN');
    end if;
  elsif public.auth_role() <> 'admin' then
    perform public.sync_fail('FORBIDDEN');
  end if;
  if coalesce(lang, '') = '' or wfrom > wto
    or (threshold is not null and threshold not between 0 and 1) then
    perform public.sync_fail('VALIDATION');
  end if;
  thr := coalesce(threshold, (select p.threshold from public.approval_policy_state p
    where p.language_code = lang and p.content_type = ctype), 0.9);

  create temp table if not exists pg_temp.agreement_rows (
    content_type text, check_id text, auto_ok boolean, human_ok boolean) on commit drop;
  truncate pg_temp.agreement_rows;
  insert into pg_temp.agreement_rows
  with ev as (
    select e.content_type, e.human_decision, e.validation,
      case when threshold is not null and e.validation is not null
        then public.content_automated_verdict(e.validation, threshold)
        else e.automated_verdict end as verdict
    from public.content_review_events e
    join public.content_items i on i.item_id = e.item_id and i.version = e.version
    where i.language_code = lang and e.agreed is not null
      and (ctype is null or e.content_type = ctype)
      and e.at >= wfrom and e.at <= wto
  )
  select ev.content_type, null::text, ev.verdict = 'approve', ev.human_decision = 'approve' from ev
  union all
  select ev.content_type, c ->> 'checkId', c ->> 'verdict' in ('pass', 'flag'),
    ev.human_decision = 'approve'
  from ev, jsonb_array_elements(coalesce(ev.validation -> 'checks', '[]'::jsonb)) c;

  -- Rows per exact content type and check.
  select coalesce(jsonb_agg(jsonb_build_object('languageCode', lang, 'contentType', a.content_type,
      'checkId', a.check_id, 'sampleSize', a.n,
      'agreement', round((a.aa + a.rr)::numeric / a.n, 4),
      'falseApproveRate', case when a.aa + a.ar = 0 then 0 else round(a.ar::numeric / (a.aa + a.ar), 4) end,
      'confusion', jsonb_build_object('autoApproveHumanApprove', a.aa,
        'autoApproveHumanReject', a.ar, 'autoReviewHumanApprove', a.ra,
        'autoReviewHumanReject', a.rr))
      order by a.content_type, a.check_id nulls first), '[]'::jsonb)
    into rows_
    from (select r.content_type, r.check_id, count(*) as n,
        count(*) filter (where r.auto_ok and r.human_ok) as aa,
        count(*) filter (where r.auto_ok and not r.human_ok) as ar,
        count(*) filter (where not r.auto_ok and r.human_ok) as ra,
        count(*) filter (where not r.auto_ok and not r.human_ok) as rr
      from pg_temp.agreement_rows r group by r.content_type, r.check_id) a;

  -- The evidence figures, over every decision in scope (one exact type when given).
  select jsonb_build_object('sampleSize', count(*),
      'agreement', coalesce(round(avg(case when r.auto_ok = r.human_ok then 1 else 0 end), 4), 0),
      'falseApproveRate', coalesce(round(
        (count(*) filter (where r.auto_ok and not r.human_ok))::numeric
        / nullif(count(*) filter (where r.auto_ok), 0), 4), 0))
    into top from pg_temp.agreement_rows r where r.check_id is null;
  select coalesce(jsonb_object_agg(x.check_id, jsonb_build_object('sampleSize', x.n,
      'agreement', round(x.agree::numeric / x.n, 4))), '{}'::jsonb)
    into per_check
    from (select r.check_id, count(*) as n,
        count(*) filter (where r.auto_ok = r.human_ok) as agree
      from pg_temp.agreement_rows r where r.check_id is not null group by r.check_id) x;

  result := jsonb_build_object('reportId', rid::text,
      'window', jsonb_build_object('from', to_char(wfrom at time zone 'utc', iso),
        'to', to_char(wto at time zone 'utc', iso)),
      'threshold', thr) || top || jsonb_build_object('perCheck', per_check, 'rows', rows_);
  insert into public.content_agreement_reports (report_id, language_code, content_type, threshold,
    window_from, window_to, report)
  values (rid, lang, ctype, thr, wfrom, wto, result);
  return result;
end
$$;

-- Declared and effective policy per content type, for one language or (null) every language the
-- caller may read (RLS applies).
create function public.content_policy_state(language_code text default null)
returns setof public.approval_policy_state
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.approval_policy_state p
    where content_policy_state.language_code is null
      or p.language_code = content_policy_state.language_code
    order by p.language_code, p.content_type
$$;

-- Publishes a declared policy version from a bundle: `policy` is its approval-policy.json and
-- `changes` its change-log entries for this version (contracts/language-bundle.md: changeId,
-- contentType, from, to, entry, reason, rationale, evidence). Admin only, from the maintainer's
-- session. A move to `auto_with_audit` is refused (EVIDENCE_INSUFFICIENT) unless its evidence cites
-- a stored report for the same language and exact content type, produced after any reversion,
-- measured under the same threshold, and meeting the bar. Returns {publishedVersion}.
create function public.policy_publish(language_code text, policy jsonb, changes jsonb)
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
      from_mode, to_mode, reason, rationale, evidence)
    values (ch ->> 'changeId', lang, ch ->> 'contentType', ver, ch ->> 'from', ch ->> 'to',
      ch ->> 'reason', ch ->> 'rationale', ch -> 'evidence')
    on conflict (id) do nothing;
  end loop;
  return jsonb_build_object('publishedVersion', ver);
end
$$;

revoke execute on function public.content_auto_approve(text, integer, text),
  public.content_audit_decision(text, integer, text, text),
  public.content_agreement_report(text, text, numeric, timestamptz, timestamptz),
  public.content_policy_state(text), public.policy_publish(text, jsonb, jsonb),
  public.content_audit_draw(text, text, integer),
  public.content_automated_verdict(jsonb, numeric) from public, anon;
grant execute on function public.content_auto_approve(text, integer, text),
  public.content_audit_decision(text, integer, text, text),
  public.content_agreement_report(text, text, numeric, timestamptz, timestamptz),
  public.content_policy_state(text), public.policy_publish(text, jsonb, jsonb) to authenticated;

-- The policy-drift job (T189; contracts/language-bundle.md "Publishing and drift detection") ----

-- Consecutive failures to read main, so three in a row open an issue. Service role only.
create table public.policy_drift_status (
  id integer primary key check (id = 1),
  consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
  last_run_at timestamptz not null default now()
);
alter table public.policy_drift_status enable row level security;

-- Calls the policy-drift Edge Function through pg_net. Its URL and the key to call it with are
-- Vault secrets `policy_drift_url` and `policy_drift_key` (docs/dev/policy-drift.md). Without them,
-- or without pg_net or Vault (a local stack), it does nothing. pg_net sends the request after the
-- calling transaction commits.
create function public.policy_drift_invoke()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text;
  key text;
begin
  begin
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1'
      into url using 'policy_drift_url';
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1'
      into key using 'policy_drift_key';
    if url is null or key is null then return; end if;
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using url, '{}'::jsonb,
        jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json');
  exception when others then
    raise notice 'policy_drift_invoke skipped: %', sqlerrm;
  end;
end
$$;
revoke execute on function public.policy_drift_invoke() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net is not available here: %', sqlerrm;
end
$$;

-- Daily, after the sync prune (0003).
select cron.schedule('policy-drift-daily', '37 3 * * *', 'select public.policy_drift_invoke()');

-- The reversion transaction triggers the job at once: wrap content_audit_decision's reversion.
create function public.approval_policy_changes_after_revert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reason = 'autoRevert' then perform public.policy_drift_invoke(); end if;
  return new;
end
$$;
create trigger approval_policy_changes_after_revert
  after insert on public.approval_policy_changes
  for each row execute function public.approval_policy_changes_after_revert();
