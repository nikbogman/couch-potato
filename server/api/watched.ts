// Titles go on the Watched list by themselves: a film once played through, a series once every episode out so far is.
import type { Ctx } from "./http";
import { realSeasons } from "./series";

/** What has just been finished. `episodes` are those of `season`, not necessarily saved as finished yet. */
export type Finished = { mediaType: "movie"; tmdbId: number } | { mediaType: "tv"; tmdbId: number; season: number; episodes: number[] };

/** Every episode of every season with something aired is finished. An unaired one in such a season holds the series back. */
async function complete(ctx: Ctx, f: Finished & { mediaType: "tv" }) {
  const done = new Set((await ctx.progress.finishedEpisodes(f.tmdbId)).map((e) => `${e.season}-${e.episode}`));
  for (const e of f.episodes) done.add(`${f.season}-${e}`);
  const tv = await ctx.tmdb.tv(f.tmdbId);
  // One at a time, the season just watched first, stopping at the first incomplete one: usually two requests.
  const seasons = realSeasons(tv)
    .map((s) => s.season_number)
    .sort((a, b) => Number(b === f.season) - Number(a === f.season));
  let anyAired = false;
  for (const season of seasons) {
    const episodes = await ctx.tmdb.season(f.tmdbId, season);
    if (!episodes.some((e) => !!e.air_date && e.air_date <= ctx.today())) continue;
    anyAired = true;
    if (episodes.some((e) => !done.has(`${season}-${e.episode_number}`))) return false;
  }
  return anyAired;
}

/** Add to Watched what finishing this completes. Throws when TMDB fails. */
export async function addFinished(ctx: Ctx, f: Finished) {
  const key = { mediaType: f.mediaType, tmdbId: f.tmdbId };
  if (f.mediaType === "tv" && ((await ctx.collection.entry(key)).status === "watched" || !(await complete(ctx, f)))) return;
  await ctx.collection.addWatched(key);
}
