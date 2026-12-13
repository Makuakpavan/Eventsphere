import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type BookingRow = {
  id: string;
  reference: string;
  status: string;
  currency: string;
  currency_exponent: number;
  total_minor: number;
  created_at: string;
  event_id: string;
  user_id: string;
};

export default async function OrganizerBookingsPage() {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/organizer/bookings");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || !["organizer", "admin"].includes(profile.role)) {
    redirect("/account");
  }

  const admin = createAdminClient();
  let eventQuery = admin.from("events").select("id,title,currency");
  if (profile.role !== "admin") eventQuery = eventQuery.eq("organizer_id", user.id);
  const { data: events } = await eventQuery;
  const eventMap = new Map((events ?? []).map((event) => [event.id, event]));
  const eventIds = [...eventMap.keys()];

  const { data: bookingData } = eventIds.length
    ? await admin
        .from("bookings")
        .select(
          "id,reference,status,currency,currency_exponent,total_minor,created_at,event_id,user_id"
        )
        .in("event_id", eventIds)
        .order("created_at", { ascending: false })
        .limit(300)
    : { data: [] as BookingRow[] };

  const bookings = (bookingData ?? []) as BookingRow[];
  const userIds = [...new Set(bookings.map((booking) => booking.user_id))];
  const userResults = await Promise.all(
    userIds.map((id) => admin.auth.admin.getUserById(id))
  );
  const emailById = new Map(
    userResults.flatMap((result) =>
      result.data.user
        ? [[result.data.user.id, result.data.user.email] as const]
        : []
    )
  );

  return (
    <main className="min-h-screen bg-[#fffdf9] px-5 py-10">
      <div className="mx-auto max-w-6xl">
        <Link href="/organizer/dashboard" className="text-sm font-bold text-[#6d35e8]">
          ← Organizer dashboard
        </Link>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-black">Booking management</h1>
            <p className="mt-2 text-sm text-[#777180]">
              Customer, ticket and payment details for events you manage.
            </p>
          </div>
          <a
            href="/organizer/bookings/export"
            className="rounded-full border border-[#e9e4ef] bg-white px-5 py-3 text-sm font-bold"
          >
            Export CSV
          </a>
        </div>

        {bookings.length ? (
          <div className="mt-7 overflow-x-auto rounded-2xl border border-[#eee9f2] bg-white">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-[#faf8fc] text-xs uppercase text-[#777180]">
                <tr>
                  <th className="p-4">Reference</th>
                  <th className="p-4">Customer</th>
                  <th className="p-4">Event</th>
                  <th className="p-4">Total</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0edf3]">
                {bookings.map((booking) => {
                  const event = eventMap.get(booking.event_id);
                  const amount = new Intl.NumberFormat("en", {
                    style: "currency",
                    currency: booking.currency,
                    maximumFractionDigits: booking.currency_exponent
                  }).format(
                    Number(booking.total_minor) / 10 ** booking.currency_exponent
                  );
                  return (
                    <tr key={booking.id}>
                      <td className="p-4 font-mono text-xs">{booking.reference}</td>
                      <td className="p-4">{emailById.get(booking.user_id) ?? "Attendee"}</td>
                      <td className="p-4 font-semibold">{event?.title ?? "Event"}</td>
                      <td className="p-4 font-bold">{amount}</td>
                      <td className="p-4">
                        <span className="rounded-full bg-[#f3eff9] px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#6d35e8]">
                          {booking.status}
                        </span>
                      </td>
                      <td className="p-4 text-[#777180]">
                        {new Date(booking.created_at).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-7 rounded-2xl border border-dashed border-[#d8cde9] bg-white p-10 text-center text-sm text-[#777180]">
            No bookings yet. Sales will appear here once attendees reserve tickets.
          </p>
        )}
      </div>
    </main>
  );
}
