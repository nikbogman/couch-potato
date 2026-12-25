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
export type Person = { id: number; name: string; profilePath: string | null; department: string | null; knownFor?: string[] };

/** Known-for titles shown under a person: a hint at who they are, not a filmography. */
const KNOWN_FOR = 3;

const toPerson = (i: { id: number; name?: string; profile_path?: string | null; known_for_department?: string; known_for?: TmdbItem[] }): Person => {
  const p: Person = { id: i.id, name: i.name ?? "", profilePath: i.profile_path ?? null, department: i.known_for_department || null };
  const known = (i.known_for ?? []).map((k) => k.title ?? k.name ?? "").filter(Boolean).slice(0, KNOWN_FOR);
  if (known.length) p.knownFor = known;
  return p;
};

/** People shown above the titles: enough to pick the one meant, not a directory. */
const PEOPLE = 6;

/**
 * GET /api/search?q=: titles (movies and shows) and, separately, the people the query names. One TMDB call.
 * top: whether TMDB's best hit is a person or a title (the phone's Top result), null with no hits.
 */
export async function search(ctx: Ctx, q: string) {
  if (!q) return Response.json({ results: [], people: [], top: null });
  try {
    const items = (await ctx.tmdb.list("/search/multi", { query: q, include_adult: "false" })).filter(
      (i) => i.media_type === "person" || i.media_type === "movie" || i.media_type === "tv",
    );
    return Response.json({
      results: items.map((i) => toResult(i)).filter((r) => r !== null),
      people: items.filter((i) => i.media_type === "person").slice(0, PEOPLE).map(toPerson),
      top: items[0] ? (items[0].media_type === "person" ? "person" : "title") : null,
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

/** TMDB's genre ids, films' and series' together, for a hero's "Crime, Mystery". They don't change. */
const GENRES: Record<number, string> = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family",
  14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-fi", 53: "Thriller",
  10752: "War", 37: "Western", 10759: "Action", 10762: "Kids", 10765: "Sci-fi", 10766: "Soap", 10768: "War",
};

/** Hero slides on the phone's Explore: films and series trending this week that have a backdrop. */
const HERO = 5;

/** GET /api/trending/all: the week's films and series together, with backdrop and genres, for the hero. */
export async function trendingAll(ctx: Ctx) {
  try {
    const items = await ctx.tmdb.list("/trending/all/week");
    const hero = items
      .filter((i) => i.backdrop_path)
      .flatMap((i) => {
        const r = toResult(i);
        if (!r) return [];
        const genres = [...new Set((i.genre_ids ?? []).map((g) => GENRES[g]).filter((g) => g !== undefined))].slice(0, 2);
        return [{ ...r, backdropPath: i.backdrop_path!, genres }];
      })
      .slice(0, HERO);
    return Response.json({ results: hero });
  } catch {
    return fail(502, "TMDB request failed");
  }
}

/** GET /api/people/popular: who people are looking up this week, for the empty search. */
export async function popularPeople(ctx: Ctx) {
  try {
    const items = await ctx.tmdb.list("/person/popular");
    return Response.json({ people: items.slice(0, 12).map(toPerson) });
  } catch {
    return fail(502, "TMDB request failed");
  }
}

/** GET /api/discover/:type?genre=80: a genre's most popular films or series. */
export function discover(ctx: Ctx, type: MediaType, genre: string) {
  if (!/^\d{1,6}$/.test(genre)) return Promise.resolve(fail(400, "genre must be a TMDB genre id"));
  return results(ctx, `/discover/${type}`, { with_genres: genre, sort_by: "popularity.desc", include_adult: "false", "vote_count.gte": "50" }, type);
}
