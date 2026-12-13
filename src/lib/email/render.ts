export type EmailEvent = {
  title: string;
  starts_at: string;
  venue_name: string | null;
  city: string | null;
  country: string | null;
  slug: string;
};

export type EmailBooking = {
  reference: string;
  total_minor: number;
  currency: string;
  currency_exponent: number;
};

export type NotificationPayload = Record<string, unknown> | null;

export type RenderInput = {
  notificationType: string;
  payload: NotificationPayload;
  event: EmailEvent | null;
  booking: EmailBooking | null;
  siteUrl: string;
};

export type RenderedEmail = {
  subject: string;
  html: string;
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char] as string);
}

function formatAmount(booking: EmailBooking) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: booking.currency,
    maximumFractionDigits: booking.currency_exponent
  }).format(Number(booking.total_minor) / 10 ** booking.currency_exponent);
}

function baseUrl(siteUrl: string) {
  return siteUrl.replace(/\/+$/, "");
}

function formatEventTime(startsAt: string) {
  return new Date(startsAt).toLocaleString("en", { dateStyle: "full", timeStyle: "short" });
}

export function renderNotificationEmail({
  notificationType,
  payload,
  event,
  booking,
  siteUrl
}: RenderInput): RenderedEmail {
  const details = payload ?? {};
  const organization = typeof details.organization_name === "string" ? details.organization_name : "your organization";
  const adminNote = typeof details.admin_note === "string" && details.admin_note ? details.admin_note : "";

  let subject: string;
  let heading: string;
  let message: string;
  let ctaPath = "/attendee/dashboard";
  let ctaLabel = "Open my dashboard";
  let amount = "";
  let showTickets = false;

  switch (notificationType) {
    case "welcome":
      subject = "Welcome to EventSphere";
      heading = "Welcome to EventSphere";
      message = "Your account is ready. Discover events, save your favourites and keep all your tickets in one place.";
      break;
    case "organizer_application_submitted":
      subject = "We received your organizer application";
      heading = "Application received";
      message = `Thanks for applying to host events as ${organization}. Our team will review your application and email you with a decision.`;
      ctaPath = "/organizer/apply";
      ctaLabel = "View application status";
      break;
    case "organizer_application_approved":
      subject = "You are approved to host events on EventSphere";
      heading = "Your organizer account is ready";
      message = `Congratulations! ${organization} has been approved. You can now create events, manage tickets and track sales.${adminNote ? ` Note from our team: ${adminNote}` : ""}`;
      ctaPath = "/organizer/dashboard";
      ctaLabel = "Open organizer dashboard";
      break;
    case "organizer_application_rejected":
      subject = "Update on your EventSphere organizer application";
      heading = "Application update";
      message = `We could not approve the application for ${organization} at this time.${adminNote ? ` Reviewer note: ${adminNote}` : ""} You may update your details and apply again.`;
      ctaPath = "/organizer/apply";
      ctaLabel = "Review your application";
      break;
    case "booking_cancelled":
      if (!event) throw new Error("Event details unavailable");
      subject = `Reservation cancelled: ${event.title}`;
      heading = "Reservation cancelled";
      message = `Your pending reservation for ${event.title} was cancelled and any held tickets have been released.`;
      ctaPath = "/events";
      ctaLabel = "Browse events";
      break;
    case "event_cancelled":
      if (!event) throw new Error("Event details unavailable");
      subject = `Cancelled: ${event.title}`;
      heading = "Event cancelled";
      message = `${event.title}, scheduled for ${formatEventTime(event.starts_at)}, has been cancelled by the organizer. If you paid, contact the organizer about a refund.`;
      ctaPath = "/bookings";
      ctaLabel = "View my bookings";
      break;
    case "event_reminder":
      if (!event) throw new Error("Event details unavailable");
      subject = `Reminder: ${event.title} is coming up`;
      heading = "Your event is coming up";
      message = `A reminder that ${event.title} is scheduled for ${formatEventTime(event.starts_at)}.`;
      ctaPath = "/tickets";
      ctaLabel = "View my tickets";
      showTickets = true;
      break;
    case "organizer_new_booking": {
      if (!event) throw new Error("Event details unavailable");
      subject = `New booking for ${event.title}`;
      heading = "You have a new booking";
      message = `A new booking${booking?.reference ? ` (${booking.reference})` : ""} was confirmed for ${event.title}. Open your organizer bookings to see the details.`;
      amount = booking && Number(booking.total_minor) > 0 ? formatAmount(booking) : "";
      ctaPath = "/organizer/bookings";
      ctaLabel = "View organizer bookings";
      break;
    }
    case "booking_confirmed": {
      if (!event) throw new Error("Event details unavailable");
      const isFree = booking ? Number(booking.total_minor) === 0 : false;
      subject = isFree ? "Your free EventSphere ticket is confirmed" : "Your EventSphere ticket is confirmed";
      heading = "Your booking is confirmed";
      message = isFree
        ? `Your free booking for ${event.title} is confirmed. Booking reference: ${booking?.reference ?? "available in your account"}.`
        : `Your payment has been confirmed for ${event.title}. Booking reference: ${booking?.reference ?? "available in your account"}.`;
      amount = booking && !isFree ? formatAmount(booking) : "";
      ctaPath = "/tickets";
      ctaLabel = "View my tickets";
      showTickets = true;
      break;
    }
    default:
      throw new Error(`Unsupported notification type: ${notificationType}`);
  }

  const venue = event
    ? `<p><strong>${escapeHtml(event.venue_name ?? "")}</strong><br>${escapeHtml([event.city, event.country].filter(Boolean).join(", "))}</p>`
    : "";
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#241b35"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p>${venue}${amount ? `<p>Total: <strong>${escapeHtml(amount)}</strong></p>` : ""}<p><a href="${escapeHtml(`${baseUrl(siteUrl)}${ctaPath}`)}" style="display:inline-block;background:#6d35e8;color:white;padding:12px 20px;border-radius:24px;text-decoration:none">${escapeHtml(ctaLabel)}</a></p>${showTickets ? "<p>Keep your QR ticket private and show it at the entrance.</p>" : ""}</div>`;

  return { subject, html };
}
