
-- EventSphere M12.2
-- Organizer application workflow
-- Run after auth.sql and admin.sql.

create table if not exists public.organizer_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_name text not null,
  website text,
  experience text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists organizer_applications_status_created_idx
  on public.organizer_applications(status, created_at desc);

create index if not exists organizer_applications_user_idx
  on public.organizer_applications(user_id, created_at desc);

create unique index if not exists organizer_applications_one_pending_per_user
  on public.organizer_applications(user_id)
  where status = 'pending';

alter table public.organizer_applications
  enable row level security;

drop policy if exists
  "Users can view their own organizer applications"
  on public.organizer_applications;

create policy "Users can view their own organizer applications"
  on public.organizer_applications
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists
  "Attendees can submit organizer applications"
  on public.organizer_applications;

create policy "Attendees can submit organizer applications"
  on public.organizer_applications
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'attendee'
    )
  );

-- No client update/delete policy.
-- Reviews happen through an administrator-only RPC.

create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id then
    raise exception 'Profile owner cannot be changed';
  end if;

  if new.role <> old.role
     and auth.uid() is not null
     and current_setting('app.admin_role_change', true)
       is distinct from 'true' then
    raise exception 'Account role changes require an administrator';
  end if;

  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_count integer;
begin
  if not exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_role not in ('attendee', 'organizer', 'admin') then
    raise exception 'Invalid role';
  end if;

  if p_user_id = auth.uid() and p_role <> 'admin' then
    raise exception 'You cannot remove your own administrator role';
  end if;

  perform set_config('app.admin_role_change', 'true', true);

  update public.profiles
  set role = p_role,
      updated_at = now()
  where id = p_user_id;

  get diagnostics updated_count = row_count;

  perform set_config('app.admin_role_change', 'false', true);

  if updated_count = 0 then
    raise exception 'User profile not found';
  end if;
end;
$$;

revoke all on function public.admin_set_user_role(uuid, text)
  from public, anon;

grant execute on function public.admin_set_user_role(uuid, text)
  to authenticated;

-- Administrator organizer application review.
-- Application decision, role promotion and audit log are atomic.

create or replace function public.admin_review_organizer_application(
  p_application_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  applicant_id uuid;
  old_status text;
  role_updated integer;
  clean_note text :=
    nullif(left(trim(coalesce(p_admin_note, '')), 1000), '');
begin
  if not exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid application decision';
  end if;

  select user_id, status
  into applicant_id, old_status
  from public.organizer_applications
  where id = p_application_id
  for update;

  if applicant_id is null or old_status <> 'pending' then
    raise exception 'Application not found or already reviewed';
  end if;

  update public.organizer_applications
  set status = p_decision,
      admin_note = clean_note,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  where id = p_application_id;

  if p_decision = 'approved' then
    perform set_config('app.admin_role_change', 'true', true);

    update public.profiles
    set role = 'organizer',
        updated_at = now()
    where id = applicant_id;

    get diagnostics role_updated = row_count;

    perform set_config('app.admin_role_change', 'false', true);

    if role_updated = 0 then
      raise exception 'Applicant profile not found';
    end if;
  end if;

  insert into public.admin_audit_logs(
    actor_id,
    action,
    target_type,
    target_id,
    details
  )
  values (
    auth.uid(),
    'organizer_application.' || p_decision,
    'organizer_application',
    p_application_id::text,
    jsonb_build_object(
      'applicant_id', applicant_id,
      'admin_note', clean_note
    )
  );
end;
$$;

revoke all on function public.admin_review_organizer_application(
  uuid, text, text
) from public, anon;

grant execute on function public.admin_review_organizer_application(
  uuid, text, text
) to authenticated;
