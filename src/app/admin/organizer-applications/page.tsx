
import Link from "next/link";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { reviewOrganizerApplication } from "./actions";

export const metadata = {
  title: "Organizer Applications | EventSphere Admin",
};

type PageProps = {
  searchParams: Promise<{
    error?: string;
    updated?: string;
  }>;
};

export default async function OrganizerApplicationsPage({
  searchParams,
}: PageProps) {
  const params = await searchParams;

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/admin/organizer-applications");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    redirect("/account");
  }

  const admin = createAdminClient();

  const { data: applications, error } = await admin
    .from("organizer_applications")
    .select(
      "id,user_id,organization_name,website,experience,status,created_at"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  const ids = [
    ...new Set((applications ?? []).map((item) => item.user_id)),
  ];

  const userResults = await Promise.all(
    ids.map((id) => admin.auth.admin.getUserById(id))
  );

  const emailById = new Map(
    userResults.flatMap((result) =>
      result.data.user
        ? [[result.data.user.id, result.data.user.email] as const]
        : []
    )
  );

  return (
    <main className="min-h-screen bg-[#fffdf9] px-5 py-10">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/admin"
          className="text-sm font-bold text-[#6d35e8]"
        >
          ← Admin dashboard
        </Link>

        <h1 className="mt-5 text-3xl font-black">
          Organizer applications
        </h1>

        <p className="mt-2 text-sm text-[#777180]">
          Review applications before granting organizer permissions.
        </p>

        {params.updated && (
          <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            Application review saved.
          </p>
        )}

        {params.error && (
          <p
            role="alert"
            className="mt-5 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"
          >
            {params.error}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="mt-5 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"
          >
            Unable to load applications: {error.message}
          </p>
        )}

        <div className="mt-7 space-y-4">
          {(applications ?? []).map((application) => (
            <article
              key={application.id}
              className="rounded-2xl border border-[#eee9f2] bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black">
                    {application.organization_name}
                  </h2>

                  <p className="mt-1 text-sm text-[#777180]">
                    {emailById.get(application.user_id) ??
                      "Applicant account"}{" "}
                    ·{" "}
                    {new Date(
                      application.created_at
                    ).toLocaleDateString()}
                  </p>

                  {application.website && (
                    <a
                      href={application.website}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-block text-sm font-bold text-[#6d35e8]"
                    >
                      Visit website
                    </a>
                  )}
                </div>

                <span className="rounded-full bg-[#f3eff9] px-3 py-1 text-xs font-bold capitalize">
                  {application.status}
                </span>
              </div>

              <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#5f586b]">
                {application.experience}
              </p>

              {application.status === "pending" && (
                <form
                  action={reviewOrganizerApplication}
                  className="mt-5 space-y-3 border-t border-[#eee9f2] pt-4"
                >
                  <input
                    type="hidden"
                    name="application_id"
                    value={application.id}
                  />

                  <label className="block text-xs font-bold">
                    Note to applicant (optional)

                    <textarea
                      name="admin_note"
                      maxLength={1000}
                      rows={2}
                      className="mt-2 w-full rounded-xl border border-[#e8e5ed] p-3 text-sm"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      name="decision"
                      value="approved"
                      className="rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white"
                    >
                      Approve organizer
                    </button>

                    <button
                      type="submit"
                      name="decision"
                      value="rejected"
                      className="rounded-full border border-rose-200 px-5 py-2.5 text-xs font-extrabold text-rose-700"
                    >
                      Reject application
                    </button>
                  </div>
                </form>
              )}
            </article>
          ))}

          {!applications?.length && !error && (
            <p className="rounded-2xl border border-dashed border-[#d8cde9] bg-white p-10 text-center text-sm text-[#777180]">
              No organizer applications yet.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
