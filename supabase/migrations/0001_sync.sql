-- Storage for synced data. Everything a student writes is encrypted on their computer first,
-- so `data` and both keys mean nothing to anyone who reads this database.

create schema private;
revoke all on schema private from public, anon, authenticated;

-- New tables and functions are closed until they are opened below.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

create table public.accounts (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- The student's data key, locked with their password and with their recovery code.
  password_key text not null check (length(password_key) between 40 and 400),
  recovery_key text not null check (length(recovery_key) between 40 and 400),
  -- The one before the last password change, in case that change stopped halfway.
  old_password_key text check (length(old_password_key) between 40 and 400),
  version bigint not null default 0,
  bytes bigint not null default 0 check (bytes <= 26214400)
);

create table public.items (
  user_id uuid not null default auth.uid() references public.accounts (user_id) on delete cascade,
  id text not null check (length(id) between 20 and 100),
  data text not null check (length(data) <= 6000000),
  version bigint not null default 0,
  primary key (user_id, id)
);
create index items_changes on public.items (user_id, version);

-- True only for a session that was not signed out elsewhere, and that passed two-step login if the account uses it.
create function private.is_signed_in() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid()
  ) and (
    auth.jwt() ->> 'aal' = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
  )
$$;
revoke execute on function private.is_signed_in() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_signed_in() to authenticated;

alter table public.accounts enable row level security;
alter table public.items enable row level security;

create policy "own account" on public.accounts for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_signed_in()))
  with check (user_id = (select auth.uid()) and (select private.is_signed_in()));
create policy "own items" on public.items for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_signed_in()))
  with check (user_id = (select auth.uid()) and (select private.is_signed_in()));

-- version and bytes are kept by the triggers, so nobody can write them.
grant select on public.accounts, public.items to authenticated;
grant insert (password_key, recovery_key) on public.accounts to authenticated;
grant update (password_key, recovery_key, old_password_key) on public.accounts to authenticated;
grant insert (id, data), update (data), delete on public.items to authenticated;

-- Updating the account row makes one student's writes wait for each other, so a reader never misses a lower number.
create function private.number_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.accounts set version = version + 1 where user_id = new.user_id returning version into new.version;
  return new;
end $$;
create trigger number_item before insert or update on public.items
  for each row execute function private.number_item();

create function private.count_bytes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.accounts
    set bytes = bytes + coalesce(length(new.data), 0) - coalesce(length(old.data), 0)
    where user_id = coalesce(new.user_id, old.user_id);
  return null;
end $$;
create trigger count_bytes after insert or update or delete on public.items
  for each row execute function private.count_bytes();
revoke execute on all functions in schema private from public;
grant execute on function private.is_signed_in() to authenticated;

-- Saves [{id, data, base}] and returns what was saved. An item that changed since `base` is left alone,
-- so a computer that was offline cannot overwrite newer work without having seen it.
create function public.push_items(changes jsonb) returns table (id text, version bigint)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  change record;
begin
  if jsonb_array_length(changes) > 200 then
    raise exception 'too many items';
  end if;
  for change in select * from jsonb_to_recordset(changes) as c (id text, data text, base bigint) order by c.id loop
    if change.base = 0 then
      return query insert into public.items as i (id, data) values (change.id, change.data)
        on conflict (user_id, id) do nothing returning i.id, i.version;
    else
      return query update public.items as i set data = change.data
        where i.user_id = (select auth.uid()) and i.id = change.id and i.version = change.base returning i.id, i.version;
    end if;
  end loop;
end $$;

-- The next three read or change auth tables, so they run with more rights and check who is asking themselves.
create function public.list_devices() returns table (id uuid, device text, signed_in_at timestamptz, last_seen_at timestamptz, is_this boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, left(s.user_agent, 200), s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.updated_at),
         s.id = (auth.jwt() ->> 'session_id')::uuid
  from auth.sessions s
  where s.user_id = auth.uid() and private.is_signed_in()
  order by 4 desc
$$;

create function public.sign_out_device(device_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions s where s.id = device_id and s.user_id = auth.uid() and private.is_signed_in()
$$;

-- A stolen session is not enough: the password must have been entered in the last 10 minutes.
create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_signed_in() or not exists (
    select 1 from jsonb_array_elements(auth.jwt() -> 'amr') m
    where m ->> 'method' = 'password' and to_timestamp((m ->> 'timestamp')::bigint) > now() - interval '10 minutes'
  ) then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on function public.push_items(jsonb), public.list_devices(), public.sign_out_device(uuid), public.delete_account() from public, anon;
grant execute on function public.push_items(jsonb), public.list_devices(), public.sign_out_device(uuid), public.delete_account() to authenticated;
