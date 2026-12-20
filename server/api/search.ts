import type { Tmdb } from "../tmdb/client";
import type { TmdbItem } from "../tmdb/types";
import { fail, tmdbError, type Ctx } from "./http";

export type MediaType = "movie" | "tv";

export type SearchResult = {
  id: number;
  mediaType: MediaType;
  title: string;
  year: string | null;
  posterPath: string | null;
};

export function toResult(i: TmdbItem, fallback?: MediaType): SearchResult | null {
  const type = i.media_type ?? fallback;
  if (type !== "movie" && type !== "tv") return null;
  const date = type === "movie" ? i.release_date : i.first_air_date;
  return {
    id: i.id,
    mediaType: type,
    title: (type === "movie" ? i.title : i.name) ?? "",
    year: date?.slice(0, 4) || null,
    posterPath: i.poster_path ?? null,
  };
}

async function results(ctx: Ctx, path: string, params: Record<string, string>, fallback?: MediaType) {
  try {
    const items = await ctx.tmdb.list(path, params);
    return Response.json({ results: items.map((i) => toResult(i, fallback)).filter((r) => r !== null) });
  } catch {
    return fail(502, "TMDB request failed");
  }
}

/** TMDB's multi search, movies and shows only. Throws like `Tmdb`. */
export const searchTitles = async (tmdb: Tmdb, q: string) =>
  (await tmdb.list("/search/multi", { query: q, include_adult: "false" })).map((i) => toResult(i)).filter((r) => r !== null);

/** An actor, director or writer: a search hit, or the head of their page. */
export type Person = { id: number; name: string; profilePath: string | null; department: string | null };

const toPerson = (i: { id: number; name?: string; profile_path?: string | null; known_for_department?: string }): Person => ({
  id: i.id,
  name: i.name ?? "",
  profilePath: i.profile_path ?? null,
  department: i.known_for_department || null,
});

/** People shown above the titles: enough to pick the one meant, not a directory. */
const PEOPLE = 6;

/** GET /api/search?q=: titles (movies and shows) and, separately, the people the query names. One TMDB call. */
export async function search(ctx: Ctx, q: string) {
  if (!q) return Response.json({ results: [], people: [] });
  try {
    const items = await ctx.tmdb.list("/search/multi", { query: q, include_adult: "false" });
    return Response.json({
      results: items.map((i) => toResult(i)).filter((r) => r !== null),
      people: items.filter((i) => i.media_type === "person").slice(0, PEOPLE).map(toPerson),
    });
  } catch {
    return fail(502, "TMDB request failed");
  }
}

/** The crew jobs that make a title someone's own; acting is the cast list. */
const AUTHORED = new Set(["Director", "Creator", "Screenplay", "Writer"]);
/** Talk, news and reality shows: guest spots that would bury the films. */
const APPEARANCES = new Set([10767, 10763, 10764]);
/** A person's page holds this many titles, most popular first. */
const CREDITS = 60;

/** GET /api/person/:id: who they are, and the films and series they acted in or directed, wrote or created. */
export async function person(ctx: Ctx, id: string) {
  try {
    const p = await ctx.tmdb.person(id);
    const credits = [...(p.combined_credits?.cast ?? []), ...(p.combined_credits?.crew ?? []).filter((c) => AUTHORED.has(c.job ?? ""))]
      .filter((i) => !i.genre_ids?.some((g) => APPEARANCES.has(g)))
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    const seen = new Set<string>();
    const results: SearchResult[] = [];
    for (const i of credits) {
      const r = toResult(i);
      if (!r || seen.has(`${r.mediaType}-${r.id}`)) continue;
      seen.add(`${r.mediaType}-${r.id}`);
      results.push(r);
      if (results.length === CREDITS) break;
    }
    return Response.json({ ...toPerson(p), results });
  } catch (e) {
    return tmdbError(e);
  }
}

/** GET /api/trending/:type */
export const trending = (ctx: Ctx, type: MediaType) => results(ctx, `/trending/${type}/week`, {}, type);
