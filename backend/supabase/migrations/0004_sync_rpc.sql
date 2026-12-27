-- 0004_sync_rpc (T074, T209): `sync_push` and `sync_pull` (contracts/backend-api.md "Sync";
-- research A8). The rules are the engine merge's (engine/src/sync/merge.ts), checked for parity
-- by backend/tests/functions/sync-parity.test.ts:
--   completeLesson, unlockLesson  grow-only, keeping the earliest HLC
--   putAttempt, putSetting        last writer wins by HLC (micConsent is never stored)
--   recordItemOutcomes            grow-only set by outcomeId (FR-073)
-- The one difference: two writes with the same HLC and different values (which a correct device
-- never produces, its clock being strictly monotonic) keep the stored value here, where the
-- engine picks by canonical JSON.
--
-- Errors follow the backend error model: the exception message is the code (VALIDATION,
-- FORBIDDEN) and the hint is its locale key. A batch with any invalid op is rejected whole and
-- applies nothing; the device keeps it in its outbox (it is a bug, never silently dropped).

create function public.sync_fail(code text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%', code using errcode = 'P0001', hint = 'errors.backend.' || code;
end
$$;

-- The next server clock value: always greater than `prev` (the same rule as engine hlcNow).
create function public.sync_hlc_next(prev text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  p_ms bigint := substr(prev, 1, 15)::bigint;
  p_c integer := substr(prev, 17, 5)::integer;
  wall bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  ms bigint := greatest(p_ms, wall);
  c integer := case when greatest(p_ms, wall) = p_ms then p_c + 1 else 0 end;
begin
  if c > 99999 then
    ms := ms + 1;
    c := 0;
  end if;
  return lpad(ms::text, 15, '0') || '.' || lpad(c::text, 5, '0') || '.server';
end
$$;

create function public.sync_keys(j jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(k order by k collate "C"), '{}') from jsonb_object_keys(j) k
$$;

create function public.sync_is_id(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
$$;

create function public.sync_is_uuid(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'string'
    and (v #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- Every field is checked; anything not in the contract is rejected, so no op can carry answer
-- text (FR-073). Attempt states carry only the engine AttemptState fields.
create function public.sync_valid_op(op jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item jsonb;
  dim jsonb;
  st jsonb;
  val jsonb;
begin
  if jsonb_typeof(op) <> 'object' then return false; end if;
  if not public.sync_is_uuid(op -> 'opId') then return false; end if;
  if jsonb_typeof(op -> 'deviceId') <> 'string'
    or (op ->> 'deviceId') !~ '^[A-Za-z0-9_-]{1,64}$' then return false; end if;
  if jsonb_typeof(op -> 'hlc') <> 'string'
    or (op ->> 'hlc') !~ '^\d{15}\.\d{5}\.[A-Za-z0-9_-]+$'
    or substr(op ->> 'hlc', 23) <> (op ->> 'deviceId') then return false; end if;

  case op ->> 'kind'
    when 'completeLesson', 'unlockLesson' then
      return public.sync_keys(op) = array['deviceId', 'hlc', 'kind', 'lessonId', 'opId']
        and public.sync_is_id(op -> 'lessonId');
    when 'putAttempt' then
      st := op -> 'state';
      if public.sync_keys(op) <> array['deviceId', 'hlc', 'kind', 'lessonId', 'opId', 'state']
        or not public.sync_is_id(op -> 'lessonId') then return false; end if;
      if jsonb_typeof(st) = 'null' then return true; end if;
      return jsonb_typeof(st) = 'object'
        and public.sync_keys(st) <@ array['answered', 'lessonId', 'position', 'queue',
          'seenItems', 'skipped', 'skippedModalities', 'v']
        and length(st::text) <= 32768;
    when 'putSetting' then
      val := op -> 'value';
      return public.sync_keys(op) = array['deviceId', 'hlc', 'key', 'kind', 'opId', 'value']
        and jsonb_typeof(op -> 'key') = 'string'
        and (op ->> 'key') ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'
        and jsonb_typeof(val) in ('string', 'number', 'boolean', 'null')
        and length(val::text) <= 256;
    when 'recordItemOutcomes' then
      if public.sync_keys(op) <> array['courseId', 'deviceId', 'exerciseId', 'hlc', 'inputKind',
          'items', 'kind', 'lessonId', 'opId']
        or not public.sync_is_id(op -> 'courseId')
        or not public.sync_is_id(op -> 'lessonId')
        or not public.sync_is_id(op -> 'exerciseId')
        or coalesce(op ->> 'inputKind', '') not in ('typed', 'tiles', 'selected', 'spoken')
        or jsonb_typeof(op -> 'items') <> 'array'
        or jsonb_array_length(op -> 'items') > 50 then return false; end if;
      for item in select value from jsonb_array_elements(op -> 'items') loop
        if jsonb_typeof(item) <> 'object'
          or public.sync_keys(item) <> array['dimensionIds', 'learningItemId', 'outcome', 'outcomeId']
          or not public.sync_is_uuid(item -> 'outcomeId')
          or not public.sync_is_id(item -> 'learningItemId')
          or coalesce(item ->> 'outcome', '') not in
            ('correct', 'acceptedWithDifferences', 'incorrect', 'skipped')
          or jsonb_typeof(item -> 'dimensionIds') <> 'array'
          or jsonb_array_length(item -> 'dimensionIds') > 16 then return false; end if;
        for dim in select value from jsonb_array_elements(item -> 'dimensionIds') loop
          if not public.sync_is_id(dim) then return false; end if;
        end loop;
      end loop;
      return true;
    else
      return false;
  end case;
end
$$;

create function public.sync_caller()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or public.auth_role() not in ('learner', 'reviewer', 'admin') then
    perform public.sync_fail('FORBIDDEN');
  end if;
  return auth.uid();
end
$$;

create function public.sync_push(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.sync_caller();
  op jsonb;
  item jsonb;
  tick text;
  applied jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(payload) <> 'object' or public.sync_keys(payload) <> array['ops']
    or jsonb_typeof(payload -> 'ops') <> 'array' or jsonb_array_length(payload -> 'ops') > 500 then
    perform public.sync_fail('VALIDATION');
  end if;
  if exists (select 1 from jsonb_array_elements(payload -> 'ops') o where not public.sync_valid_op(o.value)) then
    perform public.sync_fail('VALIDATION');
  end if;

  insert into public.sync_clocks (identity_id, last_hlc)
    values (uid, '000000000000000.00000.') on conflict do nothing;
  select public.sync_hlc_next(last_hlc) into tick
    from public.sync_clocks where identity_id = uid for update;
  update public.sync_clocks set last_hlc = tick where identity_id = uid;

  for op in select value from jsonb_array_elements(payload -> 'ops') loop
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

-- Everything that changed after `since_hlc` (a `serverHlc` from an earlier push or pull; null
-- for everything).
create function public.sync_pull(since_hlc text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := public.sync_caller();
  since text := coalesce(nullif(since_hlc, ''), '000000000000000.00000.');
  clock text;
begin
  if since !~ '^\d{15}\.\d{5}\.[A-Za-z0-9_-]*$' then perform public.sync_fail('VALIDATION'); end if;
  select last_hlc into clock from public.sync_clocks where identity_id = uid;
  return jsonb_build_object(
    'completions', coalesce((select jsonb_agg(jsonb_build_object(
        'lessonId', lesson_id, 'hlc', first_completed_hlc) order by lesson_id)
      from public.lesson_completions
      where identity_id = uid and server_hlc > since collate "C"), '[]'::jsonb),
    'unlocks', coalesce((select jsonb_agg(jsonb_build_object(
        'lessonId', lesson_id, 'hlc', first_unlocked_hlc) order by lesson_id)
      from public.lesson_unlocks
      where identity_id = uid and server_hlc > since collate "C"), '[]'::jsonb),
    'attempts', coalesce((select jsonb_agg(jsonb_build_object(
        'lessonId', lesson_id, 'state', state, 'hlc', hlc) order by lesson_id)
      from public.lesson_attempts
      where identity_id = uid and server_hlc > since collate "C"), '[]'::jsonb),
    'settings', coalesce((select jsonb_agg(jsonb_build_object(
        'key', key, 'value', value, 'hlc', hlc) order by key)
      from public.learner_settings
      where identity_id = uid and server_hlc > since collate "C"), '[]'::jsonb),
    'itemOutcomes', coalesce((select jsonb_agg(jsonb_build_object(
        'outcomeId', outcome_id, 'courseId', course_id, 'lessonId', lesson_id,
        'exerciseId', exercise_id, 'inputKind', input_kind, 'learningItemId', learning_item_id,
        'outcome', outcome, 'dimensionIds', to_jsonb(dimension_ids), 'hlc', hlc)
        order by server_hlc, outcome_id)
      from public.learning_item_outcomes
      where identity_id = uid and server_hlc > since collate "C"), '[]'::jsonb),
    'serverHlc', coalesce(clock, '000000000000000.00000.')
  );
end
$$;

grant execute on function public.sync_push(jsonb) to authenticated;
grant execute on function public.sync_pull(text) to authenticated;
