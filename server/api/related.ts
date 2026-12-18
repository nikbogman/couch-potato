// "More like this" on a title page, and "Recommended for you" on Home. Everything comes from TMDB; Home's row is ranked by
// what this viewer watched and kept (their progress and collection).
import type { Seed } from "../progress/store";
import type { TmdbItem } from "../tmdb/types";
import { tmdbError, type Ctx } from "./http";
import { toResult, type MediaType, type SearchResult } from "./search";

export type RelatedRow = { kind: "followUp" | "author" | "genre" | "suggested"; title: string; results: SearchResult[] };
type Draft = Omit<RelatedRow, "results"> & { items: TmdbItem[] };

const ROW_MAX = 20;
/** A row's extra lookups may fail on their own: the row is left out, the page still shows. */
const orNone = (p: Promise<TmdbItem[]>) => p.catch(() => [] as TmdbItem[]);
const byPopularity = (a: TmdbItem, b: TmdbItem) => (b.popularity ?? 0) - (a.popularity ?? 0);

/** Rows in the order given. A title shows once, in its first row, and the title itself never; empty rows are dropped. */
export function assembleRows(type: MediaType, self: number, drafts: Draft[]): RelatedRow[] {
  const seen = new Set([`${type}-${self}`]);
  return drafts
    .map(({ items, ...row }) => {
      const results: SearchResult[] = [];
      for (const r of items.map((i) => toResult(i, type))) {
        const k = r && `${r.mediaType}-${r.id}`;
        if (!r || seen.has(k!) || results.length >= ROW_MAX) continue;
        seen.add(k!);
        results.push(r);
      }
      return { ...row, results };
    })
    .filter((r) => r.results.length);
}

/** GET /api/related/:type/:id: the rest of its franchise (films), more from its director or creator, more of its genres, then TMDB's suggestions. */
export async function related(ctx: Ctx, type: MediaType, id: string) {
  try {
    // One call brings the details, the crew and TMDB's suggestions.
    const t = type === "movie" ? await ctx.tmdb.movie(id, { append_to_response: "credits,recommendations" }) : await ctx.tmdb.tv(id, { append_to_response: "recommendations" });
    const author = "credits" in t ? t.credits?.crew?.find((c) => c.job === "Director") : "created_by" in t ? t.created_by?.[0] : undefined;
    const jobs = type === "movie" ? ["Director"] : ["Creator", "Writer"];
    // The first two genres together (TMDB's comma is AND): "Action & Science Fiction" is closer than all of Action.
    const genres = (t.genres ?? []).slice(0, 2);
    const franchise = "belongs_to_collection" in t ? t.belongs_to_collection : null;
    const [parts, authored, genre] = await Promise.all([
      franchise ? orNone(ctx.tmdb.collection(franchise.id)) : [],
      author ? orNone(ctx.tmdb.crewCredits(author.id, type).then((c) => c.filter((i) => jobs.includes(i.job ?? "")).sort(byPopularity))) : [],
      genres.length
        ? orNone(ctx.tmdb.list(`/discover/${type}`, { with_genres: genres.map((g) => g.id).join(","), sort_by: "popularity.desc", "vote_count.gte": "200" }))
        : [],
    ]);
    const releaseDate = (i: TmdbItem) => i.release_date || "9999"; // unreleased parts last
    return Response.json({
      rows: assembleRows(type, t.id, [
        { kind: "followUp", title: franchise?.name ?? "", items: parts.sort((a, b) => releaseDate(a).localeCompare(releaseDate(b))) },
        { kind: "author", title: `More from ${author?.name ?? ""}`, items: authored },
        { kind: "genre", title: `More ${genres.map((g) => g.name).join(" & ")}`, items: genre },
        { kind: "suggested", title: "You might also like", items: t.recommendations?.results ?? [] },
      ]),
    });
  } catch (status) {
    return tmdbError(status);
  }
}

const DAY = 86_400_000;
/** A title watched a month ago counts half as much as one watched today. */
const HALF_LIFE = 30 * DAY;
/** How many of the strongest seeds get asked for suggestions (one TMDB call each). */
export const SEEDS = 8;
const strength = (s: Seed, now: number) => s.weight * 0.5 ** (Math.max(0, now - s.at) / HALF_LIFE);

/**
 * Ranks TMDB's suggestions for this viewer. Each seed (something they watched or kept) scores its weight, fading with age;
 * a suggestion earns its seed's score, more near the top of that seed's list, and adds up across seeds, so a title
 * several of their favourites point at comes first. Anything they already know (watched, started, on a list) is left out.
 */
export function rankForYou(seeds: (Seed & { recs: TmdbItem[] })[], known: Set<string>, now: number, limit = ROW_MAX): SearchResult[] {
  const score = new Map<string, { r: SearchResult; s: number }>();
  for (const seed of seeds) {
    const st = strength(seed, now);
    seed.recs.forEach((item, rank) => {
      const r = toResult(item, seed.mediaType);
      if (!r) return;
      const k = `${r.mediaType}-${r.id}`;
      if (known.has(k)) return;
      const e = score.get(k) ?? { r, s: 0 };
      e.s += st * (1 - rank / (seed.recs.length + 1));
      score.set(k, e);
    });
  }
  return [...score.values()].sort((a, b) => b.s - a.s).slice(0, limit).map((e) => e.r);
}

/** The seeds worth asking TMDB about: the strongest after fading with age. */
export const strongest = (seeds: Seed[], now: number, n = SEEDS) =>
  [...seeds].sort((a, b) => strength(b, now) - strength(a, now)).slice(0, n);

/** GET /api/for-you: empty until there is something to go on. */
export async function forYou(ctx: Ctx, now = Date.now()) {
  const seeds = await ctx.progress.seeds();
  const known = new Set(seeds.map((s) => `${s.mediaType}-${s.tmdbId}`));
  const asked = await Promise.all(
    strongest(seeds, now).map(async (s) => ({ ...s, recs: await orNone(ctx.tmdb.list(`/${s.mediaType}/${s.tmdbId}/recommendations`)) })),
  );
  return Response.json({ results: rankForYou(asked, known, now) });
}
