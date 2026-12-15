"use client";

import { useId, useState } from "react";

type Props = {
  position: string;
  setPosition: (v: string) => void;
  minRating: string;
  setMinRating: (v: string) => void;
  maxPrice: string;
  setMaxPrice: (v: string) => void;
  positions?: string[];
  onClear?: () => void;
};

const DEFAULT_POSITIONS = [
  "All",
  "ST",
  "CF",
  "LW",
  "RW",
  "LM",
  "RM",
  "CAM",
  "CM",
  "CDM",
  "LWB",
  "RWB",
  "LB",
  "RB",
  "CB",
  "GK",
];

export function PlayerFilterSidebar({
  position,
  setPosition,
  minRating,
  setMinRating,
  maxPrice,
  setMaxPrice,
  positions,
  onClear,
}: Props) {
  const baseId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);
  const hasFilters = position !== "All" || minRating !== "" || maxPrice !== "";
  const options = positions && positions.length > 0 ? positions : DEFAULT_POSITIONS;
  const quickPositions = options.filter((p) => p !== "All").slice(0, 8);

  const content = (
    <>
      <div className="flex flex-wrap gap-2">
        {quickPositions.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPosition(position === p ? "All" : p)}
            aria-pressed={position === p}
            className={`rounded-full border px-3 py-1.5 text-xs ${
              position === p
                ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-300"
                : "border-white/10 text-slate-300 hover:border-emerald-400/40"
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-5">
        <div>
          <label htmlFor={`${baseId}-pos`} className="mb-2 block text-sm text-slate-300">Position</label>
          <select
            id={`${baseId}-pos`}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm outline-none"
          >
            {options.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${baseId}-min`} className="mb-2 block text-sm text-slate-300">Minimum Rating</label>
          <input
            id={`${baseId}-min`}
            type="number"
            inputMode="numeric"
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            placeholder="e.g. 85"
            className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm outline-none"
          />
        </div>

        <div>
          <label htmlFor={`${baseId}-max`} className="mb-2 block text-sm text-slate-300">Max Price (coins)</label>
          <input
            id={`${baseId}-max`}
            type="number"
            inputMode="numeric"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="e.g. 300"
            className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm outline-none"
          />
        </div>
      </div>
    </>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setMobileOpen((open) => !open)}
        aria-expanded={mobileOpen}
        className="mb-4 flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-white lg:hidden"
      >
        <span>
          Filters{hasFilters ? " (active)" : ""}
        </span>
        <span className="text-slate-400">{mobileOpen ? "Hide" : "Show"}</span>
      </button>

      <aside className={`rounded-3xl border border-white/10 bg-white/5 p-5 lg:sticky lg:top-24 lg:block lg:h-fit ${mobileOpen ? "block" : "hidden"}`}>
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-lg font-bold">Filters</h2>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                if (onClear) {
                  onClear();
                  return;
                }
                setPosition("All");
                setMinRating("");
                setMaxPrice("");
              }}
              className="text-xs text-emerald-300 hover:text-emerald-200"
            >
              Clear all
            </button>
          ) : null}
        </div>
        <div className="mt-3">{content}</div>
      </aside>
    </>
  );
}
