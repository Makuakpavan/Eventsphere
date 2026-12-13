import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getPostAuthDestination,
  safeInternalPath
} from "@/lib/auth/redirects";
import {
  isRecentRecoveryTimestamp,
  RECOVERY_COOKIE_NAME,
  RECOVERY_WINDOW_SECONDS
} from "@/lib/supabase/recovery";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const requestedNext = safeInternalPath(searchParams.get("next"));
  const providerError = searchParams.get("error");
  const isRecovery = requestedNext === "/reset-password";

  if (providerError) {
    const destination = isRecovery
      ? "/reset-password?error=invalid_recovery_link"
      : "/login?error=oauth_cancelled";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  if (!code) {
    const destination = isRecovery
      ? "/reset-password?error=invalid_recovery_link"
      : "/login?error=auth_callback_failed";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    const destination = isRecovery
      ? "/reset-password?error=invalid_recovery_link"
      : "/login?error=auth_callback_failed";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  if (isRecovery) {
    const recoverySentAt = data.user.recovery_sent_at;
    if (!isRecentRecoveryTimestamp(recoverySentAt)) {
      return NextResponse.redirect(
        new URL("/reset-password?error=invalid_recovery_link", request.url)
      );
    }

    const response = NextResponse.redirect(new URL("/reset-password", request.url));
    response.cookies.set(RECOVERY_COOKIE_NAME, recoverySentAt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: RECOVERY_WINDOW_SECONDS
    });
    return response;
  }

  const destination = await getPostAuthDestination(
    supabase,
    data.user.id,
    requestedNext
  );
  return NextResponse.redirect(new URL(destination, request.url));
}
