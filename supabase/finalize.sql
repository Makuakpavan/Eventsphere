-- EventSphere: attendee booking completion and organizer event controls.
-- Run last, after tickets.sql, payments.sql, notifications_analytics.sql,
-- admin.sql, organizer_applications.sql and push_notifications.sql.

-- Free reservations are confirmed without a payment provider. The database
-- re-checks ownership, expiry and the zero balance before issuing tickets.
create or replace function public.confirm_free_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select * into b
  from public.bookings
  where id = p_booking_id
  for update;

  if b.id is null then
    raise exception 'Booking not found';
  end if;

  if b.user_id <> auth.uid() then
    raise exception 'You can only confirm your own booking';
  end if;

  if b.status = 'confirmed' then
    return;
  end if;

  if b.status <> 'pending' or b.expires_at <= now() then
    raise exception 'This reservation has expired';
  end if;

  if b.total_minor <> 0 then
    raise exception 'This booking requires payment';
  end if;

  update public.bookings
  set status = 'confirmed', updated_at = now()
  where id = b.id;
end;
$$;

revoke all on function public.confirm_free_booking(uuid) from public, anon;
grant execute on function public.confirm_free_booking(uuid) to authenticated;

-- Organizers can publish, unpublish (draft) or cancel their own events.
-- Administrators can change any event. Event ownership is verified in the
-- database so a forged request cannot modify another organizer's event.
create or replace function public.set_event_status(
  p_event_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_owner uuid;
  v_count integer;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role not in ('organizer', 'admin') then
    raise exception 'Organizer access required';
  end if;

  if p_status not in ('draft', 'published', 'pending', 'cancelled') then
    raise exception 'Invalid event status';
  end if;

  select organizer_id into v_owner from public.events where id = p_event_id;
  if v_owner is null then
    raise exception 'Event not found';
  end if;

  if v_role <> 'admin' and v_owner <> auth.uid() then
    raise exception 'You can only manage your own events';
  end if;

  if v_role = 'organizer' and p_status = 'pending' then
    raise exception 'Use the review workflow to submit events';
  end if;

  update public.events
  set status = p_status, updated_at = now()
  where id = p_event_id;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Event not found';
  end if;
end;
$$;

revoke all on function public.set_event_status(uuid, text) from public, anon;
grant execute on function public.set_event_status(uuid, text) to authenticated;

-- Attendees may cancel their own pending reservation before expiry.
create or replace function public.cancel_my_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null or b.user_id <> auth.uid() then
    raise exception 'Booking not found';
  end if;

  if b.status <> 'pending' then
    raise exception 'Only pending reservations can be cancelled';
  end if;

  update public.bookings
  set status = 'cancelled', updated_at = now()
  where id = b.id;

  update public.ticket_types t
  set quantity_sold = greatest(0, t.quantity_sold - x.qty),
      updated_at = now()
  from (
    select ticket_type_id, sum(quantity)::integer as qty
    from public.booking_items
    where booking_id = b.id
    group by ticket_type_id
  ) x
  where t.id = x.ticket_type_id;
end;
$$;

revoke all on function public.cancel_my_booking(uuid) from public, anon;
grant execute on function public.cancel_my_booking(uuid) to authenticated;

-- Expanded transactional emails.
alter table public.notification_outbox
  add column if not exists payload jsonb not null default '{}'::jsonb;

alter table public.notification_outbox
  drop constraint if exists notification_outbox_notification_type_check;

alter table public.notification_outbox
  add constraint notification_outbox_notification_type_check
  check (notification_type in (
    'welcome',
    'booking_confirmed',
    'booking_cancelled',
    'event_reminder',
    'event_cancelled',
    'organizer_application_submitted',
    'organizer_application_approved',
    'organizer_application_rejected',
    'organizer_new_booking'
  ));

-- The reminder cron runs with the service-role key. notifications_analytics.sql
-- revokes PUBLIC/anon/authenticated execution, so grant it back explicitly.
grant execute on function public.enqueue_event_reminders() to service_role;

create or replace function public.queue_welcome_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notification_outbox(user_id, notification_type)
  values (new.id, 'welcome')
  on conflict do nothing;
  return new;
end; $$;
drop trigger if exists queue_welcome_on_profile on public.profiles;
create trigger queue_welcome_on_profile after insert on public.profiles
for each row execute function public.queue_welcome_email();

create or replace function public.queue_organizer_application_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notification_outbox(user_id, notification_type, payload)
    values (new.user_id, 'organizer_application_submitted',
      jsonb_build_object('organization_name', new.organization_name))
    on conflict do nothing;
  elsif new.status is distinct from old.status then
    insert into public.notification_outbox(user_id, notification_type, payload)
    values (new.user_id,
      case new.status
        when 'approved' then 'organizer_application_approved'
        when 'rejected' then 'organizer_application_rejected'
        else 'organizer_application_submitted'
      end,
      jsonb_build_object(
        'organization_name', new.organization_name,
        'admin_note', new.admin_note
      ))
    on conflict do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists queue_organizer_application_email on public.organizer_applications;
create trigger queue_organizer_application_email
after insert or update of status on public.organizer_applications
for each row execute function public.queue_organizer_application_email();

create or replace function public.queue_event_cancellation_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    insert into public.notification_outbox(user_id, booking_id, event_id, notification_type)
    select b.user_id, b.id, b.event_id, 'event_cancelled'
    from public.bookings b
    where b.event_id = new.id and b.status = 'confirmed'
    on conflict do nothing;

    update public.issued_tickets
    set status = 'cancelled'
    where event_id = new.id and status = 'valid';
  end if;
  return new;
end; $$;
drop trigger if exists queue_event_cancellation_email on public.events;
create trigger queue_event_cancellation_email
after update of status on public.events
for each row execute function public.queue_event_cancellation_email();

create or replace function public.queue_booking_cancellation_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    insert into public.notification_outbox(user_id, booking_id, event_id, notification_type)
    values (new.user_id, new.id, new.event_id, 'booking_cancelled')
    on conflict do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists queue_booking_cancellation_email on public.bookings;
create trigger queue_booking_cancellation_email
after update of status on public.bookings
for each row execute function public.queue_booking_cancellation_email();

-- Notify the event organizer when a booking is confirmed.
create or replace function public.queue_organizer_new_booking_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    insert into public.notification_outbox(user_id, booking_id, event_id, notification_type)
    select e.organizer_id, new.id, new.event_id, 'organizer_new_booking'
    from public.events e
    where e.id = new.event_id and e.organizer_id is not null
    on conflict do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists queue_organizer_new_booking_email on public.bookings;
create trigger queue_organizer_new_booking_email
after update of status on public.bookings
for each row execute function public.queue_organizer_new_booking_email();

-- Include currency precision so analytics totals render correctly.
drop function if exists public.get_organizer_analytics();
create or replace function public.get_organizer_analytics()
returns table(event_id uuid,event_title text,event_status text,tickets_issued bigint,tickets_checked_in bigint,revenue_minor bigint,currency char(3),currency_exponent integer)
language plpgsql security definer set search_path='' as $$
declare v_role text;
begin
 select role into v_role from public.profiles where id=auth.uid();
 if v_role not in ('organizer','admin') then raise exception 'Organizer access required'; end if;
 return query
 select e.id,e.title,e.status,
  coalesce((select count(*) from public.issued_tickets it where it.event_id=e.id),0)::bigint,
  coalesce((select count(*) from public.issued_tickets it where it.event_id=e.id and it.status='used'),0)::bigint,
  coalesce((select sum(b.total_minor) from public.bookings b where b.event_id=e.id and b.status='confirmed'),0)::bigint,
  e.currency,
  e.currency_exponent
 from public.events e
 where v_role='admin' or e.organizer_id=auth.uid()
 order by e.created_at desc;
end; $$;
revoke all on function public.get_organizer_analytics() from public,anon;
grant execute on function public.get_organizer_analytics() to authenticated;

-- Push delivery only supports booking and reminder notifications. Ignore the
-- additional transactional email types so their outbox rows can be inserted
-- without violating the push_outbox type constraint.
create or replace function public.queue_push_from_email_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_name text;
begin
  if new.notification_type not in ('booking_confirmed', 'event_reminder') then
    return new;
  end if;
  select title into event_name from public.events where id = new.event_id;
  insert into public.push_outbox(user_id,event_id,notification_type,title,body,url)
  values(
    new.user_id,
    new.event_id,
    new.notification_type,
    case when new.notification_type='event_reminder' then 'Your event is coming up' else 'Your booking is confirmed' end,
    case when new.notification_type='event_reminder'
      then coalesce(event_name,'An event') || ' is coming up. Open EventSphere for your ticket details.'
      else 'Your booking for ' || coalesce(event_name,'your event') || ' is confirmed. Your tickets are ready.'
    end,
    '/tickets'
  );
  return new;
end; $$;
