"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  lineup: "Lineup",
  achievements: "Achievements",
  players: "Players",
  compare: "Compare",
  about: "About",
  contact: "Contact",
  privacy: "Privacy",
  terms: "Terms",
  profile: "Profile",
  tournaments: "Tournaments",
  auction: "Auction",
  admin: "Admin",
  settings: "Settings",
};

// Segments with no index page of their own: rendered as plain text, never links.
const NON_LINKABLE_SEGMENTS = new Set(["auction"]);

export function Breadcrumbs() {
  const pathname = usePathname() ?? "/";
  const segments = pathname.split("/").filter(Boolean);

  if (segments.length === 0) return null;

  const crumbs = segments.map((segment, index) => {
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    const label = SEGMENT_LABELS[segment] ?? segment;
    const isLast = index === segments.length - 1;

    const linkable = !isLast && !NON_LINKABLE_SEGMENTS.has(segment);

    return { href, label, linkable, isLast };
  });

  return (
    <nav aria-label="Breadcrumb" className="mb-6 text-sm text-slate-400">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/" className="hover:text-emerald-300">
            Home
          </Link>
        </li>
        {crumbs.map((crumb) => (
          <li key={crumb.href} className="flex items-center gap-2">
            <span aria-hidden="true">/</span>
            {crumb.linkable ? (
              <Link href={crumb.href} className="hover:text-emerald-300">
                {crumb.label}
              </Link>
            ) : (
              <span className={crumb.isLast ? "font-medium text-slate-200" : undefined}>{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
