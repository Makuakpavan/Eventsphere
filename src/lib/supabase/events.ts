
import { createClient } from "@supabase/supabase-js";
import type { EventSummary } from "@/types/event";

type EventRow = {
  id: string;
  slug: string;
  title: string;
  category: EventSummary["category"];
  starts_at: string;
  venue_name: string;
  city: string;
  country: string;
  price_from_minor: number;
  currency: string;
  currency_exponent: number;
  image_url: string | null;
  timezone: string;
};

function formatEventDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

function mapEvent(row: EventRow): EventSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    startsAt: row.starts_at,
    dateLabel: formatEventDate(
      row.starts_at,
      row.timezone || "UTC"
    ),
    venue: row.venue_name,
    city: row.city,
    country: row.country,
    priceFrom:
      Number(row.price_from_minor) /
      10 ** row.currency_exponent,
    currency: row.currency,
    imageUrl:
      row.image_url ??
      "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1000&q=85",
  };
}

export async function getPublishedEvents(): Promise<EventSummary[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Never present demo events as real inventory
  // when production data is unavailable.
  if (!url || !anonKey) {
    console.error(
      "Supabase event catalogue is not configured."
    );
    return [];
  }

  try {
    const supabase = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const { data, error } = await supabase
      .from("events")
      .select(
        "id, slug, title, category, starts_at, venue_name, city, country, price_from_minor, currency, currency_exponent, image_url, timezone"
      )
      .eq("status", "published")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(100);

    if (error) {
      console.error(
        "Unable to load published events from Supabase: ",
        error.message
      );
      return [];
    }

    return (data as EventRow[]).map(mapEvent);
  } catch (error) {
    console.error(
      "Event catalogue fallback activated:",
      error
    );
    return [];
  }
}

export type PublicTicketType = {
  id: string;
  name: string;
  description: string;
  priceMinor: number;
  quantityRemaining: number;
  maxPerOrder: number;
  salesStart: string | null;
  salesEnd: string | null;
};

export type PublicEventDetail = EventSummary & {
  description: string;
  endsAt: string | null;
  address: string | null;
  organizerId: string | null;
  tickets: PublicTicketType[];
};

export async function getPublishedEventBySlug(
  slug: string
): Promise<PublicEventDetail | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  try {
    const supabase = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });

    const { data: event, error } = await supabase
      .from("events")
      .select(
        "id, slug, title, category, description, starts_at, ends_at, venue_name, address, city, country, price_from_minor, currency, currency_exponent, image_url, timezone, organizer_id"
      )
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle();

    if (error || !event) return null;

    const { data: tickets } = await supabase
      .from("ticket_types")
      .select(
        "id,name,description,price_minor,quantity_total,quantity_sold,max_per_order,sales_start,sales_end,is_active"
      )
      .eq("event_id", event.id)
      .eq("is_active", true)
      .order("price_minor", { ascending: true });

    return {
      ...mapEvent(event as EventRow),
      description: event.description ?? "",
      endsAt: event.ends_at ?? null,
      address: event.address ?? null,
      organizerId: event.organizer_id ?? null,
      tickets: (tickets ?? []).map((ticket) => ({
        id: ticket.id,
        name: ticket.name,
        description: ticket.description ?? "",
        priceMinor: Number(ticket.price_minor),
        quantityRemaining: Math.max(
          0,
          Number(ticket.quantity_total) - Number(ticket.quantity_sold)
        ),
        maxPerOrder: Number(ticket.max_per_order),
        salesStart: ticket.sales_start ?? null,
        salesEnd: ticket.sales_end ?? null
      }))
    };
  } catch (error) {
    console.error("Unable to load event details:", error);
    return null;
  }
}



//old code
// import { createClient } from "@supabase/supabase-js";
// import { featuredEvents } from "@/lib/events";
// import type { EventSummary } from "@/types/event";

// type EventRow = {
//   id: string;
//   slug: string;
//   title: string;
//   category: EventSummary["category"];
//   starts_at: string;
//   venue_name: string;
//   city: string;
//   country: string;
//   price_from_minor: number;
//   currency: string;
//   currency_exponent: number;
//   image_url: string | null;
//   timezone: string;
// };

// function formatEventDate(value: string, timezone: string) {
//   return new Intl.DateTimeFormat("en", {
//     weekday: "short",
//     month: "short",
//     day: "numeric",
//     hour: "numeric",
//     minute: "2-digit",
//     timeZone: timezone
//   }).format(new Date(value));
// }

// function mapEvent(row: EventRow): EventSummary {
//   return {
//     id: row.id,
//     slug: row.slug,
//     title: row.title,
//     category: row.category,
//     startsAt: row.starts_at,
//     dateLabel: formatEventDate(row.starts_at, row.timezone || "UTC"),
//     venue: row.venue_name,
//     city: row.city,
//     country: row.country,
//     priceFrom: Number(row.price_from_minor) / 10 ** row.currency_exponent,
//     currency: row.currency,
//     imageUrl:
//       row.image_url ??
//       "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1000&q=85"
//   };
// }

// export async function getPublishedEvents(): Promise<EventSummary[]> {
//   const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
//   const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

//   // Keep the project usable before Supabase credentials are configured.
//   if (!url || !anonKey) return featuredEvents;

//   try {
//     const supabase = createClient(url, anonKey, {
//       auth: {
//         persistSession: false,
//         autoRefreshToken: false,
//         detectSessionInUrl: false
//       }
//     });

//     const { data, error } = await supabase
//       .from("events")
//       .select(
//         "id, slug, title, category, starts_at, venue_name, city, country, price_from_minor, currency, currency_exponent, image_url, timezone"
//       )
//       .eq("status", "published")
//       .gte("starts_at", new Date().toISOString())
//       .order("starts_at", { ascending: true })
//       .limit(100);

//     if (error) {
//       console.error("Unable to load published events from Supabase:", error.message);
//       return featuredEvents;
//     }

//     return (data as EventRow[]).map(mapEvent);
//   } catch (error) {
//     console.error("Event catalogue fallback activated:", error);
//     return featuredEvents;
//   }
// }

// export async function getPublishedEventBySlug(slug: string) {
//   const events = await getPublishedEvents();
//   return events.find((event) => event.slug === slug) ?? null;
// }
