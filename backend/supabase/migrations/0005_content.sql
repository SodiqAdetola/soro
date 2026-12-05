-- 0005_content (T075, T190): released packs, course outlines and the revision feed
-- (data-model.md §2 `packs`, `content_revisions`, `course_outlines`; contracts/backend-api.md
-- "Content delivery and updates"; contracts/lesson-pack.md "Delivery endpoints"; FR-013, FR-059).
--
-- Rows are written by the release job and the admin content functions (Phase 8), never by
-- learners. Files live in the private Storage bucket `packs`, at `<storage_path>/<file>`, and are
-- fetched through short-lived signed URLs from the `pack-download-url` Edge Function.

-- One row per released pack version. `course_id` lets `list_packs` answer per course.
create table public.packs (
  pack_id text not null check (pack_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,191}$'),
  pack_version integer not null check (pack_version >= 1),
  course_id text not null,
  lesson_id text not null,
  storage_path text not null unique,
  bytes integer not null check (bytes >= 0),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  released_at timestamptz not null default now(),
  primary key (pack_id, pack_version)
);
alter table public.packs enable row level security;
create index packs_course on public.packs (course_id, pack_id, pack_version desc);

-- The signed course outline published with the packs (T190): `outline.json` and `outline.sig`
-- under `storage_path`, verified on the device with the same release keys as packs.
create table public.course_outlines (
  course_id text not null,
  course_version text not null check (course_version ~ '^\d+\.\d+\.\d+$'),
  storage_path text not null unique,
  released_at timestamptz not null default now(),
  primary key (course_id, course_version)
);
alter table public.course_outlines enable row level security;

-- The append-only revision feed (FR-013; research A7).
create table public.content_revisions (
  revision bigint generated always as identity primary key,
  item_id text not null,
  action text not null check (action in ('corrected', 'withdrawn')),
  new_version integer check (new_version >= 1),
  affected_packs text[] not null default '{}',
  at timestamptz not null default now(),
  check ((action = 'corrected') = (new_version is not null))
);
alter table public.content_revisions enable row level security;

create function public.content_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'content_revisions is append-only';
end
$$;
create trigger content_revisions_append_only
  before update or delete on public.content_revisions
  for each statement execute function public.content_append_only();

-- Authenticated readers (anonymous identities included). No write grants.
grant select on public.packs, public.course_outlines, public.content_revisions to authenticated;
create policy packs_select_authenticated on public.packs
  for select to authenticated using (true);
create policy course_outlines_select_authenticated on public.course_outlines
  for select to authenticated using (true);
create policy content_revisions_select_authenticated on public.content_revisions
  for select to authenticated using (true);

-- The latest version of each pack in a course, with its size, shown before download (FR-059).
create function public.list_packs(course_id text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'packId', p.pack_id, 'packVersion', p.pack_version, 'lessonId', p.lesson_id,
      'totalBytes', p.bytes) order by p.pack_id), '[]'::jsonb)
  from (
    select distinct on (pack_id) pack_id, pack_version, lesson_id, bytes
    from public.packs where packs.course_id = list_packs.course_id
    order by pack_id, pack_version desc
  ) p
$$;

-- The revision feed after a cursor (`content_cursor.last_revision` on the device), oldest first.
-- At most 1000 entries per call: the device calls again until it gets fewer.
create function public.content_updates(since_revision bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'revision', r.revision, 'itemId', r.item_id, 'action', r.action,
      'newVersion', r.new_version, 'affectedPacks', to_jsonb(r.affected_packs))
      order by r.revision), '[]'::jsonb)
  from (
    select * from public.content_revisions
    where revision > coalesce(since_revision, 0)
    order by revision limit 1000
  ) r
$$;

-- The newest outline of a course (versions compared numerically), or null.
create function public.latest_outline(course_id text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('courseId', o.course_id, 'courseVersion', o.course_version)
  from public.course_outlines o
  where o.course_id = latest_outline.course_id
  order by string_to_array(o.course_version, '.')::int[] desc
  limit 1
$$;

grant execute on function public.list_packs(text) to authenticated;
grant execute on function public.content_updates(bigint) to authenticated;
grant execute on function public.latest_outline(text) to authenticated;

-- The private bucket the packs and outlines are stored in. Nothing reads it directly: the
-- Edge Function signs URLs with the service role. CI runs without Storage, so this is skipped
-- when the storage schema is absent.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
      values ('packs', 'packs', false) on conflict (id) do nothing;
  end if;
end
$$;
