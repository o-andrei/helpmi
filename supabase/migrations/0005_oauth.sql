-- Signing in through Google, GitHub or Microsoft proves who someone is, as an emailed code does.
create or replace function private.is_recent() returns boolean
language sql stable set search_path = '' as $$
  select private.is_signed_in() and exists (
    select 1 from jsonb_array_elements(auth.jwt() -> 'amr') m
    where m ->> 'method' in ('password', 'otp', 'recovery', 'oauth')
      and to_timestamp((m ->> 'timestamp')::bigint) > now() - interval '10 minutes'
  )
$$;
