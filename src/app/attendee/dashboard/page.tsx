import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  MapPin,
  Ticket
} from "lucide-react";
import { DashboardNav } from "@/components/dashboard-nav";
import { EventCard } from "@/components/event-card";
import { createClient } from "@/lib/supabase/server";
import { getPublishedEvents } from "@/lib/supabase/events";

type TicketRow = {
  id: string;
  status: string;
  ticket_type_name: string;
  created_at: string;
  event_id: string;
  events:
    | {
        title: string;
        slug: string;
        starts_at: string;
        venue_name: string;
        city: string;
        country: string;
      }
    | null;
};

type BookingRow = {
  id: string;
  reference: string;
  status: string;
  currency: string;
  currency_exponent: number;
  total_minor: number;
  created_at: string;
  event_id: string;
};

type PaymentRow = {
  id: string;
  amount_minor: number;
  currency: string;
  status: string;
  created_at: string;
  booking_id: string;
};

export default async function AttendeeDashboardPage() {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/attendee/dashboard");

  const [{ data: profile }, { data: ticketRows }, { data: bookingRows }, { data: paymentRows }, recommended] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("full_name, role, avatar_url")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("issued_tickets")
        .select(
          "id,status,ticket_type_name,created_at,event_id,events(title,slug,starts_at,venue_name,city,country)"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("bookings")
        .select(
          "id,reference,status,currency,currency_exponent,total_minor,created_at,event_id"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("payments")
        .select("id,amount_minor,currency,status,created_at,booking_id")
        .order("created_at", { ascending: false })
        .limit(6),
      getPublishedEvents()
    ]);

  const tickets = (ticketRows ?? []) as unknown as TicketRow[];
  const bookings = (bookingRows ?? []) as BookingRow[];
  const payments = (paymentRows ?? []) as PaymentRow[];
  const nowIso = new Date().toISOString();
  const name =
    profile?.full_name?.split(" ")[0] || user.email?.split("@")[0] || "there";

  const upcoming = tickets.filter(
    (ticket) => ticket.events && ticket.events.starts_at >= nowIso
  );
  const past = tickets.filter(
    (ticket) => ticket.events && ticket.events.starts_at < nowIso
  );
  const eventIds = new Set(tickets.map((ticket) => ticket.event_id));
  const recommendations = recommended
    .filter((event) => !eventIds.has(event.id))
    .slice(0, 3);
  const confirmedBookings = bookings.filter(
    (booking) => booking.status === "confirmed"
  ).length;

  return (
    <main className="min-h-screen bg-[#fffdf9]">
      <DashboardNav role="attendee" name={profile?.full_name} />
      <div className="mx-auto max-w-6xl px-5 py-10">
        <section className="overflow-hidden rounded-[30px] bg-[#211832] px-7 py-9 text-white sm:px-10">
          <p className="text-xs font-black uppercase tracking-[.2em] text-[#d4bfff]">
            Your event life, in one place
          </p>
          <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
            Welcome back, {name}.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-white/65">
            Track your tickets, discover new experiences and manage every booking.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/events"
              className="rounded-full bg-[#d9f66f] px-5 py-3 text-sm font-black text-[#211832]"
            >
              Discover events
            </Link>
            <Link
              href="/tickets"
              className="rounded-full border border-white/20 px-5 py-3 text-sm font-bold text-white"
            >
              View my tickets
            </Link>
            <Link
              href="/organizer/apply"
              className="rounded-full border border-white/20 px-5 py-3 text-sm font-bold text-white"
            >
              Become an organizer
            </Link>
          </div>
        </section>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Tickets purchased" value={tickets.length} icon={<Ticket size={18} />} />
          <Stat label="Upcoming events" value={upcoming.length} icon={<CalendarDays size={18} />} />
          <Stat label="Events attended" value={past.length} icon={<MapPin size={18} />} />
          <Stat label="Confirmed bookings" value={confirmedBookings} icon={<CreditCard size={18} />} />
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
          <section>
            <SectionHeader title="Upcoming events" href="/tickets" link="All tickets" />
            {upcoming.length ? (
              <div className="mt-4 space-y-3">
                {upcoming.slice(0, 4).map((ticket) => (
                  <Link
                    key={ticket.id}
                    href={`/events/${ticket.events?.slug}`}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-[#eee9f2] bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-widest text-[#8b8298]">
                        {ticket.ticket_type_name}
                      </p>
                      <h3 className="mt-1 truncate font-extrabold">
                        {ticket.events?.title ?? "Event"}
                      </h3>
                      <p className="mt-1 text-sm text-[#777180]">
                        {ticket.events
                          ? new Date(ticket.events.starts_at).toLocaleString()
                          : ""}{" "}
                        · {ticket.events?.city}
                      </p>
                    </div>
                    <ArrowRight size={18} className="shrink-0 text-[#6d35e8]" />
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyCard
                title="No upcoming events yet"
                text="Book your next experience and it will appear here with your tickets."
                href="/events"
                cta="Explore events"
              />
            )}

            <div className="mt-8">
              <SectionHeader title="Recent bookings" href="/bookings" link="All bookings" />
              {bookings.length ? (
                <div className="mt-4 overflow-hidden rounded-2xl border border-[#eee9f2] bg-white">
                  {bookings.slice(0, 4).map((booking) => (
                    <Link
                      key={booking.id}
                      href={`/bookings/${booking.id}`}
                      className="flex items-center justify-between gap-3 border-b border-[#f0edf3] p-4 text-sm last:border-0 hover:bg-[#faf8fc]"
                    >
                      <div>
                        <p className="font-bold">{booking.reference}</p>
                        <p className="text-xs text-[#777180]">
                          {new Date(booking.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-extrabold text-[#6d35e8]">
                          {formatMoney(
                            booking.total_minor,
                            booking.currency,
                            booking.currency_exponent
                          )}
                        </p>
                        <p className="text-xs capitalize text-[#777180]">
                          {booking.status}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-2xl bg-white p-5 text-sm text-[#777180]">
                  You have no bookings yet.
                </p>
              )}
            </div>
          </section>

          <section>
            <SectionHeader title="Recent transactions" href="/bookings" link="Bookings" />
            {payments.length ? (
              <div className="mt-4 space-y-3">
                {payments.map((payment) => (
                  <div
                    key={payment.id}
                    className="rounded-2xl border border-[#eee9f2] bg-white p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-extrabold">
                        {formatMoney(payment.amount_minor, payment.currency, 2)}
                      </p>
                      <span className="rounded-full bg-[#f3eff9] px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#6d35e8]">
                        {payment.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#777180]">
                      {new Date(payment.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-2xl bg-white p-5 text-sm text-[#777180]">
                Payments will appear here after checkout.
              </p>
            )}

            <div className="mt-8 rounded-2xl bg-[#f6f1ff] p-5">
              <h2 className="font-black">Want to host your own events?</h2>
              <p className="mt-2 text-sm leading-6 text-[#5f586b]">
                Apply for organizer access. Our team reviews every application
                before approving.
              </p>
              <Link
                href="/organizer/apply"
                className="mt-4 inline-flex rounded-full bg-[#6d35e8] px-5 py-3 text-sm font-bold text-white"
              >
                Become an organizer
              </Link>
            </div>
          </section>
        </div>

        {recommendations.length > 0 && (
          <section className="mt-12">
            <SectionHeader title="Recommended for you" href="/events" link="See all" />
            <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {recommendations.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function Stat({
  label,
  value,
  icon
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#eee9f2] bg-white p-5">
      <div className="flex items-center justify-between text-[#777180]">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-[#6d35e8]">{icon}</span>
      </div>
      <p className="mt-3 text-3xl font-black">{value}</p>
    </div>
  );
}

function SectionHeader({
  title,
  href,
  link
}: {
  title: string;
  href: string;
  link: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-black">{title}</h2>
      <Link href={href} className="text-xs font-extrabold text-[#6d35e8]">
        {link} →
      </Link>
    </div>
  );
}

function EmptyCard({
  title,
  text,
  href,
  cta
}: {
  title: string;
  text: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="mt-4 rounded-2xl border border-dashed border-[#d8cde9] bg-white p-8 text-center">
      <h3 className="font-extrabold">{title}</h3>
      <p className="mx-auto mt-2 max-w-sm text-sm text-[#777180]">{text}</p>
      <Link
        href={href}
        className="mt-4 inline-flex rounded-full bg-[#6d35e8] px-5 py-3 text-sm font-bold text-white"
      >
        {cta}
      </Link>
    </div>
  );
}

function formatMoney(minor: number, currency: string, exponent: number) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: exponent
  }).format(Number(minor) / 10 ** exponent);
}
