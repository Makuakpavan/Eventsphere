import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || !["organizer", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  let eventQuery = admin.from("events").select("id,title");
  if (profile.role !== "admin") eventQuery = eventQuery.eq("organizer_id", user.id);
  const { data: events } = await eventQuery;
  const eventMap = new Map((events ?? []).map((event) => [event.id, event.title]));
  const eventIds = [...eventMap.keys()];

  const { data: bookingData } = eventIds.length
    ? await admin
        .from("bookings")
        .select(
          "reference,status,currency,currency_exponent,total_minor,created_at,event_id,user_id"
        )
        .in("event_id", eventIds)
        .order("created_at", { ascending: false })
    : { data: [] };

  const bookings = bookingData ?? [];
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

  const rows = [
    ["Reference", "Customer", "Event", "Status", "Total", "Currency", "Created"],
    ...bookings.map((booking) => [
      booking.reference,
      emailById.get(booking.user_id) ?? "Attendee",
      eventMap.get(booking.event_id) ?? "Event",
      booking.status,
      String(Number(booking.total_minor) / 10 ** booking.currency_exponent),
      booking.currency,
      new Date(booking.created_at).toISOString()
    ])
  ];

  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="eventsphere-bookings-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`
    }
  });
}
