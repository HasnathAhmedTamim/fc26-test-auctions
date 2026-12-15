import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDb } from "@/lib/mongodb";
import { getActivePlayerEdition } from "@/lib/player-edition";
import { mapPlayerDocument } from "@/services/player.service";
import { getPlayerJsonPathForEdition, mapRawJsonToPlayer, type RawPlayerJson } from "@/lib/players/fallback";
import type { Player } from "@/types/player";

export const PLAYER_SORTS = ["rating-desc", "rating-asc", "price-asc", "price-desc", "name-asc"] as const;
export type PlayerSort = (typeof PLAYER_SORTS)[number];
export const PAGE_SIZES = [12, 24, 48] as const;

export type PlayersQuery = {
  q: string;
  pos: string;
  minOvr: string;
  maxPrice: string;
  sort: PlayerSort;
  page: number;
  size: number;
};

export type PlayersResult = {
  edition: string;
  players: Player[];
  total: number;
  positions: string[];
};

const SORT_SPEC: Record<PlayerSort, Record<string, 1 | -1>> = {
  "rating-desc": { rating: -1, name: 1 },
  "rating-asc": { rating: 1, name: 1 },
  "price-asc": { price: 1, rating: -1 },
  "price-desc": { price: -1, rating: -1 },
  "name-asc": { name: 1 },
};

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function numberOrNull(value: string) {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const fallbackCache = new Map<string, Player[]>();

async function loadFallback(edition: string): Promise<Player[]> {
  const cached = fallbackCache.get(edition);
  if (cached) return cached;
  try {
    const file = path.join(process.cwd(), "public", getPlayerJsonPathForEdition(edition));
    const raw = JSON.parse(await readFile(file, "utf8")) as RawPlayerJson[];
    const mapped = Array.isArray(raw) ? raw.map(mapRawJsonToPlayer) : [];
    fallbackCache.set(edition, mapped);
    return mapped;
  } catch {
    return [];
  }
}

function filterInMemory(list: Player[], query: PlayersQuery): Player[] {
  const q = query.q.toLowerCase();
  const pos = query.pos.toUpperCase();
  const min = numberOrNull(query.minOvr);
  const max = numberOrNull(query.maxPrice);
  const filtered = list.filter((p) => {
    if (pos && pos !== "ALL" && p.position.toUpperCase() !== pos) return false;
    if (min !== null && p.rating < min) return false;
    if (max !== null && p.price > max) return false;
    if (q && !`${p.name} ${p.club} ${p.nation} ${p.position}`.toLowerCase().includes(q)) return false;
    return true;
  });
  return filtered.sort((a, b) => {
    switch (query.sort) {
      case "rating-asc":
        return a.rating - b.rating || a.name.localeCompare(b.name);
      case "price-asc":
        return a.price - b.price || b.rating - a.rating;
      case "price-desc":
        return b.price - a.price || b.rating - a.rating;
      case "name-asc":
        return a.name.localeCompare(b.name);
      default:
        return b.rating - a.rating || a.name.localeCompare(b.name);
    }
  });
}

/** Server-side filtered + paginated player query (DB first, bundled JSON as fallback). */
export async function queryPlayers(query: PlayersQuery): Promise<PlayersResult> {
  const skip = (query.page - 1) * query.size;
  let edition = "fc24";

  try {
    const db = await getDb();
    edition = await getActivePlayerEdition(db);
    const filter: Record<string, unknown> = { edition };

    if (query.q) {
      const re = { $regex: escapeRegex(query.q.slice(0, 50)), $options: "i" };
      filter.$or = [{ name: re }, { club: re }, { nation: re }, { position: re }];
    }
    if (query.pos && query.pos.toUpperCase() !== "ALL") {
      filter.position = { $regex: `^${escapeRegex(query.pos)}$`, $options: "i" };
    }
    const min = numberOrNull(query.minOvr);
    if (min !== null) filter.rating = { $gte: min };
    const max = numberOrNull(query.maxPrice);
    if (max !== null) filter.price = { $lte: max };

    const collection = db.collection("players");
    const [docs, total, positionsRaw, editionCount] = await Promise.all([
      collection.find(filter).sort(SORT_SPEC[query.sort]).skip(skip).limit(query.size).toArray(),
      collection.countDocuments(filter),
      collection.distinct("position", { edition }),
      collection.countDocuments({ edition }, { limit: 1 }),
    ]);

    if (editionCount > 0) {
      return {
        edition,
        total,
        players: docs.map((doc) => mapPlayerDocument(doc as Record<string, unknown>) as unknown as Player),
        positions: positionsRaw
          .map((p) => String(p ?? "").trim().toUpperCase())
          .filter(Boolean)
          .sort(),
      };
    }
  } catch {
    // Fall through to the bundled JSON catalog when the database is unavailable.
  }

  const all = await loadFallback(edition);
  const filtered = filterInMemory(all, query);
  return {
    edition,
    total: filtered.length,
    players: filtered.slice(skip, skip + query.size),
    positions: Array.from(new Set(all.map((p) => p.position.toUpperCase()))).sort(),
  };
}
