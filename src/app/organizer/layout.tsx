import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DashboardNav } from "@/components/dashboard-nav";

export default async function OrganizerLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/organizer/dashboard");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role === "organizer" || profile?.role === "admin") {
    return (
      <>
        <DashboardNav
          role={profile.role === "admin" ? "admin" : "organizer"}
          name={profile.full_name}
        />
        {children}
      </>
    );
  }

  return <>{children}</>;
}
