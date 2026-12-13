
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe,
  ShieldCheck,
} from "lucide-react";

import { createClient } from "@/lib/supabase/server";
import { submitOrganizerApplication } from "./actions";

export const metadata = {
  title: "Become an Organizer | EventSphere",
  description: "Apply to become an EventSphere event organizer.",
};

type PageProps = {
  searchParams: Promise<{
    error?: string;
    submitted?: string;
  }>;
};

export default async function OrganizerApplicationPage({
  searchParams,
}: PageProps) {
  const params = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/organizer/apply");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    redirect("/account?error=Profile+not+found");
  }

  if (profile.role === "organizer") {
    redirect("/organizer/dashboard");
  }

  if (profile.role === "admin") {
    redirect("/admin");
  }

  const { data: application } = await supabase
    .from("organizer_applications")
    .select(
      "id, organization_name, status, admin_note, created_at"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (application?.status === "pending") {
    return (
      <main className="min-h-screen bg-[#faf8ff] px-5 py-12">
        <div className="mx-auto max-w-2xl">
          <Link
            href="/account"
            className="inline-flex items-center gap-2 text-sm font-bold text-[#6d35e8]"
          >
            <ArrowLeft size={16} /> Back to account
          </Link>

          <section className="mt-8 rounded-3xl border border-[#e9e0f7] bg-white p-8 text-center shadow-sm sm:p-12">
            <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-amber-50 text-amber-600">
              <ShieldCheck size={32} />
            </div>

            <h1 className="mt-6 text-2xl font-black text-[#211832]">
              Application under review
            </h1>

            <p className="mt-3 text-sm leading-7 text-[#777180]">
              Your application for{" "}
              <strong>{application.organization_name}</strong>{" "}
              has been submitted successfully. Our administration
              team will review it.
            </p>

            <div className="mt-6 rounded-2xl bg-[#f8f6fb] p-4 text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-[#9891a2]">
                Application status
              </p>
              <p className="mt-2 font-extrabold text-amber-600">
                Pending review
              </p>
            </div>

            <Link
              href="/account"
              className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#6d35e8] px-6 py-3 text-sm font-extrabold text-white"
            >
              Return to account <ArrowRight size={16} />
            </Link>
          </section>
        </div>
      </main>
    );
  }

  if (application?.status === "approved") {
    return (
      <main className="min-h-screen bg-[#faf8ff] px-5 py-12">
        <div className="mx-auto max-w-2xl rounded-3xl border border-[#e9e0f7] bg-white p-8 text-center sm:p-12">
          <CheckCircle2
            size={44}
            className="mx-auto text-green-600"
          />
          <h1 className="mt-5 text-2xl font-black text-[#211832]">
            You&apos;re an approved organizer!
          </h1>
          <p className="mt-3 text-sm text-[#777180]">
            Your account has organizer access.
          </p>
          <Link
            href="/organizer/dashboard"
            className="mt-7 inline-flex rounded-full bg-[#6d35e8] px-6 py-3 text-sm font-extrabold text-white"
          >
            Open organizer dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#faf8ff] px-5 py-12">
      <div className="mx-auto max-w-3xl">
        <Link
          href="/account"
          className="inline-flex items-center gap-2 text-sm font-bold text-[#6d35e8]"
        >
          <ArrowLeft size={16} /> Back to account
        </Link>

        <div className="mt-8 overflow-hidden rounded-[30px] border border-[#e9e0f7] bg-white shadow-xl shadow-[#33205d]/[0.05]">
          <div className="bg-[#211832] px-7 py-10 text-white sm:px-10">
            <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-white/10">
              <Building2 size={28} />
            </div>

            <p className="text-xs font-black uppercase tracking-[.2em] text-[#d4bfff]">
              EventSphere for creators
            </p>

            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
              Become an event organizer.
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-7 text-white/65">
              Tell us about your organization and event experience.
              Our team will review your application before granting
              organizer access.
            </p>
          </div>

          <div className="p-7 sm:p-10">
            {params.error && (
              <div
                role="alert"
                className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700"
              >
                {params.error}
              </div>
            )}

            {params.submitted === "1" && (
              <div
                role="status"
                className="mb-6 flex gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
              >
                <CheckCircle2 size={20} className="shrink-0" />
                Your application has been submitted successfully.
              </div>
            )}

            <form action={submitOrganizerApplication} className="space-y-6">
              <div>
                <label
                  htmlFor="organization_name"
                  className="mb-2 block text-sm font-extrabold text-[#292434]"
                >
                  Organization or brand name
                </label>

                <input
                  id="organization_name"
                  name="organization_name"
                  type="text"
                  minLength={2}
                  maxLength={120}
                  required
                  placeholder="e.g. Maku Events and Experiences"
                  className="w-full rounded-xl border border-[#e6e0ee] bg-[#fcfbfe] px-4 py-3.5 text-sm outline-none transition focus:border-[#6d35e8] focus:ring-2 focus:ring-[#6d35e8]/10"
                />
              </div>

              <div>
                <label
                  htmlFor="website"
                  className="mb-2 block text-sm font-extrabold text-[#292434]"
                >
                  Website or social media link{" "}
                  <span className="font-medium text-[#9891a2]">
                    (optional)
                  </span>
                </label>

                <div className="relative">
                  <Globe
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9891a2]"
                  />
                  <input
                    id="website"
                    name="website"
                    type="url"
                    placeholder="https://yourwebsite.com"
                    className="w-full rounded-xl border border-[#e6e0ee] bg-[#fcfbfe] py-3.5 pl-11 pr-4 text-sm outline-none transition focus:border-[#6d35e8] focus:ring-2 focus:ring-[#6d35e8]/10"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="experience"
                  className="mb-2 block text-sm font-extrabold text-[#292434]"
                >
                  Tell us about your event experience
                </label>

                <textarea
                  id="experience"
                  name="experience"
                  rows={6}
                  minLength={20}
                  maxLength={3000}
                  required
                  placeholder="What types of events do you organize? Tell us about your experience, audience and the events you plan to host on EventSphere..."
                  className="w-full resize-y rounded-xl border border-[#e6e0ee] bg-[#fcfbfe] px-4 py-3.5 text-sm leading-6 outline-none transition focus:border-[#6d35e8] focus:ring-2 focus:ring-[#6d35e8]/10"
                />
                <p className="mt-2 text-xs text-[#9891a2]">
                  Minimum 20 characters. Maximum 3,000 characters.
                </p>
              </div>

              <div className="rounded-xl bg-[#f8f6fb] p-4">
                <div className="flex gap-3">
                  <ShieldCheck
                    size={20}
                    className="shrink-0 text-[#6d35e8]"
                  />
                  <p className="text-xs leading-6 text-[#777180]">
                    Applications are reviewed by the EventSphere
                    administration team. Submitting this form does
                    not automatically grant organizer privileges.
                  </p>
                </div>
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#6d35e8] px-6 py-4 text-sm font-extrabold text-white transition hover:bg-[#5927cb]"
              >
                Submit organizer application
                <ArrowRight size={17} />
              </button>
            </form>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-[#9891a2]">
          EventSphere · Discover · Book · Attend
        </p>
      </div>
    </main>
  );
}
