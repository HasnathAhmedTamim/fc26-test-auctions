"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Thin top progress bar. Starts on an internal link click and finishes when the
 * pathname / search params change (or after a safety timeout). Driven through
 * the DOM so it never triggers React re-renders or remounts anything.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const barRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  const timers = useRef<number[]>([]);

  function clearTimers() {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }

  function finish() {
    const bar = barRef.current;
    if (!bar || !activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    bar.style.animation = "none";
    bar.style.transition = "transform 200ms ease-out, opacity 300ms ease 150ms";
    bar.style.transform = "scaleX(1)";
    timers.current.push(
      window.setTimeout(() => {
        bar.style.opacity = "0";
      }, 150)
    );
  }

  useEffect(() => {
    function start() {
      const bar = barRef.current;
      if (!bar || activeRef.current) return;
      activeRef.current = true;
      clearTimers();
      bar.style.transition = "none";
      bar.style.opacity = "1";
      bar.style.transform = "scaleX(0.08)";
      // Force reflow so the animation restarts.
      void bar.offsetWidth;
      bar.style.animation = "nav-progress-trickle 8s cubic-bezier(0.1, 0.6, 0.2, 1) forwards";
      timers.current.push(window.setTimeout(finish, 8000));
    }

    function onClick(event: MouseEvent) {
      // Next <Link> calls preventDefault on its own handler, so do not check defaultPrevented.
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor || !anchor.href) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div
        ref={barRef}
        className="h-full origin-left bg-primary opacity-0 shadow-[0_0_8px_var(--primary)]"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}
