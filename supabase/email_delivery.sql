-- EventSphere email delivery hardening.
-- Run this AFTER supabase/finalize.sql (and all earlier migrations).
-- Safe to run more than once.

-- The reminder cron is executed by the server with the service-role key. The
-- original migration revoked execution from PUBLIC (which includes service_role)
-- but never granted it back, so reminder emails were silently never queued.
grant execute on function public.enqueue_event_reminders() to service_role;

-- Organizers receive a transactional email when a paid/free booking is confirmed
-- for their event. Without this the organizer has to poll the dashboard.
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

create or replace function public.queue_organizer_new_booking_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    insert into public.notification_outbox(user_id, booking_id, event_id, notification_type)
    select e.organizer_id, new.id, new.event_id, 'organizer_new_booking'
    from public.events e
    where e.id = new.event_id
      and e.organizer_id is not null
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists queue_organizer_new_booking_email on public.bookings;
create trigger queue_organizer_new_booking_email
after update of status on public.bookings
for each row execute function public.queue_organizer_new_booking_email();

-- The push worker only supports booking/reminder notifications. Keep ignoring the
-- other transactional types so inserting them cannot violate the push_outbox
-- type constraint (this replaces the push_notifications.sql version).
create or replace function public.queue_push_from_email_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_name text;
begin
  if new.notification_type not in ('booking_confirmed', 'event_reminder') then
    return new;
  end if;
  select title into event_name from public.events where id = new.event_id;
  insert into public.push_outbox(user_id, event_id, notification_type, title, body, url)
  values(
    new.user_id,
    new.event_id,
    new.notification_type,
    case when new.notification_type = 'event_reminder' then 'Your event is coming up' else 'Your booking is confirmed' end,
    case when new.notification_type = 'event_reminder'
      then coalesce(event_name, 'An event') || ' is coming up. Open EventSphere for your ticket details.'
      else 'Your booking for ' || coalesce(event_name, 'your event') || ' is confirmed. Your tickets are ready.'
    end,
    '/tickets'
  );
  return new;
end;
$$;

-- Welcome emails have NULL event/booking ids, so the composite unique constraint
-- cannot deduplicate them (NULLs are distinct). Add a partial unique index after
-- removing any duplicates that may already exist.
delete from public.notification_outbox older
using public.notification_outbox newer
where older.notification_type = 'welcome'
  and newer.notification_type = 'welcome'
  and older.user_id = newer.user_id
  and (older.created_at > newer.created_at
       or (older.created_at = newer.created_at and older.id > newer.id));

create unique index if not exists notification_welcome_dedupe_idx
  on public.notification_outbox(user_id)
  where notification_type = 'welcome';

-- Keep the delivery worker's queue scan fast as the outbox grows.
create index if not exists notification_outbox_delivery_idx
  on public.notification_outbox(status, attempts, created_at);
