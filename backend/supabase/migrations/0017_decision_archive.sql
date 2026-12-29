-- Decisions outlive the content they were about (decided by the maintainer, 2026-12-29).
--
-- When a unit is cleared to be drafted again, its items and their review events go, but what the
-- reviewer decided, and what the checks had said, still measure the checks. Such decisions are
-- copied here first, under a label ("before Unit 1 reset"), and the agreement report counts them.
-- A row holds no content text of its own: the item's ID, the decision and the check results.
-- Rows are only ever added, by the database owner while clearing content; no API writes them.

create table public.content_decision_archive (
  event_id bigint primary key,
  label text not null check (btrim(label) <> '' and length(label) <= 200),
  item_id text not null,
  version integer not null,
  language_code text not null,
  content_type text not null,
  event_kind text not null check (event_kind in ('transition', 'audit')),
  actor_id text not null,
  policy_id text,
  policy_version integer,
  policy_mode text check (policy_mode in ('human', 'shadow', 'auto_with_audit')),
  validation jsonb,
  automated_verdict text not null check (automated_verdict in ('approve', 'review')),
  human_decision text not null check (human_decision in ('approve', 'requestChanges')),
  agreed boolean not null,
  note text,
  -- The latest shadow result of each check: [{checkId, verdict, result, provenance, at}].
  shadow_checks jsonb not null default '[]'::jsonb check (jsonb_typeof(shadow_checks) = 'array'),
  at timestamptz not null,
  archived_at timestamptz not null default now()
);
alter table public.content_decision_archive enable row level security;
create trigger content_decision_archive_append_only
  before update or delete on public.content_decision_archive
  for each row execute function public.content_rows_append_only();
revoke all on public.content_decision_archive from anon, authenticated;
grant select on public.content_decision_archive to authenticated;
create policy content_decision_archive_select on public.content_decision_archive
  for select to authenticated using ((select public.auth_role()) = 'admin'
    or ((select public.auth_role()) = 'reviewer'
      and language_code = any (public.content_reviewer_languages())));

-- As 0016, and it counts archived decisions. `archived` says how many of the counted decisions
-- are archived, by label.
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
    auto_ok boolean, human_ok boolean, reason text, note text, label text, shadow jsonb)
    on commit drop;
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
    n.reason, e.label, e.shadow
  from (
    select v.id, v.item_id, v.version, i.language_code, v.at, v.content_type, v.validation,
      v.automated_verdict, v.human_decision, v.note, null::text as label,
      -- The latest shadow result of each check on the version that was decided.
      (select jsonb_agg(jsonb_build_object('checkId', s.check_id, 'verdict', s.verdict))
        from (select distinct on (x.check_id) x.check_id, x.verdict
          from public.content_shadow_checks x
          where x.item_id = v.item_id and x.version = v.version
          order by x.check_id, x.id desc) s) as shadow
    from public.content_review_events v
    join public.content_items i on i.item_id = v.item_id and i.version = v.version
    where v.agreed is not null
    union all
    select a.event_id, a.item_id, a.version, a.language_code, a.at, a.content_type, a.validation,
      a.automated_verdict, a.human_decision, a.note, a.label, a.shadow_checks
    from public.content_decision_archive a
  ) e
  left join public.content_event_annotations n on n.event_id = e.id
  where e.language_code = lang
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
  select ev.content_type, s ->> 'checkId', s ->> 'verdict' in ('pass', 'flag'), ev.human_ok
    from pg_temp.agreement_events ev,
      jsonb_array_elements(coalesce(ev.shadow, '[]'::jsonb)) s
    where ev.reason is null and s ->> 'verdict' <> 'error';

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
      'excluded', excluded,
      'archived', (select coalesce(jsonb_agg(jsonb_build_object('label', g.label, 'count', g.n)
          order by g.label), '[]'::jsonb)
        from (select v.label, count(*) as n from pg_temp.agreement_events v
          where v.label is not null and v.reason is null group by v.label) g));
  insert into public.content_agreement_reports (report_id, language_code, content_type, threshold,
    window_from, window_to, report)
  values (rid, lang, ctype, thr, wfrom, wto, result);
  return result;
end
$$;
