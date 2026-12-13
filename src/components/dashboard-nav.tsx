import Link from "next/link";
import Image from "next/image";
import { signOut } from "@/app/auth/actions";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";

type NavItem = { href: string; label: string };

const attendeeLinks: NavItem[] = [
  { href: "/attendee/dashboard", label: "Overview" },
  { href: "/events", label: "Discover" },
  { href: "/tickets", label: "My tickets" },
  { href: "/bookings", label: "Bookings" },
  { href: "/organizer/apply", label: "Become an organizer" },
  { href: "/account", label: "Profile" }
];

const organizerLinks: NavItem[] = [
  { href: "/organizer/dashboard", label: "Overview" },
  { href: "/organizer/analytics", label: "Analytics" },
  { href: "/organizer/bookings", label: "Bookings" },
  { href: "/organizer/check-in", label: "Check-in" },
  { href: "/organizer/events/new", label: "Create event" },
  { href: "/events", label: "Discover" },
  { href: "/account", label: "Profile" }
];

const adminLinks: NavItem[] = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/events", label: "Events" },
  { href: "/admin/organizer-applications", label: "Applications" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/audit-logs", label: "Audit logs" },
  { href: "/events", label: "Discover" }
];

export function DashboardNav({
  role,
  name
}: {
  role: "attendee" | "organizer" | "admin";
  name?: string | null;
}) {
  const links =
    role === "admin"
      ? adminLinks
      : role === "organizer"
        ? organizerLinks
        : attendeeLinks;

  return (
    <header className="border-b border-black/[0.06] bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-4">
          <Link href="/" aria-label="EventSphere home">
            <Image
              src="/eventsphere-logo.svg"
              alt="EventSphere"
              width={200}
              height={70}
              className="h-auto w-[120px]"
            />
          </Link>
          <div className="hidden sm:block">
            <p className="text-[10px] font-black uppercase tracking-[.18em] text-[#8a8294]">
              {role === "admin"
                ? "Administration"
                : role === "organizer"
                  ? "Organizer workspace"
                  : "Attendee dashboard"}
            </p>
            <p className="text-sm font-extrabold text-[#282333]">
              {name || "Your account"}
            </p>
          </div>
        </div>
        <nav className="flex flex-wrap items-center gap-1 text-xs font-bold text-[#625d6d]">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-full px-3 py-2 transition hover:bg-[#f4efff] hover:text-[#6d35e8]"
            >
              {link.label}
            </Link>
          ))}
          <form action={signOut}>
            <PendingSubmitButton
              pendingText="Logging out..."
              className="rounded-full border border-black/10 px-3 py-2 text-xs font-bold"
            >
              Log out
            </PendingSubmitButton>
          </form>
        </nav>
      </div>
    </header>
  );
}
