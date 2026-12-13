import { createHash } from "node:crypto";

export const RESEND_BATCH_SIZE = 100;
export const RESEND_API_URL = "https://api.resend.com";
export const RESEND_USER_AGENT = "EventSphere/1.0";
export const DEFAULT_REQUEST_INTERVAL_MS = 200;export type EmailProviderErrorInit = {
  status: number;
  retryAfterMs?: number | null;
};

export class EmailProviderError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(message: string, init: EmailProviderErrorInit) {
    super(message);
    this.name = "EmailProviderError";
    this.status = init.status;
    this.retryAfterMs = init.retryAfterMs ?? null;
  }
}

export function toProviderError(error: unknown): EmailProviderError {
  if (error instanceof EmailProviderError) return error;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown email error";
  return new EmailProviderError(message, { status: 0 });
}

export function clampBatchLimit(value: unknown, fallback = 200, max = 1000) {
  const configured = Number(value ?? fallback);
  if (!Number.isFinite(configured)) return fallback;
  return Math.min(max, Math.max(1, Math.floor(configured)));
}

export function clampMaxAttempts(value: unknown, fallback = 5, max = 20) {
  const configured = Number(value ?? fallback);
  if (!Number.isFinite(configured)) return fallback;
  return Math.min(max, Math.max(1, Math.floor(configured)));
}

export function clampConcurrency(value: unknown, fallback = 8, max = 20) {
  const configured = Number(value ?? fallback);
  if (!Number.isFinite(configured)) return fallback;
  return Math.min(max, Math.max(1, Math.floor(configured)));
}

export function requestIntervalMs(value: unknown, fallback = DEFAULT_REQUEST_INTERVAL_MS) {
  const configured = Number(value ?? fallback);
  if (!Number.isFinite(configured)) return fallback;
  return Math.min(2000, Math.max(0, Math.floor(configured)));
}

export function isTransientStatus(status: number) {
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

export function isValidationStatus(status: number) {
  return status === 400 || status === 422;
}

export function parseRetryAfterMs(headers: { get(name: string): string | null }) {
  for (const header of ["retry-after", "ratelimit-reset"]) {
    const raw = headers.get(header);
    if (!raw) continue;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.floor(seconds * 1000);
  }
  return null;
}

export function retryDelayMs(attempt: number, retryAfterMs: number | null) {
  if (retryAfterMs !== null) return Math.min(60_000, Math.max(0, retryAfterMs));
  const base = Math.min(8_000, 400 * 2 ** Math.max(0, attempt));
  return base + Math.floor(Math.random() * 250);
}

export function resendHeaders(apiKey: string, idempotencyKey?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "User-Agent": RESEND_USER_AGENT
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey.slice(0, 256);
  return headers;
}

export function emailIdempotencyKey(outboxId: string) {
  return `eventsphere/email/${outboxId}`.slice(0, 256);
}

export function batchIdempotencyKey(outboxIds: string[]) {
  const digest = createHash("sha256").update([...outboxIds].sort().join(",")).digest("hex");
  return `eventsphere/batch/${digest}`;
}

// Server-only override used by staging/E2E environments and the local mock
// provider. Defaults to Resend's public API. Never expose this to the browser.
export function resendApiBaseUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return RESEND_API_URL;
  return trimmed.replace(/\/+$/, "");
}
