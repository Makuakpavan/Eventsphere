import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getPostAuthDestination,
  safeInternalPath
} from "@/lib/auth/redirects";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const next = safeInternalPath(searchParams.get("next"));
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) {
    const destination = next
      ? `/login?next=${encodeURIComponent(next)}`
      : "/login";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  const destination = await getPostAuthDestination(supabase, user.id, next);
  return NextResponse.redirect(new URL(destination, request.url));
}
