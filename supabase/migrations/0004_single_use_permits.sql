-- A permit is for one kind of change, works once, and lasts a minute. Getting one ends every other session,
-- because the sign-in service does not tell the triggers below which session is asking.
drop function public.allow_changes();
delete from private.permits;
alter table private.permits add column action text not null check (action in ('password', 'email', 'two-step'));

create function public.allow_change(action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_recent() then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  delete from auth.sessions where user_id = auth.uid() and id <> (auth.jwt() ->> 'session_id')::uuid;
  insert into private.permits (user_id, until, action) values (auth.uid(), now() + interval '1 minute', allow_change.action)
    on conflict (user_id) do update set until = excluded.until, action = excluded.action;
end $$;
revoke execute on function public.allow_change(text) from public, anon;
grant execute on function public.allow_change(text) to authenticated;

create function private.use_permit(who uuid, wanted text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- An account without keys has nothing to protect yet.
  if not exists (select 1 from public.accounts where user_id = who) then return; end if;
  delete from private.permits where user_id = who and action = wanted and until > now();
  if not found then
    raise exception 'enter your password first' using errcode = '42501';
  end if;
end $$;

create or replace function private.guard_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    perform private.use_permit(new.id, 'password');
  end if;
  if coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change then
    perform private.use_permit(new.id, 'email');
  end if;
  return new;
end $$;

create or replace function private.guard_factor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.use_permit(new.user_id, 'two-step');
    return new;
  end if;
  -- Deleting the whole account takes its factors along.
  if old.status = 'verified' and exists (select 1 from auth.users where id = old.user_id) then
    perform private.use_permit(old.user_id, 'two-step');
  end if;
  return old;
end $$;
create trigger guard_factor_removal before delete on auth.mfa_factors
  for each row execute function private.guard_factor();

drop function private.need_permit(uuid);
revoke execute on all functions in schema private from public;
grant execute on function private.is_signed_in() to authenticated;
