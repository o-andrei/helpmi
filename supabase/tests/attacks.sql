-- Tries to get at another student's data. Run it in the SQL editor: every row should say ok = true.
-- Everything happens in one transaction that is rolled back, so it leaves nothing behind.
begin;

create temp table results (n serial, test text, ok boolean, got text) on commit drop;
grant all on results, results_n_seq to authenticated, anon;

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@example.com');
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', now(), now(), 'aal1'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000a', now(), now(), 'aal1'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', now(), now(), 'aal1');

-- Becomes a signed-in student. `x` is the letter, `s` the session number.
create function pg_temp.be(x text, s text default '1', aal text default 'aal1', age int default 0) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000' || x, 'role', 'authenticated', 'aal', aal,
    'session_id', '00000000-0000-0000-0000-0000000000' || x || s,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - age)))::text, true);
$$;
-- Runs a query and answers with its first value, or the error code.
create function pg_temp.try(q text) returns text language plpgsql as $$
declare r text;
begin
  execute q into r;
  return coalesce(r, 'nothing');
exception when others then return sqlstate;
end $$;
create function pg_temp.expect(test text, q text, want text) returns void language plpgsql as $$
declare got text := pg_temp.try(q);
begin
  insert into results (test, ok, got) values (test, got = want, got);
end $$;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select pg_temp.expect('signed out: read items', 'select count(*) from public.items', '42501');
select pg_temp.expect('signed out: read accounts', 'select count(*) from public.accounts', '42501');
select pg_temp.expect('signed out: save', $q$select count(*) from public.push_items('[]')$q$, '42501');
select pg_temp.expect('signed out: list devices', 'select count(*) from public.list_devices()', '42501');
select pg_temp.expect('signed out: delete account', 'select public.delete_account()', '42501');

reset role;
set local role authenticated;
select pg_temp.be('a');
select pg_temp.expect('a makes an account', $q$insert into public.accounts (password_key, recovery_key) values (repeat('p', 60), repeat('r', 60)) returning 'made'$q$, 'made');
select pg_temp.expect('a saves an item', $q$select version from public.push_items(json_build_array(json_build_object('id', repeat('i', 30), 'data', repeat('a', 50), 'base', 0))::jsonb)$q$, '1');
select pg_temp.expect('a reads it', 'select data from public.items', repeat('a', 50));
select pg_temp.expect('bytes are counted', 'select bytes from public.accounts', '180');
select pg_temp.expect('a changes it', $q$select version from public.push_items(json_build_array(json_build_object('id', repeat('i', 30), 'data', repeat('b', 60), 'base', 1))::jsonb)$q$, '2');
select pg_temp.expect('bytes follow the change', 'select bytes from public.accounts', '190');
select pg_temp.expect('an old computer cannot overwrite', $q$select count(*) from public.push_items(json_build_array(json_build_object('id', repeat('i', 30), 'data', repeat('s', 50), 'base', 1))::jsonb)$q$, '0');
select pg_temp.expect('nor by saying it is new', $q$select count(*) from public.push_items(json_build_array(json_build_object('id', repeat('i', 30), 'data', repeat('s', 50), 'base', 0))::jsonb)$q$, '0');
select pg_temp.expect('the newer work is still there', 'select data from public.items', repeat('b', 60));
select pg_temp.expect('a cannot set the counted size', 'update public.accounts set bytes = 0', '42501');
select pg_temp.expect('a cannot save for b', $q$insert into public.items (user_id, id, data) values ('00000000-0000-0000-0000-00000000000b', repeat('x', 30), repeat('x', 50))$q$, '42501');
select pg_temp.expect('too large an item is refused', $q$insert into public.items (id, data) values (repeat('x', 30), repeat('x', 6000001))$q$, '23514');
select pg_temp.expect('too much in total is refused', $q$insert into public.items (id, data) select repeat('x', 30) || n, repeat('x', 5900000) from generate_series(1, 5) n$q$, '23514');
select pg_temp.expect('too many at once is refused', $q$select count(*) from public.push_items((select jsonb_agg('{}'::jsonb) from generate_series(1, 201)))$q$, 'P0001');
select pg_temp.expect('wide letters count as the bytes they are', $q$insert into public.items (id, data) values (repeat('x', 30), repeat('é', 3000001))$q$, '23514');
select pg_temp.expect('nearly empty items are refused', $q$insert into public.items (id, data) values (repeat('x', 30), '')$q$, '23514');
select pg_temp.expect('a cannot change keys directly', $q$update public.accounts set recovery_key = repeat('h', 60)$q$, '42501');
select pg_temp.be('a', '1', 'aal1', 3600);
select pg_temp.expect('a stolen session cannot change the keys', $q$select public.change_keys(repeat('h', 60), repeat('h', 60), repeat('h', 60))$q$, '42501');
select pg_temp.expect('nor clear the old key', 'select public.clear_old_key()', '42501');
select pg_temp.expect('nor get a permit', $q$select public.allow_change('password')$q$, '42501');
select pg_temp.expect('nor read permits', 'select count(*) from private.permits', '42501');
reset role;
select pg_temp.expect('a stolen session cannot set a password', $q$update auth.users set encrypted_password = 'x' where email = 'a@example.com' returning 'changed'$q$, '42501');
select pg_temp.expect('nor an email', $q$update auth.users set email_change = 'x@example.com' where email = 'a@example.com' returning 'changed'$q$, '42501');
select pg_temp.expect('nor add two-step login', $q$insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'totp', 'unverified', now(), now()) returning 'added'$q$, '42501');
select pg_temp.expect('signing in still works', $q$update auth.users set last_sign_in_at = now() where email = 'a@example.com' returning 'changed'$q$, 'changed');
set local role authenticated;
select pg_temp.expect('but it still syncs', 'select count(*) from public.items', '1');
select set_config('request.jwt.claims', replace(current_setting('request.jwt.claims'), '"password"', '"oauth"'), true);
select pg_temp.expect('nor with an old Google sign-in', $q$select public.allow_change('password')$q$, '42501');
select pg_temp.be('a');
select set_config('request.jwt.claims', replace(current_setting('request.jwt.claims'), '"password"', '"oauth"'), true);
select pg_temp.expect('a new Google sign-in counts as proof', 'select public.clear_old_key()', '');
select pg_temp.be('a');
select pg_temp.expect('a changes the password key', $q$select public.change_keys(repeat('q', 60), repeat('p', 60))$q$, '');
select pg_temp.expect('only that key changed, and the old one is kept', $q$select left(password_key, 1) || left(recovery_key, 1) || left(old_password_key, 1) from public.accounts$q$, 'qrp');
select pg_temp.expect('there is no permit for other things', $q$select public.allow_change('all')$q$, '23514');
select pg_temp.expect('a gets a permit', $q$select public.allow_change('password')$q$, '');
reset role;
select pg_temp.expect('it ended every other session', $q$select count(*) from auth.sessions where user_id::text like '%0a'$q$, '1');
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000a', now(), now(), 'aal1');
select pg_temp.expect('it is not for the email', $q$update auth.users set email_change = 'x@example.com' where email = 'a@example.com' returning 'changed'$q$, '42501');
select pg_temp.expect('then the password can change', $q$update auth.users set encrypted_password = 'x' where email = 'a@example.com' returning 'changed'$q$, 'changed');
select pg_temp.expect('but only once', $q$update auth.users set encrypted_password = 'y' where email = 'a@example.com' returning 'changed'$q$, '42501');
set local role authenticated;
select pg_temp.expect('the old key is cleared', 'select public.clear_old_key()', '');
select pg_temp.expect('and is gone', 'select old_password_key from public.accounts', 'nothing');
select pg_temp.expect('a sees only their own devices', 'select count(*) from public.list_devices()', '2');

select pg_temp.be('b');
select pg_temp.expect('b sees no items', 'select count(*) from public.items', '0');
select pg_temp.expect('b sees no accounts', 'select count(*) from public.accounts', '0');
select pg_temp.expect('b cannot change a', $q$with x as (update public.items set data = repeat('h', 50) returning 1) select count(*) from x$q$, '0');
select pg_temp.expect('b cannot delete from a', 'with x as (delete from public.items returning 1) select count(*) from x', '42501');
select pg_temp.expect('b cannot replace the keys of a', $q$with x as (update public.accounts set password_key = repeat('h', 60) returning 1) select count(*) from x$q$, '42501');
select pg_temp.expect('b changes only their own keys', $q$select public.change_keys(repeat('h', 60), repeat('h', 60), repeat('h', 60))$q$, '');
select pg_temp.expect('b tries to sign a out', $q$select public.sign_out_device('00000000-0000-0000-0000-0000000000a2')$q$, 'nothing');
select pg_temp.expect('b cannot read the users table', 'select count(*) from auth.users', '42501');
select pg_temp.expect('b cannot read sessions', 'select count(*) from auth.sessions', '42501');

-- A token that names somebody else's session.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1","session_id":"00000000-0000-0000-0000-0000000000b1"}', true);
select pg_temp.expect('a session of another student does not count', 'select count(*) from public.items', '0');

select pg_temp.be('a');
select pg_temp.expect('the keys of a are as they were', $q$select left(password_key, 1) || left(recovery_key, 1) from public.accounts$q$, 'qr');
select pg_temp.expect('a still has both devices', 'select count(*) from public.list_devices()', '2');
select pg_temp.expect('a signs the second one out', $q$select public.sign_out_device('00000000-0000-0000-0000-0000000000a2')$q$, 'nothing');
select pg_temp.be('a', '2');
select pg_temp.expect('a signed-out device is cut off at once', 'select count(*) from public.items', '0');

reset role;
insert into private.permits (user_id, until, action) values ('00000000-0000-0000-0000-00000000000a', now() + interval '1 minute', 'two-step');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'totp', 'verified', now(), now());
select pg_temp.expect('two-step login: a stolen session cannot remove it', $q$with x as (delete from auth.mfa_factors where user_id::text like '%0a' returning 1) select count(*) from x$q$, '42501');
set local role authenticated;
select pg_temp.be('a');
select pg_temp.expect('two-step login: a password alone shows nothing', 'select count(*) from public.items', '0');
select pg_temp.expect('two-step login: nor deletes the account', 'select public.delete_account()', '42501');
select pg_temp.be('a', '1', 'aal2');
select pg_temp.expect('two-step login: with the code it works', 'select count(*) from public.items', '1');

select pg_temp.be('a', '1', 'aal2', 3600);
select pg_temp.expect('deleting needs a recent password', 'select public.delete_account()', '42501');
select pg_temp.be('a', '1', 'aal2');
select pg_temp.expect('deleting works with one', 'select public.delete_account()', '');
reset role;
select pg_temp.expect('nothing of a is left', $q$select (select count(*) from public.items where user_id = '00000000-0000-0000-0000-00000000000a') + (select count(*) from public.accounts where user_id = '00000000-0000-0000-0000-00000000000a') + (select count(*) from auth.sessions where user_id = '00000000-0000-0000-0000-00000000000a')$q$, '0');
select pg_temp.expect('b is untouched', $q$select count(*) from auth.users where email = 'b@example.com'$q$, '1');
select pg_temp.expect('every table is locked by row', $q$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$q$, '0');

select json_build_object('passed', count(*) filter (where ok), 'failed', coalesce(json_agg(json_build_object('test', test, 'got', got)) filter (where ok is not true), '[]')) as result from results;
rollback;
