"use client";

import {
  addTransitionType,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PlayerFilterSidebar } from "@/components/players/player-filter-sidebar";
import { cn } from "@/lib/utils";

type Patch = Record<string, string | null | undefined>;
type Ctx = { update: (patch: Patch) => void; isPending: boolean };

const UrlStateContext = createContext<Ctx | null>(null);

function useUrlState() {
  const ctx = useContext(UrlStateContext);
  if (!ctx) throw new Error("Players URL state components must be rendered inside <PlayersUrlStateProvider>");
  return ctx;
}

/** Keeps players filters / sort / page in the URL so Back/Forward restore state. */
export function PlayersUrlStateProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const update = useCallback(
    (patch: Patch) => {
      // Read the live URL so concurrent controls never overwrite each other's params.
      const params = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === "") params.delete(key);
        else params.set(key, value);
      }
      if (!("page" in patch)) params.delete("page");
      const qs = params.toString();
      startTransition(() => {
        // Tag as a filter update so the root <ViewTransition> doesn't crossfade the page.
        addTransitionType("filter-update");
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [router, pathname]
  );

  void searchParams; // subscribe so the tree re-renders on URL change
  return <UrlStateContext.Provider value={{ update, isPending }}>{children}</UrlStateContext.Provider>;
}

/** Text-like param with local state, debounced URL commit and Back/Forward sync. */
function useParamField(name: string, urlValue: string, delay = 350) {
  const { update } = useUrlState();
  const [value, setValue] = useState(urlValue);
  const [lastUrl, setLastUrl] = useState(urlValue);
  const [dirty, setDirty] = useState(false);
  const timer = useRef<number | null>(null);

  if (urlValue !== lastUrl) {
    setLastUrl(urlValue);
    if (!dirty && urlValue !== value) setValue(urlValue);
  }

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const set = useCallback(
    (next: string) => {
      setValue(next);
      setDirty(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setDirty(false);
        update({ [name]: next.trim() });
      }, delay);
    },
    [name, update, delay]
  );

  return [value, set] as const;
}

const inputClass =
  "w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-emerald-400/60 focus-visible:ring-2 focus-visible:ring-ring";

export function PlayersControls({
  q,
  sort,
  size,
}: {
  q: string;
  sort: string;
  size: number;
}) {
  const { update } = useUrlState();
  const [query, setQuery] = useParamField("q", q);
  const searchId = useId();
  const sortId = useId();
  const sizeId = useId();

  return (
    <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-[1fr_auto_auto]">
      <div className="col-span-2 lg:col-span-1">
        <label htmlFor={searchId} className="mb-1 block text-xs uppercase tracking-[0.18em] text-slate-400">
          Search Player
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, club, nation, or position"
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={sortId} className="mb-1 block text-xs uppercase tracking-[0.18em] text-slate-400">
          Sort By
        </label>
        <select id={sortId} value={sort} onChange={(e) => update({ sort: e.target.value === "rating-desc" ? null : e.target.value })} className={inputClass}>
          <option value="rating-desc">OVR: High to Low</option>
          <option value="rating-asc">OVR: Low to High</option>
          <option value="price-asc">Price: Low to High</option>
          <option value="price-desc">Price: High to Low</option>
          <option value="name-asc">Name: A to Z</option>
        </select>
      </div>
      <div>
        <label htmlFor={sizeId} className="mb-1 block text-xs uppercase tracking-[0.18em] text-slate-400">
          Cards Per Page
        </label>
        <select id={sizeId} value={String(size)} onChange={(e) => update({ size: e.target.value === "24" ? null : e.target.value })} className={inputClass}>
          <option value="12">12</option>
          <option value="24">24</option>
          <option value="48">48</option>
        </select>
      </div>
    </div>
  );
}

export function PlayersFilters({
  pos,
  minOvr,
  maxPrice,
  positions,
}: {
  pos: string;
  minOvr: string;
  maxPrice: string;
  positions: string[];
}) {
  const { update } = useUrlState();
  const [min, setMin] = useParamField("minOvr", minOvr);
  const [max, setMax] = useParamField("maxPrice", maxPrice);

  return (
    <PlayerFilterSidebar
      position={pos || "All"}
      setPosition={(value) => update({ pos: value === "All" ? null : value })}
      minRating={min}
      setMinRating={setMin}
      maxPrice={max}
      setMaxPrice={setMax}
      positions={["All", ...positions]}
      onClear={() => update({ pos: null, minOvr: null, maxPrice: null })}
    />
  );
}

export function PlayersGridShell({ children, className }: { children: React.ReactNode; className?: string }) {
  const { isPending } = useUrlState();
  return (
    <div
      aria-busy={isPending}
      className={cn("transition-opacity duration-200", isPending && "opacity-60", className)}
    >
      {children}
    </div>
  );
}

export function ClearFiltersButton() {
  const { update } = useUrlState();
  return (
    <button
      type="button"
      onClick={() => update({ q: null, pos: null, minOvr: null, maxPrice: null })}
      className="mt-4 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
    >
      Clear all filters
    </button>
  );
}
