import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, MapPin, Ticket } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { EventCard } from "@/components/event-card";
import {
  getPublishedEventBySlug,
  getPublishedEvents
} from "@/lib/supabase/events";

export default async function EventDetailsPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getPublishedEventBySlug(slug);
  if (!event) notFound();

  const allEvents = await getPublishedEvents();
  const related = allEvents
    .filter((item) => item.id !== event.id)
    .sort((a, b) => {
      if (a.category === event.category && b.category !== event.category) return -1;
      if (b.category === event.category && a.category !== event.category) return 1;
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    })
    .slice(0, 3);

  const nowIso = new Date().toISOString();
  const availableTickets = event.tickets.filter(
    (ticket) =>
      ticket.quantityRemaining > 0 &&
      (!ticket.salesStart || ticket.salesStart <= nowIso) &&
      (!ticket.salesEnd || ticket.salesEnd >= nowIso)
  );
  const currencyExponent = ["JPY", "KRW"].includes(event.currency) ? 0 : 2;
  const cheapestMinor = availableTickets.length
    ? Math.min(...availableTickets.map((ticket) => ticket.priceMinor))
    : Math.round(event.priceFrom * 10 ** currencyExponent);

  return (
    <main className="min-h-screen">
      <SiteHeader />
      <section className="container-wide py-10">
        <Link
          href="/events"
          className="mb-7 inline-flex items-center gap-2 text-sm font-bold text-[#6d35e8]"
        >
          <ArrowLeft size={16} /> All events
        </Link>
        <div className="grid gap-8 lg:grid-cols-[1.4fr_.8fr]">
          <div>
            <div className="relative h-[300px] overflow-hidden rounded-[30px] sm:h-[440px]">
              <Image
                src={event.imageUrl}
                alt={event.title}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 65vw"
                className="object-cover"
              />
            </div>
            <span className="mt-7 inline-flex rounded-full bg-[#f0e9ff] px-3 py-1.5 text-xs font-black uppercase tracking-wider text-[#6d35e8]">
              {event.category}
            </span>
            <h1 className="mt-4 text-4xl font-black tracking-[-1.5px] sm:text-5xl">
              {event.title}
            </h1>
            <div className="mt-5 flex flex-wrap gap-5 text-sm font-semibold text-[#777180]">
              <span className="inline-flex items-center gap-2">
                <CalendarDays size={17} /> {event.dateLabel}
              </span>
              <span className="inline-flex items-center gap-2">
                <MapPin size={17} /> {event.venue}, {event.city}, {event.country}
              </span>
            </div>

            <h2 className="mt-10 text-xl font-black">About this event</h2>
            <p className="mt-3 max-w-2xl whitespace-pre-line leading-7 text-[#5f586b]">
              {event.description ||
                "The organizer has not added a full description for this event yet. Check back soon for more details."}
            </p>

            {event.address && (
              <div className="mt-6 rounded-2xl bg-white p-5">
                <p className="text-xs font-black uppercase tracking-wider text-[#8b8298]">
                  Venue address
                </p>
                <p className="mt-2 text-sm font-semibold text-[#5f586b]">
                  {event.address}
                </p>
              </div>
            )}
          </div>

          <aside className="h-fit rounded-[28px] border border-black/[0.07] bg-white p-6 shadow-xl shadow-[#33205d]/[0.06] lg:sticky lg:top-6">
            <p className="text-xs font-black uppercase tracking-wider text-[#898391]">
              Tickets
            </p>
            <p className="mt-2 text-3xl font-black text-[#6d35e8]">
              From{" "}
              {new Intl.NumberFormat("en", {
                style: "currency",
                currency: event.currency,
                maximumFractionDigits: 2
              }).format(cheapestMinor / 10 ** currencyExponent)}
            </p>
            {availableTickets.length ? (
              <div className="mt-5 space-y-2">
                {availableTickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#f8f6fb] px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-bold">{ticket.name}</p>
                      <p className="text-xs text-[#8b8298]">
                        {ticket.quantityRemaining} remaining
                      </p>
                    </div>
                    <strong className="text-[#6d35e8]">
                      {new Intl.NumberFormat("en", {
                        style: "currency",
                        currency: event.currency,
                        maximumFractionDigits: 2
                      }).format(ticket.priceMinor / 10 ** currencyExponent)}
                    </strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                Tickets are not currently on sale. Check back later.
              </p>
            )}
            {availableTickets.length > 0 ? (
              <Link
                href={`/events/${event.slug}/book`}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[#6d35e8] px-5 py-4 text-sm font-extrabold text-white"
              >
                <Ticket size={17} /> Choose tickets
              </Link>
            ) : (
              <span className="mt-5 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-[#cfc6dd] px-5 py-4 text-sm font-extrabold text-white">
                <Ticket size={17} /> Sales closed
              </span>
            )}
            <p className="mt-4 text-xs leading-5 text-[#9891a2]">
              Free events are confirmed instantly. Paid events are only confirmed
              after the payment provider verifies your transaction.
            </p>
          </aside>
        </div>

        {related.length > 0 && (
          <section className="mt-14">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-black">Related events</h2>
              <Link href="/events" className="text-sm font-bold text-[#6d35e8]">
                See all
              </Link>
            </div>
            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((item) => (
                <EventCard key={item.id} event={item} />
              ))}
            </div>
          </section>
        )}
      </section>
    </main>
  );
}
