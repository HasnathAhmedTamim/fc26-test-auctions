"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { ChevronDown, User } from "lucide-react";
import { showConfirmAlert } from "@/lib/alerts";

export function ProfileMenu() {
  const { data: session } = useSession();
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handlePointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointer);
    return () => document.removeEventListener("pointerdown", handlePointer);
  }, []);

  // Escape handling only while the menu is open.
  useEffect(() => {
    if (!open) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open]);

  // Close on route change.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (open) {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
  }, [open]);

  if (!session?.user) return null;

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (next !== null) {
      event.preventDefault();
      items[next].focus();
    }
  }

  function handleTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" && !open) {
      event.preventDefault();
      setOpen(true);
    }
  }

  async function handleLogout() {
    const confirmed = await showConfirmAlert("Sign out now?", "You will need to sign in again.");
    if (!confirmed) return;
    await signOut({ redirect: false, callbackUrl: "/" });
    router.push("/");
    router.refresh();
  }

  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
        className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
      >
        <User size={16} />
        <span className="max-w-[100px] truncate">{session.user.name}</span>
        <ChevronDown size={14} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account menu"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 z-50 mt-2 min-w-[180px] rounded-xl border border-white/10 bg-slate-950 p-2 shadow-xl"
        >
          <Link
            href="/dashboard/profile"
            role="menuitem"
            tabIndex={-1}
            className="block rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none"
            onClick={() => setOpen(false)}
          >
            Profile
          </Link>
          <Link
            href="/players/compare"
            role="menuitem"
            tabIndex={-1}
            className="block rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none"
            onClick={() => setOpen(false)}
          >
            Compare Players
          </Link>
          {session.user.role === "admin" ? (
            <Link
              href="/admin"
              role="menuitem"
            tabIndex={-1}
              className="block rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none"
              onClick={() => setOpen(false)}
            >
              Admin Panel
            </Link>
          ) : null}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => void handleLogout()}
            className="block w-full rounded-lg px-3 py-2 text-left text-sm text-red-300 hover:bg-red-500/10 focus-visible:bg-red-500/15 focus-visible:outline-none"
          >
            Logout
          </button>
        </div>
      ) : null}
    </div>
  );
}
