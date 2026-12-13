import type { SupabaseClient } from "@supabase/supabase-js";

export type UserRole = "attendee" | "organizer" | "admin";

export function dashboardForRole(role: string | null | undefined): string {
  if (role === "admin") return "/admin";
  if (role === "organizer") return "/organizer/dashboard";
  return "/attendee/dashboard";
}

export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) {
    return null;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return null;
  return path;
}

export async function getPostAuthDestination(
  supabase: SupabaseClient,
  userId: string,
  requestedNext?: string | null
): Promise<string> {
  const next = safeInternalPath(requestedNext);
  if (next === "/reset-password") return next;

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  const role = profile?.role ?? "attendee";
  if (role === "organizer" || role === "admin") {
    return dashboardForRole(role);
  }

  const { data: application } = await supabase
    .from("organizer_applications")
    .select("status")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (application?.status === "pending") return "/organizer/apply";

  if (next && next !== "/account") return next;
  return "/attendee/dashboard";
}
