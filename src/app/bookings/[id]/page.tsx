import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckoutButtons } from "@/components/payments/checkout-buttons";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { createClient } from "@/lib/supabase/server";
import { cancelBookingAction } from "../actions";

export default async function BookingDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; free?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/bookings/${id}`);

  const { data: booking } = await supabase
    .from("bookings")
    .select(
      "id,reference,status,currency,currency_exponent,total_minor,expires_at,created_at,event_id"
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!booking) notFound();

  const [{ data: event }, { data: items }, { data: payments }] =
    await Promise.all([
      supabase
        .from("events")
        .select("title,slug,starts_at,venue_name,city,country")
        .eq("id", booking.event_id)
        .maybeSingle(),
      supabase
        .from("booking_items")
        .select("ticket_name,unit_price_minor,quantity,line_total_minor")
        .eq("booking_id", id),
      supabase
        .from("payments")
        .select("provider,status,provider_reference,created_at")
        .eq("booking_id", id)
        .order("created_at", { ascending: false })
    ]);

  const money = (minor: number) =>
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: booking.currency,
      maximumFractionDigits: booking.currency_exponent
    }).format(minor / 10 ** booking.currency_exponent);

  const nowMs = Date.parse(new Date().toISOString());
  const expired =
    booking.status === "pending" && Date.parse(booking.expires_at) <= nowMs;
  const status = expired
    ? "Reservation expired"
    : booking.status === "pending"
      ? "Awaiting payment"
      : booking.status.charAt(0).toUpperCase() + booking.status.slice(1);

  return (
    <main className="min-h-screen bg-[#fffdf9] px-5 py-12">
      <div className="mx-auto max-w-2xl">
        <Link href="/bookings" className="text-sm font-bold text-[#6d35e8]">
          ← My bookings
        </Link>

        {query.error && (
          <p className="mt-5 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
            {query.error}
          </p>
        )}
        {query.free === "1" && (
          <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            Your free booking is confirmed. Your tickets have been issued.
          </p>
        )}

        <section className="mt-6 rounded-3xl border border-black/5 bg-white p-7 shadow-sm">
          <p className="text-xs font-black uppercase tracking-widest text-[#8b8298]">
            Booking reference
          </p>
          <h1 className="mt-2 text-2xl font-black">{booking.reference}</h1>
          <p className="mt-2 inline-flex rounded-full bg-[#f2edff] px-3 py-1 text-xs font-bold text-[#6d35e8]">
            {status}
          </p>

          <h2 className="mt-7 text-xl font-black">{event?.title ?? "Event"}</h2>
          <p className="mt-1 text-sm text-[#777180]">
            {event?.venue_name}, {event?.city}, {event?.country}
          </p>

          <div className="mt-6 space-y-3">
            {items?.map((item, index) => (
              <div
                key={index}
                className="flex justify-between gap-4 border-b border-black/5 pb-3 text-sm"
              >
                <span>
                  {item.ticket_name} × {item.quantity}
                </span>
                <strong>{money(Number(item.line_total_minor))}</strong>
              </div>
            ))}
          </div>
          <div className="mt-5 flex justify-between text-lg font-black">
            <span>Total</span>
            <span>{money(Number(booking.total_minor))}</span>
          </div>

          {booking.status === "confirmed" && (
            <div className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
              Payment verified and tickets issued.{" "}
              <Link href="/tickets" className="font-extrabold underline">
                View your tickets
              </Link>
              .
            </div>
          )}

          {booking.status === "pending" && !expired && Number(booking.total_minor) > 0 && (
            <>
              <p className="mt-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                Complete payment before{" "}
                {new Date(booking.expires_at).toLocaleString()} to secure your
                tickets.
              </p>
              <CheckoutButtons
                bookingId={booking.id}
                currency={booking.currency}
              />
            </>
          )}

          {booking.status === "pending" && !expired && (
            <form action={cancelBookingAction} className="mt-4">
              <input type="hidden" name="booking_id" value={booking.id} />
              <PendingSubmitButton
                pendingText="Cancelling..."
                className="w-full rounded-full border border-rose-200 px-5 py-3 text-sm font-bold text-rose-700"
              >
                Cancel reservation
              </PendingSubmitButton>
            </form>
          )}

          {payments?.length ? (
            <div className="mt-6 rounded-xl bg-[#f8f6fb] p-4">
              <p className="text-xs font-black uppercase tracking-wider text-[#8b8298]">
                Payment attempts
              </p>
              <div className="mt-2 space-y-1 text-sm">
                {payments.map((payment) => (
                  <p key={payment.provider_reference} className="flex justify-between gap-3">
                    <span className="capitalize">
                      {payment.provider} · {payment.status}
                    </span>
                    <span className="text-[#777180]">
                      {new Date(payment.created_at).toLocaleDateString()}
                    </span>
                  </p>
                ))}
              </div>
            </div>
          ) : null}

          <Link
            href={event?.slug ? `/events/${event.slug}` : "/events"}
            className="mt-7 inline-flex rounded-full bg-[#6d35e8] px-6 py-3 text-sm font-bold text-white"
          >
            View event
          </Link>
        </section>
      </div>
    </main>
  );
}
