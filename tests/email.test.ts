import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, renderNotificationEmail, type EmailBooking, type EmailEvent } from "../src/lib/email/render.ts";
import {
  batchIdempotencyKey,
  clampBatchLimit,
  clampConcurrency,
  clampMaxAttempts,
  emailIdempotencyKey,
  isTransientStatus,
  isValidationStatus,
  parseRetryAfterMs,
  resendHeaders,
  retryDelayMs
} from "../src/lib/email/provider.ts";

const event: EmailEvent = {
  title: "Lagos Tech Summit",
  starts_at: "2026-03-14T09:00:00.000Z",
  venue_name: "Landmark Centre",
  city: "Lagos",
  country: "Nigeria",
  slug: "lagos-tech-summit"
};

const booking: EmailBooking = {
  reference: "ES-ABC123",
  total_minor: 250000,
  currency: "NGN",
  currency_exponent: 2
};

const siteUrl = "https://eventsphere.test/";

test("escapeHtml escapes all HTML-sensitive characters", () => {
  assert.equal(escapeHtml(`<b>"A" & 'B'</b>`), "&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;");
});

test("welcome email links to the attendee dashboard", () => {
  const rendered = renderNotificationEmail({ notificationType: "welcome", payload: null, event: null, booking: null, siteUrl });
  assert.equal(rendered.subject, "Welcome to EventSphere");
  assert.match(rendered.html, /https:\/\/eventsphere\.test\/attendee\/dashboard/);
});

test("paid booking confirmation shows the amount and ticket call to action", () => {
  const rendered = renderNotificationEmail({ notificationType: "booking_confirmed", payload: null, event, booking, siteUrl });
  assert.equal(rendered.subject, "Your EventSphere ticket is confirmed");
  assert.match(rendered.html, /Your payment has been confirmed/);
  assert.match(rendered.html, /ES-ABC123/);
  assert.match(rendered.html, /Keep your QR ticket private/);
  assert.match(rendered.html, /https:\/\/eventsphere\.test\/tickets/);
});

test("free booking confirmation is labelled as free", () => {
  const rendered = renderNotificationEmail({
    notificationType: "booking_confirmed",
    payload: null,
    event,
    booking: { ...booking, total_minor: 0 },
    siteUrl
  });
  assert.equal(rendered.subject, "Your free EventSphere ticket is confirmed");
  assert.match(rendered.html, /Your free booking/);
});

test("organizer new booking email links to organizer bookings", () => {
  const rendered = renderNotificationEmail({ notificationType: "organizer_new_booking", payload: null, event, booking, siteUrl });
  assert.equal(rendered.subject, "New booking for Lagos Tech Summit");
  assert.match(rendered.html, /https:\/\/eventsphere\.test\/organizer\/bookings/);
});

test("organizer application emails escape admin notes", () => {
  const rendered = renderNotificationEmail({
    notificationType: "organizer_application_rejected",
    payload: { organization_name: "Acme <Events>", admin_note: "<script>alert(1)</script>" },
    event: null,
    booking: null,
    siteUrl
  });
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.html, /&lt;script&gt;/);
});

test("event emails require event details", () => {
  assert.throws(() => renderNotificationEmail({ notificationType: "event_reminder", payload: null, event: null, booking: null, siteUrl }), /Event details unavailable/);
  assert.throws(() => renderNotificationEmail({ notificationType: "booking_confirmed", payload: null, event: null, booking, siteUrl }), /Event details unavailable/);
});

test("unsupported notification types fail loudly instead of sending wrong mail", () => {
  assert.throws(() => renderNotificationEmail({ notificationType: "mystery", payload: null, event, booking, siteUrl }), /Unsupported notification type/);
});

test("batch limits and attempt caps are clamped", () => {
  assert.equal(clampBatchLimit(undefined), 200);
  assert.equal(clampBatchLimit(0), 1);
  assert.equal(clampBatchLimit(5000), 1000);
  assert.equal(clampBatchLimit("nope"), 200);
  assert.equal(clampMaxAttempts(0), 1);
  assert.equal(clampMaxAttempts(99), 20);
  assert.equal(clampConcurrency(0), 1);
  assert.equal(clampConcurrency(99), 20);
});

test("provider error classification separates retryable and validation failures", () => {
  for (const status of [0, 408, 425, 429, 500, 502, 503]) assert.equal(isTransientStatus(status), true, `status ${status}`);
  for (const status of [400, 401, 403, 404, 409, 422]) assert.equal(isTransientStatus(status), false, `status ${status}`);
  assert.equal(isValidationStatus(400), true);
  assert.equal(isValidationStatus(422), true);
  assert.equal(isValidationStatus(429), false);
});

test("retry-after and ratelimit-reset headers are parsed in milliseconds", () => {
  assert.equal(parseRetryAfterMs(new Headers({ "retry-after": "2" })), 2000);
  assert.equal(parseRetryAfterMs(new Headers({ "ratelimit-reset": "5" })), 5000);
  assert.equal(parseRetryAfterMs(new Headers()), null);
  assert.equal(parseRetryAfterMs(new Headers({ "retry-after": "later" })), null);
});

test("retry backoff honours retry-after and grows with attempts", () => {
  assert.equal(retryDelayMs(0, 3000), 3000);
  assert.equal(retryDelayMs(5, 120000), 60000);
  const first = retryDelayMs(0, null);
  const later = retryDelayMs(3, null);
  assert.ok(first >= 400 && first < 700);
  assert.ok(later >= 3200);
});

test("Resend headers always include the required User-Agent", () => {
  const headers = resendHeaders("re_test");
  assert.equal(headers["User-Agent"], "EventSphere/1.0");
  assert.equal(headers.Authorization, "Bearer re_test");
  assert.equal(headers["Idempotency-Key"], undefined);
  assert.equal(resendHeaders("re_test", "key-1")["Idempotency-Key"], "key-1");
});

test("idempotency keys are stable and bounded", () => {
  assert.equal(emailIdempotencyKey("row-1"), "eventsphere/email/row-1");
  assert.equal(batchIdempotencyKey(["a", "b", "c"]), batchIdempotencyKey(["c", "a", "b"]));
  assert.notEqual(batchIdempotencyKey(["a", "b"]), batchIdempotencyKey(["a", "c"]));
  assert.ok(batchIdempotencyKey(Array.from({ length: 500 }, (_, index) => `row-${index}`)).length <= 256);
});

test("Resend base URL override defaults to the public API and trims slashes", async () => {
  const { resendApiBaseUrl } = await import("../src/lib/email/provider.ts");
  assert.equal(resendApiBaseUrl(undefined), "https://api.resend.com");
  assert.equal(resendApiBaseUrl("  "), "https://api.resend.com");
  assert.equal(resendApiBaseUrl("http://127.0.0.1:9999/"), "http://127.0.0.1:9999");
});
