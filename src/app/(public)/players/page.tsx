import Link from "next/link";
import { redirect } from "next/navigation";
import { Container } from "@/components/layout/container";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { PlayerCard } from "@/components/players/player-card";
import {
  ClearFiltersButton,
  PlayersControls,
  PlayersFilters,
  PlayersGridShell,
  PlayersUrlStateProvider,
} from "@/components/players/players-url-state";
import { Button } from "@/components/ui/button";
import { PAGE_SIZES, PLAYER_SORTS, queryPlayers, type PlayerSort } from "@/lib/players/query-players";
import { cn } from "@/lib/utils";

const EDITION_LABELS: Record<string, string> = {
  fc24: "FC24 Database",
  fc26: "FC26 Database",
  "lower-rated": "Lower-rated Auction Pool",
};

function formatEditionLabel(edition: string) {
  return EDITION_LABELS[edition] ?? edition.replace(/-/g, " ");
}

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parseQuery(params: SearchParams) {
  const sortRaw = first(params.sort);
  const sort: PlayerSort = (PLAYER_SORTS as readonly string[]).includes(sortRaw)
    ? (sortRaw as PlayerSort)
    : "rating-desc";
  const sizeRaw = Number(first(params.size));
  const size = (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : 24;
  const pageRaw = Math.floor(Number(first(params.page)));
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.min(pageRaw, 10000) : 1;
  const numeric = (value: string) => (value !== "" && Number.isFinite(Number(value)) ? value : "");

  return {
    q: first(params.q).trim().slice(0, 50),
    pos: first(params.pos).trim().slice(0, 6),
    minOvr: numeric(first(params.minOvr).trim()),
    maxPrice: numeric(first(params.maxPrice).trim()),
    sort,
    page,
    size,
  };
}

function buildHref(query: ReturnType<typeof parseQuery>, target: number) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.pos) params.set("pos", query.pos);
  if (query.minOvr) params.set("minOvr", query.minOvr);
  if (query.maxPrice) params.set("maxPrice", query.maxPrice);
  if (query.sort !== "rating-desc") params.set("sort", query.sort);
  if (query.size !== 24) params.set("size", String(query.size));
  if (target > 1) params.set("page", String(target));
  const qs = params.toString();
  return qs ? `/players?${qs}` : "/players";
}

export default async function PlayersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = parseQuery(await searchParams);
  const result = await queryPlayers(query);

  const totalPages = Math.max(1, Math.ceil(result.total / query.size));
  if (result.total > 0 && query.page > totalPages) {
    redirect(buildHref(query, totalPages));
  }
  const page = Math.min(query.page, totalPages);
  const pageStart = result.total === 0 ? 0 : (page - 1) * query.size + 1;
  const pageEnd = Math.min(page * query.size, result.total);
  const hasFilters = Boolean(query.q || query.pos || query.minOvr || query.maxPrice);

  function pageHref(target: number) {
    return buildHref(query, target);
  }

  const windowStart = Math.max(1, page - 2);
  const windowEnd = Math.min(totalPages, windowStart + 4);
  const pageNumbers: number[] = [];
  for (let p = windowStart; p <= windowEnd; p += 1) pageNumbers.push(p);

  const pagerLink =
    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border px-3 text-sm transition-colors";
  const pagerIdle = "border-white/15 text-white hover:border-emerald-400/40";
  const pagerDisabled = "pointer-events-none border-white/10 text-slate-400 opacity-50";

  return (
    <section className="py-10">
      <Container>
        <Breadcrumbs />
        <PlayersUrlStateProvider>
          <div className="mb-8">
            <h1 className="text-3xl">Players</h1>
            <p className="mt-2 text-slate-400">Explore your FC player pool before the auction begins.</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button asChild size="sm">
                <Link href="/players/compare">Compare Players</Link>
              </Button>
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                {formatEditionLabel(result.edition)}
              </span>
            </div>

            <PlayersControls q={query.q} sort={query.sort} size={query.size} />

            <p className="mt-3 text-sm text-slate-400" role="status" aria-live="polite">
              Showing {result.total} matched players
              {result.total ? ` • Page ${page} of ${totalPages}` : ""}
            </p>
          </div>

          <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
            <PlayersFilters
              pos={query.pos}
              minOvr={query.minOvr}
              maxPrice={query.maxPrice}
              positions={result.positions}
            />

            <div className="min-w-0">
              <PlayersGridShell>
                <div className="grid grid-cols-2 gap-3 sm:gap-6 xl:grid-cols-3">
                  {result.players.length === 0 ? (
                    <div className="col-span-full rounded-2xl border border-white/10 bg-white/5 p-6">
                      <p className="text-slate-300">No players match the current filters.</p>
                      <p className="mt-2 text-sm text-slate-400">
                        Try clearing position/rating/price filters to see all players.
                      </p>
                      {hasFilters ? <ClearFiltersButton /> : null}
                    </div>
                  ) : (
                    result.players.map((player, index) => (
                      <PlayerCard key={player.id} player={player} priority={index < 3} />
                    ))
                  )}
                </div>
              </PlayersGridShell>

              {result.total > 0 ? (
                <nav
                  aria-label="Players pagination"
                  className="mt-6 flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/5 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
                >
                  <p className="text-sm text-slate-300">
                    Showing {pageStart}-{pageEnd} of {result.total}
                  </p>
                  <div className="scroll-hint-x flex flex-wrap items-center gap-2 overflow-x-auto pb-1">
                    <Link
                      href={pageHref(1)}
                      aria-disabled={page <= 1}
                      className={cn(pagerLink, page <= 1 ? pagerDisabled : pagerIdle)}
                    >
                      First
                    </Link>
                    <Link
                      href={pageHref(Math.max(1, page - 1))}
                      aria-disabled={page <= 1}
                      className={cn(pagerLink, page <= 1 ? pagerDisabled : pagerIdle)}
                    >
                      Previous
                    </Link>
                    {pageNumbers.map((p) => (
                      <Link
                        key={p}
                        href={pageHref(p)}
                        aria-current={p === page ? "page" : undefined}
                        className={cn(
                          pagerLink,
                          p === page
                            ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                            : pagerIdle
                        )}
                      >
                        {p}
                      </Link>
                    ))}
                    <Link
                      href={pageHref(Math.min(totalPages, page + 1))}
                      aria-disabled={page >= totalPages}
                      className={cn(pagerLink, page >= totalPages ? pagerDisabled : pagerIdle)}
                    >
                      Next
                    </Link>
                    <Link
                      href={pageHref(totalPages)}
                      aria-disabled={page >= totalPages}
                      className={cn(pagerLink, page >= totalPages ? pagerDisabled : pagerIdle)}
                    >
                      Last
                    </Link>
                  </div>
                </nav>
              ) : null}
            </div>
          </div>
        </PlayersUrlStateProvider>
      </Container>
    </section>
  );
}
