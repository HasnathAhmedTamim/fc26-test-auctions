"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { Menu } from "lucide-react";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { LiveAuctionBadge, LiveAuctionSheetLink } from "@/components/layout/live-auction-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/common/logo";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { showConfirmAlert } from "@/lib/alerts";
import { isActive } from "@/lib/nav";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const PUBLIC_LINKS = [
  { href: "/", label: "Home" },
  { href: "/players", label: "Players" },
  { href: "/tournaments", label: "Tournaments" },
] as const;

export function Navbar() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the mobile sheet whenever the route changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuOpen(false);
  }, [pathname]);

  const navLinks = session?.user
    ? [...PUBLIC_LINKS, { href: "/dashboard", label: "Dashboard" }]
    : [...PUBLIC_LINKS];

  async function handleLogout() {
    const confirmed = await showConfirmAlert(
      "Sign out now?",
      "You will need to sign in again to access your dashboard."
    );

    if (!confirmed) return;
    await signOut({ redirect: false, callbackUrl: "/" });
    router.push("/");
    router.refresh();
  }

  const sheetItem = (href: string) =>
    cn(
      "rounded-xl px-4 py-3 text-sm",
      isActive(pathname, href)
        ? "bg-emerald-500/15 font-semibold text-emerald-300"
        : "text-slate-200 hover:bg-white/5"
    );

  return (
    <header
      data-site-header
      className="sticky top-0 z-50 border-b border-white/10 bg-slate-950/75 pt-[env(safe-area-inset-top)] backdrop-blur-xl"
    >
      <Container className="flex min-h-14 items-center justify-between gap-2 py-2 sm:min-h-16 sm:gap-4">
        <Logo compact={false} className="min-w-0 shrink" />

        <nav className="hidden items-center gap-6 lg:flex" aria-label="Main navigation">
          {navLinks.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "relative py-2 text-sm font-medium transition-colors duration-150",
                  active ? "text-emerald-300" : "text-slate-200 hover:text-emerald-400"
                )}
                aria-current={active ? "page" : undefined}
              >
                {link.label}
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-x-0 -bottom-[11px] h-0.5 origin-left rounded-full bg-primary transition-transform duration-200 ease-[var(--ease-out-quint)]",
                    active ? "scale-x-100" : "scale-x-0"
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <LiveAuctionBadge />
          <ProfileMenu />

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  className="lg:hidden"
                  aria-label="Open navigation menu"
                />
              }
            >
              <Menu size={18} />
            </SheetTrigger>
            <SheetContent side="right" className="border-white/10 bg-slate-950 text-white">
              <SheetHeader>
                <SheetTitle className="text-white">Menu</SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1 px-4" aria-label="Mobile navigation">
                {navLinks.map((link) => (
                  <Link
                    key={`sheet-${link.href}`}
                    href={link.href}
                    className={sheetItem(link.href)}
                    aria-current={isActive(pathname, link.href) ? "page" : undefined}
                  >
                    {link.label}
                  </Link>
                ))}
                {session?.user ? (
                  <>
                    <LiveAuctionSheetLink />
                    <Link href="/players/compare" className={sheetItem("/players/compare")}>
                      Compare Players
                    </Link>
                    <Link href="/dashboard/profile" className={sheetItem("/dashboard/profile")}>
                      Profile
                    </Link>
                    {session.user.role === "admin" ? (
                      <Link href="/admin" className={sheetItem("/admin")}>
                        Admin Panel
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <Link href="/about" className={sheetItem("/about")}>
                    About
                  </Link>
                )}
              </nav>
              <div className="mt-auto border-t border-white/10 p-4">
                {session?.user ? (
                  <Button onClick={handleLogout} variant="outline" className="w-full">
                    Logout
                  </Button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Button asChild variant="outline">
                      <Link href="/login">Login</Link>
                    </Button>
                    <Button asChild>
                      <Link href="/register">Register</Link>
                    </Button>
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>

          {status === "loading" ? (
            <Skeleton
              aria-hidden
              className="hidden h-9 w-46 rounded-xl bg-white/10 lg:block"
            />
          ) : null}
          {status === "unauthenticated" ? (
            <>
              <Button asChild variant="outline" className="hidden lg:inline-flex">
                <Link href="/login">Login</Link>
              </Button>
              <Button asChild className="hidden lg:inline-flex">
                <Link href="/register">Register</Link>
              </Button>
            </>
          ) : null}
        </div>
      </Container>
    </header>
  );
}
