-- Integrity checks and quality checks are two kinds (decided by the maintainer, 2026-12-29).
--
--   integrity  the record's shape, its required fields, its file, fingerprint and size. A failure is
--              a fault of the system: the item is held back and reported (`content_item_faults`),
--              is never offered for a decision, and never counts as agreement or disagreement.
--   quality    marks and spelling, plan form, taught words, tones, respect forms, audio clarity.
--              What a reviewer agrees or disagrees with; agreement figures count only these.
--
--   content_check_kind        a check result's kind (content-schema `checkKindOf`)
--   content_item_faults       open and resolved faults; an open one refuses every decision
--   content_event_annotations append-only notes on decisions a fault distorted: the events are
--                             never edited, and the server accepts one only where the event's own
--                             recorded checks show a fault
--   content_shadow_checks     results of checks measured in Shadow Mode, kept beside the item so
--                             they change nothing and are not shown before a decision
--   content_agreement_report  (from 0009) quality checks only, with what was excluded and why

create function public.content_check_kind(c jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when c ->> 'checkId' in ('nfc', 'schema', 'media', 'sentence-tiles')
    or c ->> 'kind' = 'integrity' then 'integrity' else 'quality' end
$$;

-- The integrity checks of a validation that did not pass.
create function public.content_faulty_checks(validation jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(c), '[]'::jsonb)
  from jsonb_array_elements(coalesce(validation -> 'checks', '[]'::jsonb)) c
  where public.content_check_kind(c) = 'integrity' and c ->> 'verdict' <> 'pass'
$$;

create table public.content_item_faults (
  id bigint generated always as identity primary key,
  item_id text not null,
  version integer not null,
  language_code text not null,
  checks jsonb not null,
  reported_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (item_id, version) references public.content_items (item_id, version)
);
create unique index content_item_faults_open on public.content_item_faults (item_id, version)
  where resolved_at is null;
alter table public.content_item_faults enable row level security;

create table public.content_event_annotations (
  event_id bigint primary key references public.content_review_events (id),
  language_code text not null,
  kind text not null default 'systemFault' check (kind = 'systemFault'),
  reason text not null check (btrim(reason) <> '' and length(reason) <= 1000),
  actor_id text not null,
  at timestamptz not null default now()
);
alter table public.content_event_annotations enable row level security;

create table public.content_shadow_checks (
  id bigint generated always as identity primary key,
  item_id text not null,
  version integer not null,
  language_code text not null,
  check_id text not null,
  verdict text not null check (verdict in ('pass', 'flag', 'fail', 'error')),
  result jsonb not null,
  provenance jsonb not null,
  at timestamptz not null default now(),
  foreign key (item_id, version) references public.content_items (item_id, version)
);
create index content_shadow_checks_item on public.content_shadow_checks (item_id, version, check_id);
alter table public.content_shadow_checks enable row level security;

create function public.content_rows_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name;
end
$$;
create trigger content_event_annotations_append_only
  before update or delete on public.content_event_annotations
  for each row execute function public.content_rows_append_only();
create trigger content_shadow_checks_append_only
  before update or delete on public.content_shadow_checks
  for each row execute function public.content_rows_append_only();

grant select on public.content_item_faults, public.content_event_annotations,
  public.content_shadow_checks to authenticated;
create policy content_item_faults_select on public.content_item_faults
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));
create policy content_event_annotations_select on public.content_event_annotations
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));
create policy content_shadow_checks_select on public.content_shadow_checks
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));

-- Opens, refreshes or resolves the item version's fault from a new check result. True while the
-- item is faulty.
create function public.content_note_faults(item text, ver integer, validation jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  bad jsonb := public.content_faulty_checks(validation);
begin
  if bad = '[]'::jsonb then
    update public.content_item_faults f set resolved_at = now()
      where f.item_id = item and f.version = ver and f.resolved_at is null;
    return false;
  end if;
  insert into public.content_item_faults as f (item_id, version, language_code, checks)
    select i.item_id, i.version, i.language_code, bad from public.content_items i
      where i.item_id = item and i.version = ver
    on conflict (item_id, version) where resolved_at is null do update set checks = excluded.checks;
  return true;
end
$$;

-- Whichever function moves an item on, an open fault refuses it: review, approval by a person or
-- by the policy, and a request for changes.
create function public.content_items_refuse_faulty()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.content_item_faults f where f.item_id = new.item_id
      and f.version = new.version and f.resolved_at is null) then
    perform public.sync_fail('SYSTEM_FAULT');
  end if;
  return new;
end
$$;
create trigger content_items_refuse_faulty
  before update of approval_status on public.content_items
  for each row when (new.approval_status is distinct from old.approval_status
    and new.approval_status in ('in_review', 'approved', 'changes_requested'))
  execute function public.content_items_refuse_faulty();

-- As 0007, but a faulty item is held back.
create or replace function public.content_record_checks(item_id text, version integer, validation jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
begin
  perform public.content_require_admin();
  if not public.content_validation_ok(validation, item_id, version) then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into c from public.content_items i
    where i.item_id = content_record_checks.item_id and i.version = content_record_checks.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if c.approval_status <> 'drafted' then perform public.sync_fail('CONFLICT'); end if;
  if public.content_note_faults(item_id, version, validation) then
    -- Held back: it stays drafted, with an open fault, until a later check finds it sound.
    insert into public.content_review_events (item_id, version, from_status, to_status,
      actor_kind, actor_id, actor_role, validation, automated_verdict, content_type, event_kind)
    values (c.item_id, c.version, 'drafted', 'drafted', 'automated',
      'checks:' || (validation ->> 'runId'), 'admin', validation, 'review', c.content_type,
      'validation');
    return;
  end if;
  update public.content_items i set approval_status = 'auto_checked',
      approval = c.approval || jsonb_build_object('status', 'auto_checked',
        'validation', validation),
      updated_at = now()
    where i.item_id = c.item_id and i.version = c.version;
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, validation, automated_verdict, content_type, event_kind)
  values (c.item_id, c.version, 'drafted', 'auto_checked', 'automated',
    'checks:' || (validation ->> 'runId'), 'admin', validation, validation ->> 'verdict',
    c.content_type, 'validation');
end
$$;

-- As 0015, and it opens or resolves the item's fault.
create or replace function public.content_record_recheck(item_id text, version integer, validation jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
begin
  perform public.content_require_admin();
  if not public.content_validation_ok(validation, item_id, version) then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into c from public.content_items i
    where i.item_id = content_record_recheck.item_id
      and i.version = content_record_recheck.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if c.approval_status not in ('auto_checked', 'in_review') then
    perform public.sync_fail('CONFLICT');
  end if;
  perform public.content_note_faults(item_id, version, validation);
  update public.content_items i
    set approval = c.approval || jsonb_build_object('validation', validation), updated_at = now()
    where i.item_id = c.item_id and i.version = c.version;
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, validation, automated_verdict, content_type, event_kind)
  values (c.item_id, c.version, c.approval_status, c.approval_status, 'automated',
    'checks:' || (validation ->> 'runId'), 'admin', validation, validation ->> 'verdict',
    c.content_type, 'validation');
end
$$;

-- Marks decisions as made while a system fault distorted the checks. Refused (VALIDATION) for any
-- event whose own recorded checks show no fault, so a real disagreement can never be left out.
-- Returns how many were newly annotated.
create function public.content_annotate_events(event_ids bigint[], reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.content_require_admin();
  if event_ids is null or cardinality(event_ids) not between 1 and 1000
    or coalesce(btrim(reason), '') = '' or length(reason) > 1000
    or exists (select 1 from unnest(event_ids) x (id)
      where not exists (select 1 from public.content_review_events e where e.id = x.id
        and e.agreed is not null
        and public.content_faulty_checks(e.validation) <> '[]'::jsonb)) then
    perform public.sync_fail('VALIDATION');
  end if;
  insert into public.content_event_annotations (event_id, language_code, reason, actor_id)
    select e.id, i.language_code, btrim(content_annotate_events.reason), public.content_admin_actor()
      from public.content_review_events e
      join public.content_items i on i.item_id = e.item_id and i.version = e.version
      where e.id = any (event_ids)
    on conflict (event_id) do nothing;
  get diagnostics n = row_count;
  return n;
end
$$;

-- Records one Shadow Mode result for an item version, whatever its status. It changes nothing
-- about the item. `result` is a check result; `provenance` says what made it (model, prompt
-- version, cost).
create function public.content_record_shadow(item_id text, version integer, result jsonb,
  provenance jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  lang text;
begin
  perform public.content_require_admin();
  if jsonb_typeof(result) is distinct from 'object' or coalesce(result ->> 'checkId', '') = ''
    or coalesce(result ->> 'adapter', '') = '' or coalesce(result ->> 'adapterVersion', '') = ''
    or coalesce(result ->> 'verdict', '') not in ('pass', 'flag', 'fail', 'error')
    or jsonb_typeof(result -> 'score') is distinct from 'number'
    or jsonb_typeof(provenance) is distinct from 'object'
    or public.content_check_kind(result) <> 'quality' then
    perform public.sync_fail('VALIDATION');
  end if;
  select i.language_code into lang from public.content_items i
    where i.item_id = content_record_shadow.item_id and i.version = content_record_shadow.version;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  insert into public.content_shadow_checks (item_id, version, language_code, check_id, verdict,
    result, provenance)
  values (content_record_shadow.item_id, content_record_shadow.version, lang,
    result ->> 'checkId', result ->> 'verdict', result, content_record_shadow.provenance);
end
$$;

-- As 0009, but over quality checks and undistorted decisions only. `excluded` lists every decision
-- left out: `systemFault` (an integrity check had failed, or the event is annotated),
-- `anotherTake` (a clip not chosen among takes: no verdict on it), `checkError` (a quality check
-- could not run). Shadow checks are measured on the version that was decided.
create or replace function public.content_agreement_report(language_code text, content_type text default null,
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
  excluded jsonb;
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

  -- Every decision in scope, with the reason it is left out of the figures, if any.
  create temp table if not exists pg_temp.agreement_events (
    id bigint, item_id text, version integer, at timestamptz, content_type text, validation jsonb,
    auto_ok boolean, human_ok boolean, reason text, note text) on commit drop;
  truncate pg_temp.agreement_events;
  insert into pg_temp.agreement_events
  select e.id, e.item_id, e.version, e.at, e.content_type, e.validation,
    (case when threshold is not null and e.validation is not null
      then public.content_automated_verdict(e.validation, threshold)
      else e.automated_verdict end) = 'approve',
    e.human_decision = 'approve',
    case
      when n.event_id is not null or public.content_faulty_checks(e.validation) <> '[]'::jsonb
        then 'systemFault'
      when e.note = 'another take chosen' then 'anotherTake'
      when exists (select 1 from jsonb_array_elements(e.validation -> 'checks') c
        where c ->> 'verdict' = 'error') then 'checkError'
    end,
    n.reason
  from public.content_review_events e
  join public.content_items i on i.item_id = e.item_id and i.version = e.version
  left join public.content_event_annotations n on n.event_id = e.id
  where i.language_code = lang and e.agreed is not null
    and (ctype is null or e.content_type = ctype)
    and e.at >= wfrom and e.at <= wto;

  create temp table if not exists pg_temp.agreement_rows (
    content_type text, check_id text, auto_ok boolean, human_ok boolean) on commit drop;
  truncate pg_temp.agreement_rows;
  insert into pg_temp.agreement_rows
  select ev.content_type, null::text, ev.auto_ok, ev.human_ok
    from pg_temp.agreement_events ev where ev.reason is null
  union all
  select ev.content_type, c ->> 'checkId', c ->> 'verdict' in ('pass', 'flag'), ev.human_ok
    from pg_temp.agreement_events ev,
      jsonb_array_elements(coalesce(ev.validation -> 'checks', '[]'::jsonb)) c
    where ev.reason is null and public.content_check_kind(c) = 'quality'
  union all
  -- The latest shadow result of each check on the version that was decided.
  select ev.content_type, s.check_id, s.verdict in ('pass', 'flag'), ev.human_ok
    from pg_temp.agreement_events ev
    join lateral (select distinct on (x.check_id) x.check_id, x.verdict
      from public.content_shadow_checks x
      where x.item_id = ev.item_id and x.version = ev.version
      order by x.check_id, x.id desc) s on s.verdict <> 'error'
    where ev.reason is null;

  select jsonb_build_object('total', count(*),
      'reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', g.reason, 'count', g.n)
          order by g.reason) from (select v.reason, count(*) as n from pg_temp.agreement_events v
          where v.reason is not null group by v.reason) g), '[]'::jsonb),
      'decisions', coalesce(jsonb_agg(jsonb_build_object('eventId', v.id, 'itemId', v.item_id,
          'version', v.version, 'contentType', v.content_type, 'at', to_char(v.at at time zone 'utc', iso),
          'reason', v.reason, 'note', v.note, 'checkIds', (select coalesce(jsonb_agg(c ->> 'checkId'), '[]'::jsonb)
            from jsonb_array_elements(coalesce(v.validation -> 'checks', '[]'::jsonb)) c
            where c ->> 'verdict' = 'error'
              or (public.content_check_kind(c) = 'integrity' and c ->> 'verdict' <> 'pass')))
        order by v.id), '[]'::jsonb))
    into excluded from pg_temp.agreement_events v where v.reason is not null;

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
      'threshold', thr) || top || jsonb_build_object('perCheck', per_check, 'rows', rows_,
      'excluded', excluded);
  insert into public.content_agreement_reports (report_id, language_code, content_type, threshold,
    window_from, window_to, report)
  values (rid, lang, ctype, thr, wfrom, wto, result);
  return result;
end
$$;

revoke execute on function public.content_check_kind(jsonb), public.content_faulty_checks(jsonb),
  public.content_note_faults(text, integer, jsonb), public.content_items_refuse_faulty(),
  public.content_rows_append_only(), public.content_annotate_events(bigint[], text),
  public.content_record_shadow(text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.content_check_kind(jsonb),
  public.content_annotate_events(bigint[], text),
  public.content_record_shadow(text, integer, jsonb, jsonb) to authenticated;
