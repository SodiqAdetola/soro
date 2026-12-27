-- 0012_problem_reports: problem reports from learners (T279; FR-098, SC-035;
-- contracts/backend-api.md "Problem reports and error rates"; data-model.md
-- `content_problem_reports`). A report holds only what the learner was shown it would send. Nothing
-- links it to a sender: no identity, device or HLC column, no per-identity quota, and its ID is a
-- UUIDv4, which encodes no time. Only the date of receipt is kept. Rate limits are keyed to no
-- one: 100 open reports for one exercise, 2,000 reports a day in all. Reviewers see their own
-- languages; learners read nothing. Deleted 13 months after receipt.
create table public.content_problem_reports (
  report_id uuid primary key
    check (report_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  language_code text not null,
  course_id text not null,
  lesson_id text not null,
  pack_version integer not null check (pack_version >= 1),
  exercise_id text not null,
  item_ids text[] not null default '{}',
  reason text not null
    check (reason in ('wrongAccepted', 'correctRejected', 'audioWrong', 'other')),
  -- NFC, at most 200 Unicode code points as char_length counts them (FR-098).
  typed_answer text
    check (typed_answer is null
      or (typed_answer = normalize(typed_answer, NFC) and char_length(typed_answer) <= 200)),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_by text,
  resolution text check (resolution in ('corrected', 'withdrawn', 'noAction')),
  resolution_note text,
  at date not null default current_date
);
create index content_problem_reports_open on public.content_problem_reports (exercise_id)
  where status = 'open';
create index content_problem_reports_at on public.content_problem_reports (at);

alter table public.content_problem_reports enable row level security;
grant select on public.content_problem_reports to authenticated;
create policy content_problem_reports_select_admin on public.content_problem_reports
  for select to authenticated using ((select public.auth_role()) = 'admin');
create policy content_problem_reports_select_reviewer on public.content_problem_reports
  for select to authenticated using ((select public.auth_role()) = 'reviewer'
    and language_code = any (public.content_reviewer_languages()));

-- report_problem: exactly these fields, idempotent on reportId. The caller's identity is used
-- for nothing: not stored, not counted, not logged.
create function public.report_problem(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  fields constant text[] := array['reportId', 'languageCode', 'courseId', 'lessonId',
    'packVersion', 'exerciseId', 'itemIds', 'reason', 'typedAnswer'];
  rid uuid;
  answer text;
begin
  if auth.uid() is null then perform public.sync_fail('FORBIDDEN'); end if;
  if jsonb_typeof(p) <> 'object'
    or (select array_agg(k order by k) from jsonb_object_keys(p) k)
      <> (select array_agg(f order by f) from unnest(fields) f)
    or jsonb_typeof(p -> 'reportId') <> 'string'
    or not (p ->> 'reportId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or jsonb_typeof(p -> 'itemIds') <> 'array'
    or jsonb_typeof(p -> 'packVersion') <> 'number'
    or jsonb_typeof(p -> 'reason') <> 'string'
    or not (p ->> 'reason') in ('wrongAccepted', 'correctRejected', 'audioWrong', 'other')
    or jsonb_typeof(p -> 'exerciseId') <> 'string'
    or jsonb_typeof(p -> 'typedAnswer') not in ('string', 'null')
  then
    perform public.sync_fail('VALIDATION');
  end if;
  rid := (p ->> 'reportId')::uuid;
  answer := p ->> 'typedAnswer';
  if answer is not null
    and (answer <> normalize(answer, NFC) or char_length(answer) > 200) then
    perform public.sync_fail('VALIDATION');
  end if;
  if exists (select 1 from public.content_problem_reports where report_id = rid) then
    return jsonb_build_object('accepted', true);
  end if;
  if (select count(*) from public.content_problem_reports
        where exercise_id = p ->> 'exerciseId' and status = 'open') >= 100
    or (select count(*) from public.content_problem_reports where at = current_date) >= 2000
  then
    perform public.sync_fail('RATE_LIMITED');
  end if;
  insert into public.content_problem_reports (report_id, language_code, course_id, lesson_id,
    pack_version, exercise_id, item_ids, reason, typed_answer)
  values (rid, p ->> 'languageCode', p ->> 'courseId', p ->> 'lessonId',
    (p ->> 'packVersion')::int, p ->> 'exerciseId',
    array(select jsonb_array_elements_text(p -> 'itemIds')), p ->> 'reason', answer)
  on conflict (report_id) do nothing;
  return jsonb_build_object('accepted', true);
end
$$;

-- The languages the caller may read and resolve: every language for the admin.
create function public.problem_reports_allowed(lang text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.auth_role() = 'admin'
    or (public.auth_role() = 'reviewer' and lang = any (public.content_reviewer_languages()))
$$;

-- Reports grouped by exercise, with reason counts and the typed answers sent. Nothing about a
-- learner is returned, because nothing is stored.
create function public.problem_reports_list(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.auth_role() not in ('admin', 'reviewer') then
    perform public.sync_fail('FORBIDDEN');
  end if;
  return coalesce((
    with rs as (
      select * from public.content_problem_reports r
      where r.status = coalesce(p ->> 'status', 'open')
        and (p ->> 'languageCode' is null or r.language_code = p ->> 'languageCode')
        and public.problem_reports_allowed(r.language_code)
    ),
    reasons as (
      select exercise_id, jsonb_object_agg(reason, n) as reasons
      from (select exercise_id, reason, count(*) as n from rs group by exercise_id, reason) x
      group by exercise_id
    ),
    items as (
      select exercise_id, jsonb_agg(distinct i) as item_ids
      from rs, unnest(rs.item_ids) i group by exercise_id
    ),
    groups as (
      select rs.exercise_id,
        jsonb_build_object(
          'exerciseId', rs.exercise_id,
          'languageCode', min(rs.language_code),
          'courseId', min(rs.course_id),
          'lessonId', min(rs.lesson_id),
          'answers', coalesce(jsonb_agg(jsonb_build_object('typedAnswer', rs.typed_answer,
            'reason', rs.reason)) filter (where rs.typed_answer is not null), '[]'::jsonb),
          'reportIds', jsonb_agg(rs.report_id order by rs.report_id),
          'first', min(rs.at),
          'last', max(rs.at)) as g
      from rs group by rs.exercise_id
    )
    select jsonb_agg(groups.g || jsonb_build_object('reasons', reasons.reasons,
        'itemIds', coalesce(items.item_ids, '[]'::jsonb)) order by groups.exercise_id)
    from groups join reasons using (exercise_id) left join items using (exercise_id)
  ), '[]'::jsonb);
end
$$;

-- Resolves reports. Corrections themselves go through content_correct / content_withdraw.
create function public.problem_reports_resolve(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  n integer;
  who text;
begin
  if public.auth_role() not in ('admin', 'reviewer') then
    perform public.sync_fail('FORBIDDEN');
  end if;
  if coalesce(p ->> 'resolution', '') not in ('corrected', 'withdrawn', 'noAction')
    or coalesce(jsonb_typeof(p -> 'reportIds'), '') <> 'array' then
    perform public.sync_fail('VALIDATION');
  end if;
  ids := array(select (jsonb_array_elements_text(p -> 'reportIds'))::uuid);
  if exists (select 1 from public.content_problem_reports
      where report_id = any (ids) and not public.problem_reports_allowed(language_code)) then
    perform public.sync_fail('FORBIDDEN');
  end if;
  who := coalesce((select reviewer_id from public.content_reviewers where user_id = auth.uid()),
    'admin');
  update public.content_problem_reports
    set status = 'resolved', resolved_by = who, resolution = p ->> 'resolution',
      resolution_note = nullif(p ->> 'note', '')
    where report_id = any (ids) and exercise_id = p ->> 'exerciseId' and status = 'open';
  get diagnostics n = row_count;
  return jsonb_build_object('resolved', n);
end
$$;

-- Retention: 13 months after receipt (FR-098; Assumptions).
create function public.problem_reports_prune()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.content_problem_reports where at < current_date - interval '13 months'
$$;
select cron.schedule('problem-reports-prune', '47 3 * * *', 'select public.problem_reports_prune()');

revoke all on function public.report_problem(jsonb), public.problem_reports_list(jsonb),
  public.problem_reports_resolve(jsonb), public.problem_reports_allowed(text),
  public.problem_reports_prune() from public, anon;
grant execute on function public.report_problem(jsonb), public.problem_reports_list(jsonb),
  public.problem_reports_resolve(jsonb), public.problem_reports_allowed(text) to authenticated;
