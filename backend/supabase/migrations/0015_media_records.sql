-- A media item's record is whole in the backend (added 2026-12-29). The content schema requires a
-- clip's or picture's `sha256` and `bytes`, but `content_items` had no place for them and the
-- submission did not send them, so `soro check`, which rebuilds the item from its row, failed the
-- `schema` check on every clip, whatever the file.
--
--   content_items.sha256, .bytes   the file's fingerprint and size, null only for text and for
--                                  media submitted before this migration
--   content_submit_drafts          requires and stores them for media (otherwise as 0007)
--   content_correct                carries them to the new version with the file (as 0007)
--   content_record_media           fills them in, once, for media submitted before this
--   content_record_recheck         stores a new check result for an item already checked or in
--                                  review; its status does not change and the old event stays

alter table public.content_items
  add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  add column bytes bigint check (bytes > 0),
  add constraint content_items_media_record
    check ((sha256 is null) = (bytes is null) and (kind <> 'text' or sha256 is null));

create function public.content_media_ok(sha256 jsonb, bytes jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(sha256) = 'string' and sha256 #>> '{}' ~ '^[0-9a-f]{64}$'
    and jsonb_typeof(bytes) = 'number' and bytes #>> '{}' ~ '^[1-9][0-9]{0,14}$', false)
$$;

create or replace function public.content_submit_drafts(items jsonb)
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
      or (it ->> 'kind' <> 'text' and (coalesce(it ->> 'mediaPath', '') = ''
        or not public.content_media_ok(it -> 'sha256', it -> 'bytes')))
      or (it ->> 'text' is not null and not (it ->> 'text') is nfc normalized)
      or not public.content_provenance_ok(it -> 'provenance', it ->> 'kind') then
      perform public.sync_fail('VALIDATION');
    end if;
    if exists (select 1 from public.content_items c
        where c.item_id = it ->> 'itemId' and c.version = (it ->> 'version')::integer) then
      perform public.sync_fail('CONFLICT');
    end if;
    insert into public.content_items (item_id, version, language_code, kind, content_type, text,
      media_path, sha256, bytes, provenance, approval_status, approval)
    values (it ->> 'itemId', (it ->> 'version')::integer, it ->> 'languageCode', it ->> 'kind',
      ctype, it ->> 'text', it ->> 'mediaPath',
      case when it ->> 'kind' <> 'text' then it ->> 'sha256' end,
      case when it ->> 'kind' <> 'text' then (it ->> 'bytes')::bigint end,
      it -> 'provenance', 'drafted',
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

create or replace function public.content_correct(item_id text, new_text text, reason text,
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
    media_path, sha256, bytes, provenance, approval_status, approval)
  values (c.item_id, v, c.language_code, c.kind, c.content_type,
    coalesce(new_text, c.text), c.media_path, c.sha256, c.bytes, content_correct.provenance, 'drafted',
    jsonb_build_object('status', 'drafted', 'baseline', c.approval ->> 'baseline'));
  insert into public.content_review_events (item_id, version, from_status, to_status,
    actor_kind, actor_id, actor_role, content_type, event_kind, note)
  values (c.item_id, v, null, 'drafted', 'human', public.content_admin_actor(), 'admin',
    c.content_type, 'transition', 'correction of v' || c.version || ': ' || btrim(reason));
  return v;
end
$$;

-- Fills in the fingerprint and size of a media item submitted without them. The caller has read
-- the file. Any status: the item itself does not change. Values already there are never replaced:
-- the same ones do nothing (false), others are refused.
create function public.content_record_media(item_id text, version integer, sha256 text,
  bytes bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.content_items;
begin
  perform public.content_require_admin();
  if not public.content_media_ok(to_jsonb(content_record_media.sha256),
    to_jsonb(content_record_media.bytes)) then
    perform public.sync_fail('VALIDATION');
  end if;
  select * into c from public.content_items i
    where i.item_id = content_record_media.item_id and i.version = content_record_media.version
    for update;
  if not found then perform public.sync_fail('NOT_FOUND'); end if;
  if c.kind = 'text' then perform public.sync_fail('VALIDATION'); end if;
  if c.sha256 is not null then
    if c.sha256 <> content_record_media.sha256 or c.bytes <> content_record_media.bytes then
      perform public.sync_fail('CONFLICT');
    end if;
    return false;
  end if;
  update public.content_items i set sha256 = content_record_media.sha256,
      bytes = content_record_media.bytes, updated_at = now()
    where i.item_id = c.item_id and i.version = c.version;
  return true;
end
$$;

-- A new check result for an item that is checked or in review and not decided yet. It replaces
-- the result the reviewer sees and appends a `validation` event; the status stays.
create function public.content_record_recheck(item_id text, version integer, validation jsonb)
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

grant execute on function public.content_record_media(text, integer, text, bigint)
  to authenticated;
grant execute on function public.content_record_recheck(text, integer, jsonb) to authenticated;
