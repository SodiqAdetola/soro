-- 0011_attempt_missed (T270): attempt sync since T235.
--
-- The engine saves `missed` (the exercise IDs answered incorrectly in this attempt; FR-021) in
-- every attempt state, but `sync_valid_op` (0004_sync_rpc.sql) did not list it, so every
-- `putAttempt` op was refused as VALIDATION, and its whole batch with it (sync_push and
-- merge-anonymous both use this check). This redefines `sync_valid_op` to allow `missed` as a list
-- of IDs; everything else is unchanged. The allowed key list must stay equal to the engine's
-- `AttemptState` (tools/tests/attempt-state-sync.test.ts; data-model.md `lesson_attempts.state`).
--
-- Numbered 0011 because 0008 to 0010 are reserved by tasks T139, T182 and T248.

-- Every field is checked; anything not in the contract is rejected, so no op can carry answer
-- text (FR-073). Attempt states carry only the engine AttemptState fields.
create or replace function public.sync_valid_op(op jsonb)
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
      if jsonb_typeof(st) <> 'object'
        or not public.sync_keys(st) <@ array['answered', 'lessonId', 'missed', 'position', 'queue',
          'seenItems', 'skipped', 'skippedModalities', 'v']
        or length(st::text) > 32768 then return false; end if;
      -- `missed` (T235): the exercise IDs answered incorrectly in this attempt, never answer text.
      if st ? 'missed' then
        if jsonb_typeof(st -> 'missed') <> 'array' then return false; end if;
        for val in select value from jsonb_array_elements(st -> 'missed') loop
          if not public.sync_is_id(val) then return false; end if;
        end loop;
      end if;
      return true;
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
