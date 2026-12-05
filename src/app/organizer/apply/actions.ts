
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function submitOrganizerApplication(formData: FormData) {
  const supabase = await createClient();

  // Verify the currently authenticated user.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login?next=/organizer/apply");
  }

  // Read and validate form fields.
  const organizationName = String(
    formData.get("organization_name") ?? ""
  ).trim();

  const websiteInput = String(
    formData.get("website") ?? ""
  ).trim();

  const experience = String(
    formData.get("experience") ?? ""
  ).trim();

  if (
    organizationName.length < 2 ||
    organizationName.length > 120
  ) {
    redirect(
      "/organizer/apply?error=Organization+name+must+be+between+2+and+120+characters"
    );
  }

  if (experience.length < 20 || experience.length > 3000) {
    redirect(
      "/organizer/apply?error=Experience+must+be+between+20+and+3000+characters"
    );
  }

  // Validate optional website URL.
  let website: string | null = null;

  if (websiteInput) {
    try {
      const parsedUrl = new URL(websiteInput);

      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("Invalid website protocol");
      }

      website = parsedUrl.toString();
    } catch {
      redirect(
        "/organizer/apply?error=Please+enter+a+valid+website+URL"
      );
    }
  }

  // Confirm that the user is an attendee.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    redirect("/account?error=Unable+to+verify+your+account");
  }

  if (profile.role !== "attendee") {
    redirect("/account?error=Only+attendee+accounts+can+apply");
  }

  // Submit application to Supabase.
  const { error } = await supabase
    .from("organizer_applications")
    .insert({
      user_id: user.id,
      organization_name: organizationName,
      website,
      experience,
    });

  if (error) {
    if (error.code === "23505") {
      redirect(
        "/organizer/apply?error=You+already+have+a+pending+application"
      );
    }

    console.error("Organizer application error:", error.message);

    redirect(
      "/organizer/apply?error=Unable+to+submit+your+application.+Please+try+again"
    );
  }

  // Refresh relevant pages.
  revalidatePath("/organizer/apply");
  revalidatePath("/account");

  // Return success.
  redirect("/organizer/apply?submitted=1");
}
