-- 0007_review (T128): content review, approval, correction and withdrawal
-- (data-model.md `content_items`, `content_review_events` and "Approval state machine";
-- contracts/backend-api.md "Content review and administration"; constitution Principle IV
-- v2.0.0; FR-012, FR-013, FR-062, FR-064).
--
-- `content_items` mirrors the content files for review and audit; `approval` holds the
-- ApprovalRecord (content-schema/src/item.ts) in the same camelCase shape. Every state change goes
-- through a security-definer function that checks the caller's role, and writes one
-- `content_review_events` row (append-only). Nothing here can approve automatically: automatic
-- approval, audit and reversion arrive with 0009 (T182), which may replace
-- `content_policy_check` to compare the declared policy with the effective one.
--
-- `content_reviewers` (added by this migration; not in data-model.md §2 before 2026-11-30) maps a
-- signed-in user to their pseudonymous reviewer ID (`rev-xx-01`, docs/launch/reviewers.md) and
-- the languages they review. Only the maintainer (admin) writes it.

create table public.content_reviewers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reviewer_id text not null unique check (reviewer_id ~ '^rev-[a-z0-9-]+$'),
  language_codes text[] not null check (cardinality(language_codes) >= 1),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.content_reviewers enable row level security;

create table public.content_items (
  item_id text not null check (item_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'),
  version integer not null check (version >= 1),
  language_code text not null,
  kind text not null check (kind in ('text', 'audio', 'image')),
  -- Text, not an enum: new content types (`text.word`) need no migration.
  content_type text not null check (split_part(content_type, '.', 1) = kind),
  text text check (text is null or text is nfc normalized),
  media_path text,
  provenance jsonb not null,
  approval_status text not null check (approval_status in
    ('drafted', 'auto_checked', 'in_review', 'changes_requested', 'approved', 'withdrawn')),
  approval jsonb not null,
  withdrawn boolean not null default false,
  assigned_reviewer uuid references public.content_reviewers (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (item_id, version),
  check (approval ->> 'status' = approval_status),
  check (approval_status <> 'withdrawn' or withdrawn),
  check (kind <> 'text' or text is not null),
  check (kind = 'text' or media_path is not null)
);
alter table public.content_items enable row level security;
create index content_items_language_status on public.content_items (language_code, approval_status);

create table public.content_review_events (
  id bigint generated always as identity primary key,
  item_id text not null,
  version integer not null,
  from_status text,
  to_status text not null,
  actor_kind text not null check (actor_kind in ('human', 'automated')),
  -- A reviewer ID, `admin:<user id>` for the maintainer's pipeline actions, the validation run
  -- (`checks:<runId>`), or a policy ID and version for automated approvals.
  actor_id text not null,
  actor_role text,
  policy_id text,
  policy_version integer,
  policy_mode text check (policy_mode in ('human', 'shadow', 'auto_with_audit')),
  validation jsonb,
  automated_verdict text check (automated_verdict in ('approve', 'review')),
  human_decision text check (human_decision in ('approve', 'requestChanges')),
  agreed boolean,
  content_type text not null,
  event_kind text not null check (event_kind in ('transition', 'validation', 'audit')),
  note text,
  at timestamptz not null default now(),
  foreign key (item_id, version) references public.content_items (item_id, version),
  check ((agreed is null) = (automated_verdict is null or human_decision is null))
);
alter table public.content_review_events enable row level security;
create index content_review_events_item on public.content_review_events (item_id, version, id);
create index content_review_events_agreement
  on public.content_review_events (content_type, at) where agreed is not null;

create function public.content_review_events_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'content_review_events is append-only';
end
$$;
create trigger content_review_events_append_only
  before update or delete on public.content_review_events
  for each statement execute function public.content_review_events_append_only();

-- Read access: reviewers see their own languages, admins everything. Writes: functions only.
create function public.content_reviewer_languages()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.language_codes from public.content_reviewers r
    where r.user_id = auth.uid() and r.active), '{}')
$$;

grant select on public.content_items, public.content_review_events, public.content_reviewers
  to authenticated;
create policy content_items_select_admin on public.content_items
  for select to authenticated using ((select public.auth_role()) = 'admin');
create policy content_items_select_reviewer on public.content_items
  for select to authenticated using ((select public.auth_role()) = 'reviewer'
    and language_code = any (public.content_reviewer_languages()));
create policy content_review_events_select_admin on public.content_review_events
  for select to authenticated using ((select public.auth_role()) = 'admin');
create policy content_review_events_select_reviewer on public.content_review_events
  for select to authenticated using ((select public.auth_role()) = 'reviewer'
    and exists (select 1 from public.content_items i
      where i.item_id = content_review_events.item_id and i.version = content_review_events.version));
create policy content_reviewers_select_admin on public.content_reviewers
  for select to authenticated using ((select public.auth_role()) = 'admin');
create policy content_reviewers_select_self on public.content_reviewers
  for select to authenticated using (user_id = (select auth.uid()));

-- Helpers ----------------------------------------------------------------------------------

create function public.content_require_admin()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if public.auth_role() <> 'admin' then perform public.sync_fail('FORBIDDEN'); end if;
end
$$;

-- The actor recorded for a maintainer's pipeline action.
create function public.content_admin_actor()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.reviewer_id from public.content_reviewers r where r.user_id = auth.uid()),
    'admin:' || auth.uid()::text)
$$;

create function public.content_is_iso(v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) <> 'string'
    or v #>> '{}' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$' then
    return false;
  end if;
  perform (v #>> '{}')::timestamptz;
  return true;
exception when others then
  return false;
end
$$;

-- Provenance (data-model.md `ContentItem.provenance`; Principle IV). The full shape is checked by
-- content-schema in `tools/`; this re-checks what the review trail depends on.
create function public.content_provenance_ok(p jsonb, kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object' and public.content_is_iso(p -> 'createdAt') and case p ->> 'origin'
    when 'aiDrafted' then kind <> 'audio'
      and coalesce(p ->> 'provider', '') <> '' and coalesce(p ->> 'model', '') <> ''
      and coalesce(p ->> 'promptId', '') <> '' and coalesce(p ->> 'promptVersion', '') <> ''
    when 'humanAuthored' then kind <> 'audio' and coalesce(p ->> 'author', '') <> ''
    when 'aiSynthesized' then kind = 'audio'
      and coalesce(p ->> 'provider', '') <> '' and coalesce(p ->> 'model', '') <> ''
      and coalesce(p ->> 'voiceId', '') <> '' and coalesce(p ->> 'sourceItemId', '') <> ''
    else false
  end
$$;

-- A ValidationResult (content-schema `validationResultSchema`) for this item version.
create function public.content_validation_ok(v jsonb, item text, ver integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'object'
    and coalesce(v ->> 'runId', '') <> ''
    and v ->> 'itemId' is not distinct from item
    and v -> 'itemVersion' = to_jsonb(ver)
    and public.content_is_iso(v -> 'at')
    and jsonb_typeof(v -> 'score') = 'number' and (v ->> 'score')::numeric between 0 and 1
    and v ->> 'verdict' in ('approve', 'review')
    and jsonb_typeof(v -> 'checks') = 'array' and jsonb_array_length(v -> 'checks') >= 1
    and not exists (select 1 from jsonb_array_elements(v -> 'checks') c
      where jsonb_typeof(c) <> 'object' or coalesce(c ->> 'checkId', '') = ''
        or coalesce(c ->> 'adapter', '') = '' or coalesce(c ->> 'adapterVersion', '') = ''
        or coalesce(c ->> 'verdict', '') not in ('pass', 'flag', 'fail', 'error')
        or jsonb_typeof(c -> 'score') <> 'number')
$$;

-- The policy in force for a human decision: `{policyId, policyVersion, mode}`, as `tools/` reads
-- it from the language bundle. 0009 (T182) replaces this to also compare it with
-- `approval_policy_state`.
create function public.content_policy_check(policy jsonb, lang text, ctype text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if jsonb_typeof(policy) <> 'object' or coalesce(policy ->> 'policyId', '') = ''
    or jsonb_typeof(policy -> 'policyVersion') <> 'number'
    or (policy ->> 'policyVersion')::numeric < 1
    or (policy ->> 'policyVersion')::numeric <> floor((policy ->> 'policyVersion')::numeric)
    or coalesce(policy ->> 'mode', '') not in ('human', 'shadow', 'auto_with_audit') then
    perform public.sync_fail('VALIDATION');
  end if;
  return jsonb_build_object('policyId', policy ->> 'policyId',
    'policyVersion', (policy ->> 'policyVersion')::integer, 'contentType', ctype,
    'mode', policy ->> 'mode');
end
$$;

-- Functions --------------------------------------------------------------------------------

-- Inserts items as `drafted`, with provenance. Each item:
--   {itemId, version, languageCode, kind, contentType?, text?, mediaPath?, provenance, baseline}
-- Returns the number inserted. All or nothing.
create function public.content_submit_drafts(items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  it jsonb;
  ctype text;
  n integer := 0;
begin
  perform public.content_require_admin();
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) not between 1 and 1000 then
    perform public.sync_fail('VALIDATION');
  end if;
  for it in select * from jsonb_array_elements(items) loop
    ctype := coalesce(it ->> 'contentType', it ->> 'kind');
    if coalesce(it ->> 'itemId', '') !~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'
      or jsonb_typeof(it -> 'version') <> 'number' or (it ->> 'version')::numeric < 1
      or coalesce(it ->> 'languageCode', '') = ''
      or coalesce(it ->> 'kind', '') not in ('text', 'audio', 'image')
      or split_part(ctype, '.', 1) <> it ->> 'kind'
      or ctype !~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$'
      or coalesce(it ->> 'baseline', '') = ''
      or (it ->> 'kind' = 'text' and coalesce(it ->> 'text', '') = '')
      or (it ->> 'kind' <> 'text' and coalesce(it ->> 'mediaPath', '') = '')
      or (it ->> 'text' is not null and not (it ->> 'text') is nfc normalized)
      or not public.content_provenance_ok(it -> 'provenance', it ->> 'kind') then
      perform public.sync_fail('VALIDATION');
    end if;
    if exists (select 1 from public.content_items c
        where c.item_id = it ->> 'itemId' and c.version = (it ->> 'version')::integer) then
      perform public.sync_fail('CONFLICT');
    end if;
    insert into public.content_items (item_id, version, language_code, kind, content_type, text,
      media_path, provenance, approval_status, approval)
    values (it ->> 'itemId', (it ->> 'version')::integer, it ->> 'languageCode', it ->> 'kind',
      ctype, it ->> 'text', it ->> 'mediaPath', it -> 'provenance', 'drafted',
      jsonb_build_object('status', 'drafted', 'baseline', it ->> 'baseline'));
    insert into public.content_review_events (item_id, version, from_status, to_status,
      actor_kind, actor_id, actor_role, content_type, event_kind)
    values (it ->> 'itemId', (it ->> 'version')::integer, null, 'drafted', 'human',
      public.content_admin_actor(), 'admin', ctype, 'transition');
    n := n + 1;
  end loop;
  return n;
end
$$;

-- drafted → auto_checked. Stores the ValidationResult in the approval record and in a
-- `validation` event. It never approves, whatever the verdict.
create function public.content_record_checks(item_id text, version integer, validation jsonb)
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

-- auto_checked → in_review (or a reassignment while in review), for the latest version of each
-- item. The reviewer must review the item's language. Returns the number assigned.
create function public.content_assign_review(item_ids text[], reviewer text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.content_reviewers;
  c public.content_items;
  id text;
  n integer := 0;
begin
  perform public.content_require_admin();
  if item_ids is null or cardinality(item_ids) not between 1 and 1000 then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into r from public.content_reviewers x where x.reviewer_id = reviewer and x.active;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  foreach id in array item_ids loop
    select * into c from public.content_items i where i.item_id = id
      order by i.version desc limit 1 for update;
    if not found then perform public.sync_fail('NOT_FOUND'); end if;
    if not c.language_code = any (r.language_codes) then perform public.sync_fail('FORBIDDEN'); end if;
    if c.approval_status not in ('auto_checked', 'in_review') then
      perform public.sync_fail('CONFLICT');
    end if;
    update public.content_items i set approval_status = 'in_review',
        approval = c.approval || '{"status":"in_review"}', assigned_reviewer = r.user_id,
        updated_at = now()
      where i.item_id = c.item_id and i.version = c.version;
    insert into public.content_review_events (item_id, version, from_status, to_status,
      actor_kind, actor_id, actor_role, content_type, event_kind, note)
    values (c.item_id, c.version, c.approval_status, 'in_review', 'human',
      public.content_admin_actor(), 'admin', c.content_type, 'transition',
      'assigned to ' || r.reviewer_id);
    n := n + 1;
  end loop;
  return n;
end
$$;

-- in_review → approved | changes_requested, by the assigned reviewer for the item's language.
-- Records the human approver and the policy in force and, when a validation result exists, the
-- agreement with the automated verdict (FR-062). Approving a correction (version > 1 after an
-- approved version) appends a `corrected` revision (FR-013).
create function public.content_review_decision(item_id text, version integer, decision text,
  note text, policy jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
  r public.content_reviewers;
  pol jsonb;
  verdict text;
  status text;
  rec jsonb;
  agreement jsonb := null;
begin
  if public.auth_role() not in ('reviewer', 'admin') then perform public.sync_fail('FORBIDDEN'); end if;
  select * into r from public.content_reviewers x where x.user_id = auth.uid() and x.active;
  if not found then perform public.sync_fail('FORBIDDEN'); end if;
  select * into c from public.content_items i
    where i.item_id = content_review_decision.item_id and i.version = content_review_decision.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if not c.language_code = any (r.language_codes)
    or c.assigned_reviewer is distinct from r.user_id then
    perform public.sync_fail('FORBIDDEN');
  end if;
  if decision not in ('approve', 'requestChanges')
    or (decision = 'requestChanges' and coalesce(btrim(note), '') = '')
    or length(coalesce(note, '')) > 4000 then
    perform public.sync_fail('VALIDATION');
  end if;
  pol := public.content_policy_check(policy, c.language_code, c.content_type);
  if c.approval_status <> 'in_review' then perform public.sync_fail('CONFLICT'); end if;

  status := case decision when 'approve' then 'approved' else 'changes_requested' end;
  verdict := c.approval -> 'validation' ->> 'verdict';
  if verdict is not null then
    agreement := jsonb_build_object('automatedVerdict', verdict, 'humanDecision', decision,
      'agreed', (verdict = 'approve') = (decision = 'approve'));
  end if;
  rec := c.approval || jsonb_build_object('status', status);
  if decision = 'approve' then
    rec := rec || jsonb_build_object(
      'approver', jsonb_build_object('kind', 'human', 'reviewerId', r.reviewer_id),
      'policy', pol,
      'approvedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  end if;
  if agreement is not null then rec := rec || jsonb_build_object('agreement', agreement); end if;

  update public.content_items i set approval_status = status, approval = rec,
      updated_at = now()
    where i.item_id = c.item_id and i.version = c.version;
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, policy_id, policy_version, policy_mode, validation,
    automated_verdict, human_decision, agreed, content_type, event_kind, note)
  values (c.item_id, c.version, 'in_review', status, 'human', r.reviewer_id, public.auth_role(),
    pol ->> 'policyId', (pol ->> 'policyVersion')::integer, pol ->> 'mode',
    c.approval -> 'validation', verdict, decision, (agreement ->> 'agreed')::boolean,
    c.content_type, 'transition', nullif(btrim(note), ''));

  if decision = 'approve' and exists (select 1 from public.content_items p
      where p.item_id = c.item_id and p.version < c.version and p.approval_status = 'approved') then
    insert into public.content_revisions (item_id, action, new_version)
      values (c.item_id, 'corrected', c.version);
  end if;
end
$$;

-- A new version (v+1) of an approved or changes-requested item, in `drafted`: it is validated
-- and approved again under the policy in force. The earlier approved version stays in packs
-- until the new one is approved. Returns the new version.
create function public.content_correct(item_id text, new_text text, reason text,
  provenance jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
  v integer;
begin
  perform public.content_require_admin();
  if coalesce(btrim(reason), '') = '' or length(reason) > 4000 then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into c from public.content_items i where i.item_id = content_correct.item_id
    order by i.version desc limit 1 for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if not public.content_provenance_ok(provenance, c.kind)
    or (c.kind = 'text' and coalesce(new_text, '') = '')
    or (new_text is not null and not new_text is nfc normalized) then
    perform public.sync_fail('VALIDATION');
  end if;
  if c.approval_status not in ('approved', 'changes_requested') then
    perform public.sync_fail('CONFLICT');
  end if;
  v := c.version + 1;
  insert into public.content_items (item_id, version, language_code, kind, content_type, text,
    media_path, provenance, approval_status, approval)
  values (c.item_id, v, c.language_code, c.kind, c.content_type,
    coalesce(new_text, c.text), c.media_path, content_correct.provenance, 'drafted',
    jsonb_build_object('status', 'drafted', 'baseline', c.approval ->> 'baseline'));
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, content_type, event_kind, note)
  values (c.item_id, v, null, 'drafted', 'human', public.content_admin_actor(), 'admin',
    c.content_type, 'transition', 'correction of v' || c.version || ': ' || btrim(reason));
  return v;
end
$$;

-- Withdraws every version of an item, appends a `withdrawn` revision (FR-013) and records the
-- reason. A withdrawn item is never presented.
create function public.content_withdraw(item_id text, reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
  n integer := 0;
begin
  perform public.content_require_admin();
  if coalesce(btrim(reason), '') = '' or length(reason) > 4000 then
    perform public.sync_fail('VALIDATION');
  end if;
  for c in select * from public.content_items i where i.item_id = content_withdraw.item_id
      and i.approval_status <> 'withdrawn' order by i.version for update loop
    update public.content_items i set approval_status = 'withdrawn', withdrawn = true,
        approval = c.approval || '{"status":"withdrawn"}', updated_at = now()
      where i.item_id = c.item_id and i.version = c.version;
    insert into public.content_review_events (item_id, version, from_status, to_status,
      actor_kind, actor_id, actor_role, content_type, event_kind, note)
    values (c.item_id, c.version, c.approval_status, 'withdrawn', 'human',
      public.content_admin_actor(), 'admin', c.content_type, 'transition', btrim(reason));
    n := n + 1;
  end loop;
  if n = 0 then
    if exists (select 1 from public.content_items i where i.item_id = content_withdraw.item_id) then
      perform public.sync_fail('CONFLICT');
    end if;
    perform public.sync_fail('NOT_FOUND');
  end if;
  insert into public.content_revisions (item_id, action)
    values (content_withdraw.item_id, 'withdrawn');
end
$$;

-- An item's history and provenance: every version and every event, oldest first.
create function public.content_audit(item_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lang text;
begin
  if public.auth_role() not in ('reviewer', 'admin') then perform public.sync_fail('FORBIDDEN'); end if;
  select i.language_code into lang from public.content_items i
    where i.item_id = content_audit.item_id limit 1;
  if lang is null then perform public.sync_fail('NOT_FOUND'); end if;
  if public.auth_role() = 'reviewer' and not lang = any (public.content_reviewer_languages()) then
    perform public.sync_fail('FORBIDDEN');
  end if;
  return jsonb_build_object(
    'itemId', item_id,
    'versions', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'version', i.version, 'languageCode', i.language_code, 'kind', i.kind,
        'contentType', i.content_type, 'text', i.text, 'mediaPath', i.media_path,
        'provenance', i.provenance, 'approval', i.approval, 'withdrawn', i.withdrawn))
        order by i.version)
      from public.content_items i where i.item_id = content_audit.item_id),
    'events', (select jsonb_agg(jsonb_strip_nulls(to_jsonb(e) - 'item_id') order by e.id)
      from public.content_review_events e where e.item_id = content_audit.item_id));
end
$$;

-- `tools/` lists a reviewer's queue and reads validation results through these grants (RLS
-- applies); state changes only through the functions above.
grant execute on function public.content_reviewer_languages() to authenticated;
grant execute on function public.content_submit_drafts(jsonb) to authenticated;
grant execute on function public.content_record_checks(text, integer, jsonb) to authenticated;
grant execute on function public.content_assign_review(text[], text) to authenticated;
grant execute on function public.content_review_decision(text, integer, text, text, jsonb)
  to authenticated;
grant execute on function public.content_correct(text, text, text, jsonb) to authenticated;
grant execute on function public.content_withdraw(text, text) to authenticated;
grant execute on function public.content_audit(text) to authenticated;

-- Publishing (T133; `soro pack publish`): registers a pack version or course outline after its
-- files are uploaded to the private `packs` bucket. Admin only. Publishing the same version again
-- with the same manifest is a no-op; a different manifest for a released version is a CONFLICT
-- (a released pack version never changes).
create function public.content_publish_pack(pack jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.packs;
begin
  perform public.content_require_admin();
  if jsonb_typeof(pack) <> 'object'
    or coalesce(pack ->> 'packId', '') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,191}$'
    or jsonb_typeof(pack -> 'packVersion') <> 'number' or (pack ->> 'packVersion')::numeric < 1
    or coalesce(pack ->> 'courseId', '') = '' or coalesce(pack ->> 'lessonId', '') = ''
    or coalesce(pack ->> 'storagePath', '') <> (pack ->> 'packId') || '@' || (pack ->> 'packVersion')
    or jsonb_typeof(pack -> 'bytes') <> 'number' or (pack ->> 'bytes')::numeric < 0
    or coalesce(pack ->> 'manifestSha256', '') !~ '^[0-9a-f]{64}$' then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into existing from public.packs p
    where p.pack_id = pack ->> 'packId' and p.pack_version = (pack ->> 'packVersion')::integer;
  if found then
    if existing.manifest_sha256 <> pack ->> 'manifestSha256' then
      perform public.sync_fail('CONFLICT');
    end if;
    return false;
  end if;
  insert into public.packs (pack_id, pack_version, course_id, lesson_id, storage_path, bytes,
    manifest_sha256)
  values (pack ->> 'packId', (pack ->> 'packVersion')::integer, pack ->> 'courseId',
    pack ->> 'lessonId', pack ->> 'storagePath', (pack ->> 'bytes')::integer,
    pack ->> 'manifestSha256');
  return true;
end
$$;

create function public.content_publish_outline(course_id text, course_version text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.content_require_admin();
  if coalesce(course_id, '') !~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'
    or coalesce(course_version, '') !~ '^\d+\.\d+\.\d+$' then
    perform public.sync_fail('VALIDATION');
  end if;
  insert into public.course_outlines (course_id, course_version, storage_path)
    values (course_id, course_version, 'outlines/' || course_id || '@' || course_version)
    on conflict do nothing;
  return found;
end
$$;

grant execute on function public.content_publish_pack(jsonb) to authenticated;
grant execute on function public.content_publish_outline(text, text) to authenticated;

-- The maintainer's own session uploads pack files to the private bucket (no service-role key on
-- developer machines). Learners never read it directly: `pack-download-url` signs URLs.
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute $p$
      create policy packs_insert_admin on storage.objects for insert to authenticated
        with check (bucket_id = 'packs' and (select public.auth_role()) = 'admin')
    $p$;
    execute $p$
      create policy packs_update_admin on storage.objects for update to authenticated
        using (bucket_id = 'packs' and (select public.auth_role()) = 'admin')
    $p$;
  end if;
end
$$;
