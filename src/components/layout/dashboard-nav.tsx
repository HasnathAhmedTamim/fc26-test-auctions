"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActive } from "@/lib/nav";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", exact: true },
  { href: "/dashboard/lineup", label: "Lineup", exact: false },
  { href: "/dashboard/achievements", label: "Achievements", exact: false },
  { href: "/dashboard/profile", label: "Profile", exact: false },
] as const;

function linkClass(active: boolean, compact: boolean) {
  if (compact) {
    return cn(
      "shrink-0 rounded-full border px-3 py-1.5 text-xs transition-colors duration-150",
      active
        ? "border-emerald-400/50 bg-emerald-400/10 font-semibold text-emerald-300"
        : "border-white/15 text-slate-200 hover:border-emerald-400/40 hover:text-emerald-300"
    );
  }

  return cn(
    "relative block rounded-xl px-4 py-3 transition-colors duration-150",
    "before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:origin-center before:rounded-full before:bg-primary before:transition-transform before:duration-200",
    active
      ? "bg-emerald-500/15 font-semibold text-emerald-300 before:scale-y-100"
      : "text-slate-200 before:scale-y-0 hover:bg-white/5"
  );
}

export function DashboardNav({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname() ?? "";

  return (
    <nav aria-label="Dashboard" className={compact ? "flex gap-2 overflow-x-auto pb-1" : "space-y-1"}>
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={linkClass(active, compact)}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
