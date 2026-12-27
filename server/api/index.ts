// `/api/*` routing. Each route's handler lives in the file named after its resource.
import type { Collection } from "../collection/store";
import type { ProgressStore } from "../progress/store";
import { createTmdb } from "../tmdb/client";
import { notFound, type Ctx } from "./http";
import { movie } from "./movie";
import { credits } from "./credits";
import { continueWatching, getProgress, hide, saveProgress } from "./progress";
import { forYou, related } from "./related";
import { discover, popularPeople, person, search, trending, trendingAll, type MediaType } from "./search";
import { season, series, setWatched } from "./series";

export type { SearchResult } from "./search";

export function createApi({
  apiKey,
  fetch,
  progress,
  collection,
  today = () => new Date().toISOString().slice(0, 10),
}: {
  apiKey: string;
  /** Injectable for tests. */
  fetch?: typeof globalThis.fetch;
  progress: ProgressStore;
  collection: Collection;
  today?: () => string;
}) {
  const ctx: Ctx = { tmdb: createTmdb(apiKey, fetch), progress, collection, today };

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const path = url.pathname;
    let m: RegExpMatchArray | null;

    if (path === "/api/search") return search(ctx, (url.searchParams.get("q") ?? "").trim());
    if ((m = path.match(/^\/api\/person\/(\d+)$/))) return person(ctx, m[1]!);
    if ((m = path.match(/^\/api\/credits\/(movie|tv)\/(\d+)$/))) return credits(ctx, m[1] as MediaType, m[2]!);
    if ((m = path.match(/^\/api\/trending\/(movie|tv)$/))) return trending(ctx, m[1] as MediaType);
    if (path === "/api/trending/all") return trendingAll(ctx);
    if (path === "/api/people/popular") return popularPeople(ctx);
    if ((m = path.match(/^\/api\/discover\/(movie|tv)$/))) return discover(ctx, m[1] as MediaType, url.searchParams.get("genre") ?? "");
    if ((m = path.match(/^\/api\/movie\/(\d+)$/))) return movie(ctx, m[1]!);
    if ((m = path.match(/^\/api\/tv\/(\d+)$/))) return series(ctx, m[1]!);
    if ((m = path.match(/^\/api\/tv\/(\d+)\/season\/(\d+)$/))) return season(ctx, Number(m[1]), Number(m[2]));
    if ((m = path.match(/^\/api\/tv\/(\d+)\/season\/(\d+)\/watched$/)) && req.method === "PUT") return setWatched(ctx, Number(m[1]), Number(m[2]), req);
    if ((m = path.match(/^\/api\/related\/(movie|tv)\/(\d+)$/))) return related(ctx, m[1] as MediaType, m[2]!);
    if (path === "/api/for-you") return forYou(ctx);
    if (path === "/api/continue") return continueWatching(ctx);
    if ((m = path.match(/^\/api\/continue\/(movie|tv)\/(\d+)$/)) && req.method === "DELETE") return hide(ctx, m[1] as MediaType, Number(m[2]));
    if (path === "/api/progress") return req.method === "POST" ? saveProgress(ctx, req) : getProgress(ctx, url.searchParams);
    return notFound();
  };
}
