-- Takes (spec 002 T048; research O1, D9; FR-022, FR-023). A clip voiced as several takes is
-- several versions of one audio item, each with `provenance.take`. The reviewer picks one, so
-- every take still waiting for review must be in their queue together: assigning a clip now also
-- assigns its other takes that are auto_checked or in review. Anything else is unchanged from
-- 0007: the latest version is assigned, and refused unless it is auto_checked or in review.
create or replace function public.content_assign_review(item_ids text[], reviewer text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.content_reviewers;
  c public.content_items;
  t public.content_items;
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
    for t in
      select * from public.content_items i
      where i.item_id = c.item_id
        and (i.version = c.version
          or (c.provenance ? 'take' and i.provenance ? 'take'
            and i.approval_status in ('auto_checked', 'in_review')))
      order by i.version
      for update
    loop
      update public.content_items i set approval_status = 'in_review',
          approval = t.approval || '{"status":"in_review"}', assigned_reviewer = r.user_id,
          updated_at = now()
        where i.item_id = t.item_id and i.version = t.version;
      insert into public.content_review_events (item_id, version, from_status, to_status,
        actor_kind, actor_id, actor_role, content_type, event_kind, note)
      values (t.item_id, t.version, t.approval_status, 'in_review', 'human',
        public.content_admin_actor(), 'admin', t.content_type, 'transition',
        'assigned to ' || r.reviewer_id);
      n := n + 1;
    end loop;
  end loop;
  return n;
end
$$;
