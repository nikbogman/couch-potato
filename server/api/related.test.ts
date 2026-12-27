import { expect, test } from "bun:test";
import { createApi } from ".";
import { createCollection } from "../collection/store";
import { memoryD1, memoryStore, memoryStores } from "../progress/testDb";
import { assembleRows, rankForYou, strongest } from "./related";

const m = (id: number, extra: object = {}) => ({ id, title: `M${id}`, release_date: "2000-01-01", poster_path: null, ...extra });
const ids = (rs: { id: number }[]) => rs.map((r) => r.id);
const DAY = 86_400_000;

test("rows keep a title once, in its first row, never show the title itself, and drop empty rows", () => {
  const rows = assembleRows("movie", 1, [
    { kind: "followUp", title: "Saga", items: [m(1), m(2), m(3)] },
    { kind: "author", title: "More from A", items: [m(2), m(4)] },
    { kind: "genre", title: "More Drama", items: [m(3)] },
    { kind: "suggested", title: "You might also like", items: [m(4), m(5)] },
  ]);
  expect(rows.map((r) => [r.kind, ids(r.results)])).toEqual([
    ["followUp", [2, 3]],
    ["author", [4]],
    ["suggested", [5]],
  ]);
});

test("for you: shared suggestions win, recent beats old, known titles are left out", () => {
  const now = 100 * DAY;
  const seed = (tmdbId: number, at: number, weight: number, recs: number[]) => ({ mediaType: "movie" as const, tmdbId, at, weight, recs: recs.map((id) => m(id)) });
  const ranked = rankForYou(
    [seed(1, now, 2, [10, 11, 12]), seed(2, now, 2, [12, 13]), seed(3, now - 120 * DAY, 3, [14])],
    new Set(["movie-11"]),
    now,
  );
  expect(ids(ranked)).toEqual([12, 10, 13, 14]); // 12 from two seeds; 11 already known; 14's seed is four months old
  expect(strongest([seed(3, now - 120 * DAY, 3, []), seed(1, now, 1, [])], now, 1)[0]!.tmdbId).toBe(1);
});

test("seeds: each title once, from progress and the collection, at its strongest and latest", async () => {
  const db = memoryD1();
  let t = 1000;
  const progress = memoryStore(() => t, 1, db);
  const collection = createCollection(db, 1, async () => ({ title: "X", year: null, posterPath: null }), () => t);
  await progress.save({ mediaType: "movie", tmdbId: 5, position: 10, duration: 100 });
  t = 2000;
  await collection.setStatus({ mediaType: "movie", tmdbId: 5 }, "watched");
  await progress.save({ mediaType: "tv", tmdbId: 7, season: 1, episode: 1, position: 1, duration: 1 });
  await memoryStore(() => t, 2, db).save({ mediaType: "movie", tmdbId: 9, position: 1, duration: 2 }); // someone else's
  const seeds = (await progress.seeds()).sort((a, b) => a.tmdbId - b.tmdbId);
  expect(seeds.map((s) => s.tmdbId)).toEqual([5, 7]);
  expect(seeds[1]).toEqual({ mediaType: "tv", tmdbId: 7, at: 2000, weight: 1.1 });
});

function fakeTmdb(routes: Record<string, unknown>) {
  const called: string[] = [];
  const fetch = async (url: string) => {
    const u = new URL(url);
    called.push(u.pathname + (u.searchParams.get("with_genres") ? `?g=${u.searchParams.get("with_genres")}` : ""));
    const body = routes[u.pathname.replace("/3", "")];
    return body ? Response.json(body) : new Response("{}", { status: 404 });
  };
  return { fetch: fetch as typeof globalThis.fetch, called };
}

test("related movie: franchise in release order, director's films, both genres, then suggestions", async () => {
  const { fetch, called } = fakeTmdb({
    "/movie/603": {
      id: 603,
      genres: [{ id: 28, name: "Action" }, { id: 878, name: "Science Fiction" }, { id: 1, name: "Extra" }],
      belongs_to_collection: { id: 2344, name: "The Matrix Collection" },
      credits: { crew: [{ id: 9, name: "Writer W", job: "Writer" }, { id: 172, name: "Lana Wachowski", job: "Director" }] },
      recommendations: { results: [{ ...m(50), media_type: "movie" }] },
    },
    "/collection/2344": { parts: [m(624860, { release_date: "2021-12-16" }), m(603, { release_date: "1999-03-31" }), m(604, { release_date: "2003-05-15" })] },
    "/person/172/movie_credits": { crew: [m(70, { job: "Writer", popularity: 99 }), m(71, { job: "Director", popularity: 1 }), m(72, { job: "Director", popularity: 5 })] },
    "/discover/movie": { results: [m(80)] },
  });
  const res = await createApi({ apiKey: "K", fetch, ...memoryStores(fetch) })(new Request("http://x/api/related/movie/603"));
  const { rows } = (await res.json()) as { rows: { kind: string; title: string; results: { id: number }[] }[] };
  expect(rows.map((r) => [r.title, ids(r.results)])).toEqual([
    ["The Matrix Collection", [604, 624860]],
    ["More from Lana Wachowski", [72, 71]],
    ["More Action & Science Fiction", [80]],
    ["You might also like", [50]],
  ]);
  expect(called).toContain("/3/discover/movie?g=28,878");
});

test("related series: creator's shows by Creator/Writer credits; a failed side lookup only drops its row", async () => {
  const { fetch } = fakeTmdb({
    "/tv/95396": { id: 95396, name: "Severance", created_by: [{ id: 1, name: "Dan Erickson" }], genres: [], recommendations: { results: [{ id: 2, name: "Dark", media_type: "tv" }] } },
  });
  const res = await createApi({ apiKey: "K", fetch, ...memoryStores(fetch) })(new Request("http://x/api/related/tv/95396"));
  expect(res.status).toBe(200);
  const { rows } = (await res.json()) as { rows: unknown[] };
  expect(rows).toEqual([{ kind: "suggested", title: "You might also like", results: [{ id: 2, mediaType: "tv", title: "Dark", year: null, posterPath: null }] }]);
});

test("related: an unknown title is a 404", async () => {
  const { fetch } = fakeTmdb({});
  const res = await createApi({ apiKey: "K", fetch, ...memoryStores(fetch) })(new Request("http://x/api/related/movie/1"));
  expect(res.status).toBe(404);
});

test("for you: asks TMDB about what was watched and leaves it out of the answer", async () => {
  const progress = memoryStore();
  await progress.save({ mediaType: "movie", tmdbId: 603, position: 10, duration: 100 });
  const { fetch, called } = fakeTmdb({ "/movie/603/recommendations": { results: [m(603), m(604)] } });
  const { collection } = memoryStores(fetch);
  const res = await createApi({ apiKey: "K", fetch, progress, collection })(new Request("http://x/api/for-you"));
  expect(ids(((await res.json()) as { results: { id: number }[] }).results)).toEqual([604]);
  expect(called).toEqual(["/3/movie/603/recommendations"]);
  const empty = await createApi({ apiKey: "K", fetch, ...memoryStores(fetch) })(new Request("http://x/api/for-you"));
  expect(await empty.json()).toEqual({ results: [] });
});
