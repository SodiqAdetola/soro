-- 0006_identity (T090, T089, T095, T098, T099, T100): learner identities, deletion, support
-- recovery and email-code limits (data-model.md §2; contracts/backend-api.md "Identity and
-- accounts"; FR-040 to FR-049).
--
-- * `learner_identities` is the root of everything a learner owns. The Phase 4 progress tables
--   now reference it with ON DELETE CASCADE (they referenced auth.users until now), so
--   `delete_identity` removes every row in one transaction (FR-049).
-- * No date of birth is stored anywhere: only the age band the device computed (FR-044).
-- * Writes go through security-definer functions, never direct table access (0001 convention).
-- * `email_code_events` counts code requests and wrong codes per email for the spec's limits
--   (5 codes per hour, 5 wrong attempts per code). It is keyed by an HMAC of the address made in
--   the Edge Function, never the address, and rows are deleted after 24 hours (decided
--   2026-11-29, R-03).

create domain public.semver as text check (value ~ '^\d+\.\d+\.\d+$');

create table public.learner_identities (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  age_band text not null check (age_band in ('13-17', 'adult')),
  age_policy_version public.semver not null,
  country text not null check (country ~ '^[A-Z]{2}$'),
  reinstall_safe boolean not null default false
);
alter table public.learner_identities enable row level security;

grant select on public.learner_identities to authenticated;
create policy learner_identities_select_owner on public.learner_identities
  for select to authenticated using (id = (select auth.uid()));
create policy learner_identities_select_admin on public.learner_identities
  for select to authenticated using ((select public.auth_role()) = 'admin');

-- Evidence that a deletion happened. The identity is cleared once the deletion completes, so the
-- row holds no personal data (data-model.md deletion_requests).
create table public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid,
  source text not null check (source in ('app', 'web')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.deletion_requests enable row level security;

-- Support-led recovery (FR-043). Admin only; the same functions serve the future admin app.
create table public.support_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  claimed_email text not null check (length(claimed_email) between 3 and 320),
  status text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  verified_by uuid,
  resolved_identity_id uuid,
  notes text check (length(notes) <= 2000),
  at timestamptz not null default now()
);
alter table public.support_recovery_requests enable row level security;

grant select on public.support_recovery_requests to authenticated;
create policy support_recovery_requests_select_admin on public.support_recovery_requests
  for select to authenticated using ((select public.auth_role()) = 'admin');

create table public.email_code_events (
  id bigint generated always as identity primary key,
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('request', 'wrong')),
  at timestamptz not null default now()
);
alter table public.email_code_events enable row level security;
create index email_code_events_hash on public.email_code_events (email_hash, id);
create index email_code_events_at on public.email_code_events (at);

-- Repoint the Phase 4 tables from auth.users to learner_identities ---------------------------
do $$
declare
  t text;
begin
  foreach t in array array['lesson_completions', 'lesson_unlocks', 'lesson_attempts',
    'learner_settings', 'learning_item_outcomes', 'sync_ops_applied', 'sync_clocks'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_identity_id_fkey');
    execute format('alter table public.%I add constraint %I foreign key (identity_id) '
      'references public.learner_identities (id) on delete cascade', t, t || '_identity_id_fkey');
  end loop;
end
$$;

-- Sync needs a registered identity -------------------------------------------------------
-- (replaces 0004's version). Before register_identity there is nothing to sync into.
create or replace function public.sync_caller()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or public.auth_role() not in ('learner', 'reviewer', 'admin')
    or not exists (select 1 from public.learner_identities where id = auth.uid()) then
    perform public.sync_fail('FORBIDDEN');
  end if;
  return auth.uid();
end
$$;

-- The body of sync_push, for one identity, so that merge_identity applies ops with exactly the
-- same rules (and so the same parity with the engine merge). Callers check the identity.
create function public.sync_apply(uid uuid, ops jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  op jsonb;
  item jsonb;
  tick text;
  applied jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(ops) <> 'array' then perform public.sync_fail('VALIDATION'); end if;
  if exists (select 1 from jsonb_array_elements(ops) o where not public.sync_valid_op(o.value)) then
    perform public.sync_fail('VALIDATION');
  end if;

  insert into public.sync_clocks (identity_id, last_hlc)
    values (uid, '000000000000000.00000.') on conflict do nothing;
  select public.sync_hlc_next(last_hlc) into tick
    from public.sync_clocks where identity_id = uid for update;
  update public.sync_clocks set last_hlc = tick where identity_id = uid;

  for op in select value from jsonb_array_elements(ops) loop
    applied := applied || jsonb_build_array(op ->> 'opId');
    insert into public.sync_ops_applied (identity_id, op_id)
      values (uid, (op ->> 'opId')::uuid) on conflict do nothing;
    continue when not found;

    case op ->> 'kind'
      when 'completeLesson' then
        insert into public.lesson_completions as t
          (identity_id, lesson_id, first_completed_hlc, server_hlc)
          values (uid, op ->> 'lessonId', op ->> 'hlc', tick)
          on conflict (identity_id, lesson_id) do update
            set first_completed_hlc = excluded.first_completed_hlc, server_hlc = excluded.server_hlc
            where excluded.first_completed_hlc < t.first_completed_hlc;
      when 'unlockLesson' then
        insert into public.lesson_unlocks as t
          (identity_id, lesson_id, first_unlocked_hlc, server_hlc)
          values (uid, op ->> 'lessonId', op ->> 'hlc', tick)
          on conflict (identity_id, lesson_id) do update
            set first_unlocked_hlc = excluded.first_unlocked_hlc, server_hlc = excluded.server_hlc
            where excluded.first_unlocked_hlc < t.first_unlocked_hlc;
      when 'putAttempt' then
        insert into public.lesson_attempts as t
          (identity_id, lesson_id, state, hlc, device_id, server_hlc)
          values (uid, op ->> 'lessonId', op -> 'state', op ->> 'hlc', op ->> 'deviceId', tick)
          on conflict (identity_id, lesson_id) do update
            set state = excluded.state, hlc = excluded.hlc, device_id = excluded.device_id,
              server_hlc = excluded.server_hlc
            where excluded.hlc > t.hlc;
      when 'putSetting' then
        continue when op ->> 'key' = 'micConsent';
        insert into public.learner_settings as t
          (identity_id, key, value, hlc, device_id, server_hlc)
          values (uid, op ->> 'key', op -> 'value', op ->> 'hlc', op ->> 'deviceId', tick)
          on conflict (identity_id, key) do update
            set value = excluded.value, hlc = excluded.hlc, device_id = excluded.device_id,
              server_hlc = excluded.server_hlc
            where excluded.hlc > t.hlc;
      when 'recordItemOutcomes' then
        for item in select value from jsonb_array_elements(op -> 'items') loop
          insert into public.learning_item_outcomes
            (outcome_id, identity_id, course_id, lesson_id, exercise_id, learning_item_id,
             outcome, dimension_ids, input_kind, hlc, device_id, server_hlc)
            values ((item ->> 'outcomeId')::uuid, uid, op ->> 'courseId', op ->> 'lessonId',
              op ->> 'exerciseId', item ->> 'learningItemId', item ->> 'outcome',
              array(select jsonb_array_elements_text(item -> 'dimensionIds')),
              op ->> 'inputKind', op ->> 'hlc', op ->> 'deviceId', tick)
            on conflict (outcome_id) do nothing;
        end loop;
    end case;
  end loop;

  return jsonb_build_object('appliedOpIds', applied, 'serverHlc', tick);
end
$$;

create or replace function public.sync_push(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.sync_caller();
begin
  if jsonb_typeof(payload) <> 'object' or public.sync_keys(payload) <> array['ops']
    or jsonb_typeof(payload -> 'ops') <> 'array' or jsonb_array_length(payload -> 'ops') > 500 then
    perform public.sync_fail('VALIDATION');
  end if;
  return public.sync_apply(uid, payload -> 'ops');
end
$$;

-- register_identity (FR-040, FR-044): called by the app once the age screen admits the learner
-- and a session exists. The first age band is kept; the reinstall flag follows the latest device.
create function public.register_identity(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or public.auth_role() not in ('learner', 'reviewer', 'admin') then
    perform public.sync_fail('FORBIDDEN');
  end if;
  if jsonb_typeof(payload) <> 'object'
    or public.sync_keys(payload) <> array['ageBand', 'agePolicyVersion', 'country', 'deviceId', 'reinstallSafe']
    or coalesce(payload ->> 'ageBand', '') not in ('13-17', 'adult')
    or jsonb_typeof(payload -> 'agePolicyVersion') <> 'string'
    or (payload ->> 'agePolicyVersion') !~ '^\d+\.\d+\.\d+$'
    or jsonb_typeof(payload -> 'country') <> 'string'
    or (payload ->> 'country') !~ '^[A-Z]{2}$'
    or jsonb_typeof(payload -> 'deviceId') <> 'string'
    or (payload ->> 'deviceId') !~ '^[A-Za-z0-9_-]{1,64}$'
    or jsonb_typeof(payload -> 'reinstallSafe') <> 'boolean' then
    perform public.sync_fail('VALIDATION');
  end if;
  insert into public.learner_identities as t (id, age_band, age_policy_version, country, reinstall_safe)
    values (uid, payload ->> 'ageBand', payload ->> 'agePolicyVersion', payload ->> 'country',
      (payload ->> 'reinstallSafe')::boolean)
    on conflict (id) do update set reinstall_safe = excluded.reinstall_safe;
  return jsonb_build_object('identityId', uid);
end
$$;

-- Removes an identity and everything it owns, including the auth user, in the caller's
-- transaction. Internal: used by delete_identity and merge_identity.
create function public.identity_erase(uid uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_any boolean;
begin
  delete from public.learner_identities where id = uid;
  found_any := found;
  delete from auth.users where id = uid;
  return found_any or found;
end
$$;

-- delete_identity (FR-048, FR-049, FR-056): one transaction. If any step fails, nothing is
-- deleted and no deletion is recorded. Called by the delete-identity and web-deletion functions.
create function public.delete_identity(target uuid, source text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
begin
  if source is null or source not in ('app', 'web') then perform public.sync_fail('VALIDATION'); end if;
  insert into public.deletion_requests (identity_id, source) values (target, source) returning id into rid;
  if not public.identity_erase(target) then perform public.sync_fail('NOT_FOUND'); end if;
  update public.deletion_requests set completed_at = now(), identity_id = null where id = rid;
  return rid;
end
$$;

-- merge_identity (FR-045; research R-02 "merge flow"): signing in to an existing account from a
-- device with anonymous progress. The anonymous identity's server rows, then the ops it had not
-- synced, are applied to the account through sync_apply (the engine merge rules), its item
-- outcomes move to the account, and the anonymous identity is erased. One transaction.
create function public.merge_identity(anon uuid, target uuid, ops jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  server_ops jsonb;
  result jsonb;
begin
  if anon = target then perform public.sync_fail('VALIDATION'); end if;
  if jsonb_typeof(ops) <> 'array' or jsonb_array_length(ops) > 500 then
    perform public.sync_fail('VALIDATION');
  end if;
  if not exists (select 1 from public.learner_identities where id = anon)
    or not exists (select 1 from auth.users where id = target) then
    perform public.sync_fail('NOT_FOUND');
  end if;

  insert into public.learner_identities (id, age_band, age_policy_version, country, reinstall_safe)
    select target, age_band, age_policy_version, country, reinstall_safe
    from public.learner_identities where id = anon
    on conflict (id) do nothing;

  select coalesce(jsonb_agg(o), '[]'::jsonb) into server_ops from (
    select jsonb_build_object('opId', gen_random_uuid(), 'kind', 'completeLesson',
        'hlc', first_completed_hlc, 'deviceId', substr(first_completed_hlc, 23),
        'lessonId', lesson_id) as o
      from public.lesson_completions where identity_id = anon
    union all
    select jsonb_build_object('opId', gen_random_uuid(), 'kind', 'unlockLesson',
        'hlc', first_unlocked_hlc, 'deviceId', substr(first_unlocked_hlc, 23),
        'lessonId', lesson_id)
      from public.lesson_unlocks where identity_id = anon
    union all
    select jsonb_build_object('opId', gen_random_uuid(), 'kind', 'putAttempt',
        'hlc', hlc, 'deviceId', substr(hlc, 23), 'lessonId', lesson_id, 'state', state)
      from public.lesson_attempts where identity_id = anon
    union all
    select jsonb_build_object('opId', gen_random_uuid(), 'kind', 'putSetting',
        'hlc', hlc, 'deviceId', substr(hlc, 23), 'key', key, 'value', value)
      from public.learner_settings where identity_id = anon
  ) rows;

  result := public.sync_apply(target, server_ops || ops);
  update public.learning_item_outcomes
    set identity_id = target, server_hlc = result ->> 'serverHlc'
    where identity_id = anon;
  perform public.identity_erase(anon);
  return jsonb_build_object('merged', true, 'serverHlc', result ->> 'serverHlc');
end
$$;

-- Email-code limits (T089) -------------------------------------------------------------------

create function public.email_code_check_hash(email_hash text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if email_hash is null or email_hash !~ '^[0-9a-f]{64}$' then
    perform public.sync_fail('VALIDATION');
  end if;
end
$$;

-- Seconds until this email may ask for another code, or 0 when it may now.
create function public.email_code_wait(email_hash text)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when count(*) >= 5
    then greatest(1, ceil(extract(epoch from (min(at) + interval '1 hour' - now()))))::integer
    else 0 end
  from public.email_code_events
  where email_code_events.email_hash = email_code_wait.email_hash and kind = 'request'
    and at > now() - interval '1 hour'
$$;

-- Records a code request. Returns null when allowed, or the seconds to wait (at most 5 per hour).
create function public.email_code_take_request(email_hash text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  wait integer;
begin
  perform public.email_code_check_hash(email_hash);
  perform pg_advisory_xact_lock(hashtext(email_hash));
  wait := public.email_code_wait(email_hash);
  if wait > 0 then return wait; end if;
  insert into public.email_code_events (email_hash, kind) values (email_hash, 'request');
  return null;
end
$$;

-- Null when the latest code may still be tried; otherwise it had 5 wrong attempts, and this is
-- the seconds until a new code may be requested (0: request one now).
create function public.email_code_locked(email_hash text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  last_request bigint;
  wrong integer;
begin
  perform public.email_code_check_hash(email_hash);
  select max(id) into last_request from public.email_code_events e
    where e.email_hash = email_code_locked.email_hash and kind = 'request';
  select count(*) into wrong from public.email_code_events e
    where e.email_hash = email_code_locked.email_hash and kind = 'wrong'
      and id > coalesce(last_request, 0);
  if wrong < 5 then return null; end if;
  return public.email_code_wait(email_hash);
end
$$;

-- Undoes the latest code request when Supabase Auth refused to send it (its own one-per-60-s
-- limit), so a quick resend does not use up the hourly allowance.
create function public.email_code_release_request(email_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.email_code_check_hash(email_hash);
  delete from public.email_code_events where id = (
    select max(id) from public.email_code_events e
    where e.email_hash = email_code_release_request.email_hash and kind = 'request');
end
$$;

create function public.email_code_record_wrong(email_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.email_code_check_hash(email_hash);
  insert into public.email_code_events (email_hash, kind) values (email_hash, 'wrong');
end
$$;

create function public.email_code_prune()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.email_code_events where at < now() - interval '24 hours' returning 1
  )
  select count(*)::integer from gone
$$;

select cron.schedule('email-code-events-prune', '7 * * * *', 'select public.email_code_prune()');

-- Support recovery (T100) --------------------------------------------------------------------

-- Opens a recovery request from a support contact (admin, maintainer session).
create function public.support_recovery_open(claimed_email text, notes text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
begin
  if public.auth_role() <> 'admin' then perform public.sync_fail('FORBIDDEN'); end if;
  if claimed_email is null or length(claimed_email) not between 3 and 320
    or length(coalesce(notes, '')) > 2000 then
    perform public.sync_fail('VALIDATION');
  end if;
  insert into public.support_recovery_requests (claimed_email, notes)
    values (claimed_email, notes) returning id into rid;
  return rid;
end
$$;

-- Marks an open request resolved (called by the support-recover function after it has moved the
-- account to the verified email). CONFLICT when the request is not open.
create function public.support_recovery_resolve(request_id uuid, identity_id uuid, verified_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.support_recovery_requests
    set status = 'resolved', resolved_identity_id = identity_id,
      verified_by = support_recovery_resolve.verified_by
    where id = request_id and status = 'open';
  if not found then perform public.sync_fail('CONFLICT'); end if;
end
$$;

-- Grants ---------------------------------------------------------------------------------------
grant execute on function public.register_identity(jsonb) to authenticated;
grant execute on function public.support_recovery_open(text, text) to authenticated;
grant execute on function public.delete_identity(uuid, text), public.merge_identity(uuid, uuid, jsonb),
  public.email_code_take_request(text), public.email_code_release_request(text),
  public.email_code_locked(text),
  public.email_code_record_wrong(text), public.support_recovery_resolve(uuid, uuid, uuid)
  to service_role;
