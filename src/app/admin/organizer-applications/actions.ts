
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function reviewOrganizerApplication(formData: FormData) {
  const supabase = await createClient();

  // Verify administrator authentication.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/admin/organizer-applications");
  }

  // Verify administrator role.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    redirect("/account");
  }

  // Collect submitted review details.
  const applicationId = String(
    formData.get("application_id") ?? ""
  );

  const decision = String(
    formData.get("decision") ?? ""
  );

  const note = String(
    formData.get("admin_note") ?? ""
  ).trim().slice(0, 1000);

  // Validate the request.
  if (
    !/^[0-9a-f-]{36}$/i.test(applicationId) ||
    !["approved", "rejected"].includes(decision)
  ) {
    redirect(
      "/admin/organizer-applications?error=Invalid+review+request"
    );
  }

  // Execute the administrator-only database function.
  const { error } = await supabase.rpc(
    "admin_review_organizer_application",
    {
      p_application_id: applicationId,
      p_decision: decision,
      p_admin_note: note || null,
    }
  );

  if (error) {
    redirect(
      `/admin/organizer-applications?error=${encodeURIComponent(
        error.message
      )}`
    );
  }

  // Refresh affected pages.
  revalidatePath("/admin/organizer-applications");
  revalidatePath("/admin");
  revalidatePath("/account");

  redirect("/admin/organizer-applications?updated=1");
}
