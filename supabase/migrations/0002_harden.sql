-- True when the password, or a code from the account's email, was entered in the last 10 minutes.
-- A stolen session cannot pass this, because refreshing a session does not renew it.
create function private.is_recent() returns boolean
language sql stable set search_path = '' as $$
  select private.is_signed_in() and exists (
    select 1 from jsonb_array_elements(auth.jwt() -> 'amr') m
    where m ->> 'method' in ('password', 'otp', 'recovery')
      and to_timestamp((m ->> 'timestamp')::bigint) > now() - interval '10 minutes'
  )
$$;
revoke execute on function private.is_recent() from public;

-- Keys change only through change_keys. Items are never deleted by the app: a deletion is an encrypted item too.
revoke update on public.accounts from authenticated;
revoke update (password_key, recovery_key, old_password_key) on public.accounts from authenticated;
revoke delete on public.items from authenticated;

-- Leaves alone what is null. `kept_password_key` opens with the password that still works, in case the change
-- stops before the password itself is changed. It stays until clear_old_key.
create function public.change_keys(new_password_key text default null, kept_password_key text default null, new_recovery_key text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_recent() then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  update public.accounts set
    old_password_key = coalesce(kept_password_key, old_password_key),
    password_key = coalesce(new_password_key, password_key),
    recovery_key = coalesce(new_recovery_key, recovery_key)
  where user_id = auth.uid();
end $$;

create function public.clear_old_key() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_recent() then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  update public.accounts set old_password_key = null where user_id = auth.uid();
end $$;

create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_recent() then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on function public.change_keys(text, text, text), public.clear_old_key() from public, anon;
grant execute on function public.change_keys(text, text, text), public.clear_old_key() to authenticated;

-- Real bytes, and a price for each item, so many tiny ones cannot slip under the limit.
alter table public.items
  drop constraint items_data_check,
  drop constraint items_id_check,
  add constraint items_data_check check (octet_length(data) between 40 and 6000000),
  add constraint items_id_check check (octet_length(id) between 20 and 100);

create or replace function private.count_bytes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.accounts
    set bytes = bytes
      + coalesce(octet_length(new.data) + octet_length(new.id) + 100, 0)
      - coalesce(octet_length(old.data) + octet_length(old.id) + 100, 0)
    where user_id = coalesce(new.user_id, old.user_id);
  return null;
end $$;
