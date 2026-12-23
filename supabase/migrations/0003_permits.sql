-- A stolen session could otherwise set a new password through the sign-in service, sign in with it, and pass is_recent.
-- So the password, the email and two-step login change only within 10 minutes of proving who you are.
create table private.permits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  until timestamptz not null
);

create function public.allow_changes() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_recent() then
    raise exception 'sign in again first' using errcode = '42501';
  end if;
  insert into private.permits (user_id, until) values (auth.uid(), now() + interval '10 minutes')
    on conflict (user_id) do update set until = excluded.until;
end $$;
revoke execute on function public.allow_changes() from public, anon;
grant execute on function public.allow_changes() to authenticated;

-- An account without keys has nothing to protect yet.
create function private.need_permit(who uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.accounts where user_id = who)
    and not exists (select 1 from private.permits where user_id = who and until > now()) then
    raise exception 'enter your password first' using errcode = '42501';
  end if;
end $$;

create function private.guard_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password
    or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change) then
    perform private.need_permit(new.id);
  end if;
  return new;
end $$;
create trigger guard_user before update on auth.users
  for each row execute function private.guard_user();

create function private.guard_factor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_permit(new.user_id);
  return new;
end $$;
create trigger guard_factor before insert on auth.mfa_factors
  for each row execute function private.guard_factor();

revoke execute on all functions in schema private from public;
grant execute on function private.is_signed_in() to authenticated;
