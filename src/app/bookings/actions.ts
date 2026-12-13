"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function cancelBookingAction(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  const bookingId = String(formData.get("booking_id") ?? "");

  if (!user) {
    redirect(`/login?next=/bookings/${bookingId}`);
  }
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) {
    redirect("/bookings?error=Invalid+booking");
  }

  const { error } = await supabase.rpc("cancel_my_booking", {
    p_booking_id: bookingId
  });

  if (error) {
    redirect(`/bookings/${bookingId}?error=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/bookings");
  revalidatePath(`/bookings/${bookingId}`);
  redirect("/bookings?cancelled=1");
}
