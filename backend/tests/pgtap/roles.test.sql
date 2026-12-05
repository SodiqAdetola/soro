-- T048, T049: the role helper and the deny-by-default convention (0001_roles.sql).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- No signed-in user.
select is(public.auth_role(), 'anon', 'no JWT: anon');

set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select is(public.auth_role(), 'learner', 'a user with no app_metadata.role is a learner');
select is(public.auth_is_anonymous(), false, 'is_anonymous defaults to false');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","is_anonymous":true,"app_metadata":{}}', true);
select is(public.auth_role(), 'learner', 'an anonymous user is a learner');
select is(public.auth_is_anonymous(), true, 'is_anonymous is read from the JWT');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","app_metadata":{"role":"reviewer"}}', true);
select is(public.auth_role(), 'reviewer', 'reviewer');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","app_metadata":{"role":"admin"}}', true);
select is(public.auth_role(), 'admin', 'admin');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","app_metadata":{"role":"superuser"}}', true);
select is(public.auth_role(), 'none', 'an unknown role grants nothing');

-- Deny by default: a table or function created later is not reachable by the API roles.
reset role;
create table public.zz_probe (x int);
create function public.zz_probe_fn() returns int language sql as 'select 1';
select ok(not has_table_privilege('authenticated', 'public.zz_probe', 'select'), 'new tables: no privileges for authenticated');
select ok(not has_table_privilege('anon', 'public.zz_probe', 'select'), 'new tables: no privileges for anon');
select ok(not has_function_privilege('anon', 'public.zz_probe_fn()', 'execute'), 'new functions: no execute for anon');

select * from finish();
rollback;
