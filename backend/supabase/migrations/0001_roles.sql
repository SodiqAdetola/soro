-- 0001_roles (T048): roles and the row-level security convention.
--
-- ROLES (data-model.md §2). A user's role comes from the JWT claim app_metadata.role, which only
-- the service role can set: 'learner' (the default, including anonymous users), 'reviewer' or
-- 'admin'. Any other value grants nothing.
--
-- RLS CONVENTION, for every table in every later migration:
--   1. `alter table ... enable row level security;` immediately after `create table`.
--   2. Deny by default. API roles get no privileges on new tables or functions (set below). Each
--      migration grants only what its policies need, explicitly (R-02 finding: grants are
--      needed alongside policies, and this is also the safer default).
--   3. One policy per action and audience, named <table>_<action>_<audience>, for example
--      learner_settings_select_owner. Use `(select auth.uid())` and `(select public.auth_role())`
--      so that Postgres evaluates them once per statement.
--   4. Anonymous users have the `authenticated` database role; a policy that must exclude them
--      checks `public.auth_is_anonymous()`.
--   5. State changes that need more than ownership checks go through security-definer functions
--      that check the role explicitly and set `search_path = ''` (contracts/backend-api.md).
--   6. Every table and policy has a pgTAP test in backend/tests/pgtap/.

-- Deny by default: nothing created by later migrations is reachable through the API until it is
-- granted explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- EXECUTE on functions is granted to PUBLIC globally, and a per-schema rule cannot revoke a global
-- default, so this one is global (for functions created by this role, which runs the migrations).
alter default privileges revoke execute on functions from public;

-- The caller's role: 'learner', 'reviewer' or 'admin'; 'none' for an unknown value, and
-- 'anon' when there is no signed-in user at all.
create function public.auth_role()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when auth.uid() is null then 'anon'
    when coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = '' then 'learner'
    when auth.jwt() -> 'app_metadata' ->> 'role' in ('learner', 'reviewer', 'admin')
      then auth.jwt() -> 'app_metadata' ->> 'role'
    else 'none'
  end
$$;

comment on function public.auth_role() is
  'The caller''s role from app_metadata.role: learner (default), reviewer or admin; none for an unknown value; anon with no user.';

-- Whether the caller is an anonymous user (Supabase anonymous sign-in).
create function public.auth_is_anonymous()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

grant execute on function public.auth_role() to authenticated;
grant execute on function public.auth_is_anonymous() to authenticated;
