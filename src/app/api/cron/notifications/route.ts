import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { renderNotificationEmail, type EmailBooking, type EmailEvent } from "@/lib/email/render";
import {
  EmailProviderError,
  RESEND_BATCH_SIZE,
  batchIdempotencyKey,
  clampBatchLimit,
  clampConcurrency,
  clampMaxAttempts,
  emailIdempotencyKey,
  isTransientStatus,
  isValidationStatus,
  parseRetryAfterMs,
  requestIntervalMs,
  resendApiBaseUrl,
  resendHeaders,
  retryDelayMs,
  toProviderError
} from "@/lib/email/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type NotificationRow = {
  id: string;
  user_id: string;
  booking_id: string | null;
  event_id: string | null;
  notification_type: string;
  payload?: Record<string, unknown> | null;
  attempts: number;
};

type EventRow = EmailEvent & { id: string };
type BookingRow = EmailBooking & { id: string };

type EmailMessage = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  tags: { name: string; value: string }[];
};

type PreparedEmail = { row: NotificationRow; email: EmailMessage };

type DeliverSummary = { sent: number; failed: number; retried: number; fatal: string | null };

type QueueContext = {
  events: Map<string, EmailEvent>;
  bookings: Map<string, EmailBooking>;
  emails: Map<string, string | null>;
};

type ResendResponse = {
  data?: { id?: string }[];
  id?: string;
  error?: { message?: string } | string;
};

const MAX_TRANSIENT_RETRIES = 4;
const MAX_INLINE_RETRY_DELAY_MS = 10_000;

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown email error";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uniqueIds(values: (string | null | undefined)[]) {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.min(limit, items.length);
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: workerCount }, worker));
  return results;
}

async function postResend(
  apiBaseUrl: string,
  apiKey: string,
  path: string,
  body: unknown,
  idempotencyKey?: string
): Promise<ResendResponse> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: "POST",
      headers: resendHeaders(apiKey, idempotencyKey),
      body: JSON.stringify(body),
      cache: "no-store"
    });
  } catch (error) {
    throw new EmailProviderError(`Email provider request failed: ${errorMessage(error)}`, { status: 0 });
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let message = raw;
    try {
      const parsed = JSON.parse(raw) as { message?: string; error?: { message?: string } | string };
      message = parsed.message ?? (typeof parsed.error === "string" ? parsed.error : parsed.error?.message) ?? raw;
    } catch {
      // Keep the raw response text.
    }
    throw new EmailProviderError(`Email provider returned ${response.status}: ${String(message).slice(0, 200)}`, {
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers)
    });
  }

  return (await response.json().catch(() => ({}))) as ResendResponse;
}

async function markSent(admin: ReturnType<typeof createAdminClient>, id: string) {
  await admin.from("notification_outbox").update({
    status: "sent",
    sent_at: new Date().toISOString(),
    last_error: null
  }).eq("id", id);
}

async function markFailed(admin: ReturnType<typeof createAdminClient>, id: string, message: string) {
  await admin.from("notification_outbox").update({
    status: "failed",
    last_error: message.slice(0, 500)
  }).eq("id", id);
}

async function markPendingForRetry(
  admin: ReturnType<typeof createAdminClient>,
  id: string,
  previousAttempts: number,
  message: string,
  burnAttempt: boolean
) {
  const update: { status: string; last_error: string; attempts?: number } = {
    status: "pending",
    last_error: message.slice(0, 500)
  };
  if (!burnAttempt) update.attempts = previousAttempts;
  await admin.from("notification_outbox").update(update).eq("id", id);
}

async function claimRow(admin: ReturnType<typeof createAdminClient>, row: NotificationRow) {
  const { data, error } = await admin.from("notification_outbox")
    .update({ status: "processing", attempts: row.attempts + 1 })
    .eq("id", row.id)
    .in("status", ["pending", "failed"])
    .select("id")
    .maybeSingle();
  return !error && Boolean(data);
}

async function loadContext(
  admin: ReturnType<typeof createAdminClient>,
  rows: NotificationRow[],
  concurrency: number
): Promise<QueueContext> {
  const eventIds = uniqueIds(rows.map((row) => row.event_id));
  const bookingIds = uniqueIds(rows.map((row) => row.booking_id));
  const userIds = uniqueIds(rows.map((row) => row.user_id));

  const [eventResult, bookingResult, emailEntries] = await Promise.all([
    eventIds.length
      ? admin.from("events").select("id,title,starts_at,venue_name,city,country,slug").in("id", eventIds)
      : Promise.resolve({ data: [], error: null }),
    bookingIds.length
      ? admin.from("bookings").select("id,reference,total_minor,currency,currency_exponent").in("id", bookingIds)
      : Promise.resolve({ data: [], error: null }),
    mapLimit(userIds, concurrency, async (userId) => {
      try {
        const { data, error } = await admin.auth.admin.getUserById(userId);
        return [userId, error ? null : data.user?.email ?? null] as const;
      } catch {
        return [userId, null] as const;
      }
    })
  ]);

  const events = new Map<string, EmailEvent>();
  for (const event of (eventResult.data ?? []) as EventRow[]) events.set(event.id, event);

  const bookings = new Map<string, EmailBooking>();
  for (const booking of (bookingResult.data ?? []) as BookingRow[]) bookings.set(booking.id, booking);

  return { events, bookings, emails: new Map(emailEntries) };
}

function buildEmail(row: NotificationRow, from: string, context: QueueContext): EmailMessage {
  const email = context.emails.get(row.user_id);
  if (!email) throw new Error("Recipient email unavailable");
  const rendered = renderNotificationEmail({
    notificationType: row.notification_type,
    payload: row.payload ?? null,
    event: row.event_id ? context.events.get(row.event_id) ?? null : null,
    booking: row.booking_id ? context.bookings.get(row.booking_id) ?? null : null,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  });
  return {
    from,
    to: [email],
    subject: rendered.subject,
    html: rendered.html,
    tags: [{ name: "event", value: row.notification_type }]
  };
}

function shouldBurnAttempt(status: number) {
  return status === 0 || status >= 500;
}

async function deliverSingles(
  admin: ReturnType<typeof createAdminClient>,
  apiBaseUrl: string,
  apiKey: string,
  chunk: PreparedEmail[],
  summary: DeliverSummary,
  intervalMs: number
) {
  for (const item of chunk) {
    let handled = false;
    for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES && !handled; attempt += 1) {
      try {
        await postResend(apiBaseUrl, apiKey, "/emails", item.email, emailIdempotencyKey(item.row.id));
        await markSent(admin, item.row.id);
        summary.sent += 1;
        handled = true;
      } catch (raw) {
        const error = toProviderError(raw);
        if (isTransientStatus(error.status)) {
          const delay = retryDelayMs(attempt, error.retryAfterMs);
          if (attempt < MAX_TRANSIENT_RETRIES && delay <= MAX_INLINE_RETRY_DELAY_MS) {
            await sleep(delay);
            continue;
          }
          await markPendingForRetry(admin, item.row.id, item.row.attempts, error.message, shouldBurnAttempt(error.status));
          summary.retried += 1;
          handled = true;
        } else {
          if (error.status === 401 || error.status === 403) summary.fatal = error.message;
          await markFailed(admin, item.row.id, error.message);
          summary.failed += 1;
          handled = true;
        }
      }
    }
    if (intervalMs > 0 && chunk.length > 1) await sleep(intervalMs);
  }
}

async function deliverChunk(
  admin: ReturnType<typeof createAdminClient>,
  apiBaseUrl: string,
  apiKey: string,
  chunk: PreparedEmail[],
  summary: DeliverSummary,
  intervalMs: number
) {
  const idempotencyKey = batchIdempotencyKey(chunk.map((item) => item.row.id));

  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
    try {
      const result = await postResend(apiBaseUrl, apiKey, "/emails/batch", chunk.map((item) => item.email), idempotencyKey);
      const ids = Array.isArray(result.data) ? result.data : [];
      await Promise.all(chunk.map(async (item, index) => {
        if (ids[index]?.id) {
          await markSent(admin, item.row.id);
          summary.sent += 1;
        } else {
          await markFailed(admin, item.row.id, "Email provider did not return a message id");
          summary.failed += 1;
        }
      }));
      return;
    } catch (raw) {
      const error = toProviderError(raw);

      if (isValidationStatus(error.status)) {
        // One invalid recipient must not block the rest of the batch.
        await deliverSingles(admin, apiBaseUrl, apiKey, chunk, summary, intervalMs);
        return;
      }

      if (isTransientStatus(error.status)) {
        const delay = retryDelayMs(attempt, error.retryAfterMs);
        if (attempt < MAX_TRANSIENT_RETRIES && delay <= MAX_INLINE_RETRY_DELAY_MS) {
          await sleep(delay);
          continue;
        }
        await Promise.all(chunk.map((item) => markPendingForRetry(
          admin,
          item.row.id,
          item.row.attempts,
          error.message,
          shouldBurnAttempt(error.status)
        )));
        summary.retried += chunk.length;
        return;
      }

      if (error.status === 401 || error.status === 403) summary.fatal = error.message;
      await Promise.all(chunk.map((item) => markPendingForRetry(
        admin,
        item.row.id,
        item.row.attempts,
        error.message,
        false
      )));
      summary.retried += chunk.length;
      return;
    }
  }
}

export async function GET(request: Request) {
  return POST(request);
}

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!resendKey || !from) {
    return NextResponse.json({ error: "Email provider is not configured" }, { status: 503 });
  }

  const admin = createAdminClient();
  const batchLimit = clampBatchLimit(process.env.EMAIL_BATCH_LIMIT);
  const maxAttempts = clampMaxAttempts(process.env.EMAIL_MAX_ATTEMPTS);
  const concurrency = clampConcurrency(process.env.EMAIL_PREPARE_CONCURRENCY);
  const intervalMs = requestIntervalMs(process.env.EMAIL_REQUEST_INTERVAL_MS);
  const apiBaseUrl = resendApiBaseUrl(process.env.RESEND_API_BASE_URL);

  let reminderWarning: string | null = null;
  const { error: reminderError } = await admin.rpc("enqueue_event_reminders");
  if (reminderError) reminderWarning = reminderError.message;

  const { data, error } = await admin.from("notification_outbox")
    .select("*")
    .in("status", ["pending", "failed"])
    .lt("attempts", maxAttempts)
    .order("created_at", { ascending: true })
    .limit(batchLimit);
  if (error) {
    return NextResponse.json({ error: "Unable to read notification queue", details: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as NotificationRow[];
  if (rows.length === 0) {
    return NextResponse.json({
      processed: 0,
      sent: 0,
      failed: 0,
      retried: 0,
      remaining: 0,
      ...(reminderWarning ? { reminderWarning } : {})
    });
  }

  const claimed = (await mapLimit(rows, concurrency, async (row) => (await claimRow(admin, row)) ? row : null))
    .filter((row): row is NotificationRow => row !== null);

  const context = await loadContext(admin, claimed, concurrency);
  const summary: DeliverSummary = { sent: 0, failed: 0, retried: 0, fatal: null };

  const prepared = (await mapLimit(claimed, concurrency, async (row): Promise<PreparedEmail | null> => {
    try {
      return { row, email: buildEmail(row, from, context) };
    } catch (buildError) {
      await markFailed(admin, row.id, errorMessage(buildError));
      summary.failed += 1;
      return null;
    }
  })).filter((item): item is PreparedEmail => item !== null);

  for (let index = 0; index < prepared.length; index += RESEND_BATCH_SIZE) {
    if (summary.fatal) {
      const remaining = prepared.slice(index);
      await Promise.all(remaining.map((item) => markPendingForRetry(
        admin,
        item.row.id,
        item.row.attempts,
        "Delivery halted after an email provider configuration error",
        false
      )));
      summary.retried += remaining.length;
      break;
    }
    if (index > 0 && intervalMs > 0) await sleep(intervalMs);
    await deliverChunk(admin, apiBaseUrl, resendKey, prepared.slice(index, index + RESEND_BATCH_SIZE), summary, intervalMs);
  }

  const { count } = await admin.from("notification_outbox")
    .select("id", { count: "exact", head: true })
    .in("status", ["pending", "failed"])
    .lt("attempts", maxAttempts);

  return NextResponse.json({
    processed: summary.sent + summary.failed + summary.retried,
    sent: summary.sent,
    failed: summary.failed,
    retried: summary.retried,
    remaining: count ?? null,
    ...(summary.fatal ? { error: summary.fatal } : {}),
    ...(reminderWarning ? { reminderWarning } : {})
  }, { status: summary.fatal ? 502 : 200 });
}
