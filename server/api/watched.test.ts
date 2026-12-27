import { expect, test } from "bun:test";
import { createApi } from ".";
import { tmdbLookup } from "../collection/routes";
import { createCollection, type EntryView, type Key } from "../collection/store";
import { memoryD1, memoryStore } from "../progress/testDb";
import { createTmdb } from "../tmdb/client";

const TODAY = "2026-11-08";
const NOW = 5000;
const ep = (n: number, airDate: string | null = "2020-01-01") => ({ episode_number: n, air_date: airDate });

/** Series 10: specials, two aired seasons, and one announced with nothing aired. Series 11: its second season is still airing. */
const SHOWS: Record<string, Record<string, unknown[]>> = {
  "10": { "0": [ep(1)], "1": [ep(1), ep(2)], "2": [ep(1), ep(2)], "3": [ep(1, "2099-01-01"), ep(2, null)] },
  "11": { "1": [ep(1)], "2": [ep(1), ep(2, "2099-01-01")] },
};

/** One account's API and lists. `tmdb.status` makes TMDB requests fail with it (only `tmdb.failing`'s, when set); `tmdb.calls` records them. */
function setup() {
  const tmdb = { status: 200, failing: "", calls: [] as string[] };
  const fetch = (async (url: string) => {
    const path = new URL(url).pathname.replace("/3", "");
    tmdb.calls.push(path);
    if (tmdb.status !== 200 && (!tmdb.failing || tmdb.failing === path)) return new Response("{}", { status: tmdb.status });
    const [, kind, id, , season] = path.split("/");
    if (kind === "movie") return Response.json({ id: Number(id), title: `Movie ${id}`, release_date: "2001-02-03", poster_path: "/m.jpg" });
    if (season) return Response.json({ episodes: SHOWS[id!]![season] });
    const seasons = Object.entries(SHOWS[id!]!).map(([n, eps]) => ({ season_number: Number(n), episode_count: eps.length }));
    return Response.json({ id: Number(id), name: `Show ${id}`, first_air_date: "2020-01-01", poster_path: "/s.jpg", seasons });
  }) as unknown as typeof globalThis.fetch;

  const db = memoryD1();
  const account = (userId: number, now = NOW) => {
    const collection = createCollection(db, userId, tmdbLookup(createTmdb("KEY", fetch)), () => now);
    const api = createApi({ apiKey: "KEY", fetch, progress: memoryStore(undefined, userId, db), collection, today: () => TODAY });
    const send = (path: string, method: string, body: unknown) => api(new Request(`http://x${path}`, { method, body: JSON.stringify(body) }));
    return {
      collection,
      film: async (position: number, tmdbId = 1) =>
        (await send("/api/progress", "POST", { mediaType: "movie", tmdbId, position, duration: 100 })).status,
      episode: async (season: number, episode: number, position = 95, tmdbId = 10) =>
        (await send("/api/progress", "POST", { mediaType: "tv", tmdbId, season, episode, position, duration: 100 })).status,
      mark: async (season: number, episode?: number, watched = true, tmdbId = 10) =>
        (await send(`/api/tv/${tmdbId}/season/${season}/watched`, "PUT", { watched, episode })).status,
      saved: async (query: string) => ((await (await api(new Request(`http://x/api/progress?${query}`))).json()) as any).progress,
    };
  };
  return { tmdb, account, ...account(1) };
}

const FILM: Key = { mediaType: "movie", tmdbId: 1 };
const SHOW: Key = { mediaType: "tv", tmdbId: 10 };
const WATCHED: EntryView = { status: "watched", favourite: false, watchedAt: NOW };
const ABSENT: EntryView = { status: null, favourite: false, watchedAt: null };
const FILM_QUERY = "mediaType=movie&id=1";

/** Every episode of series 10 but the last one of season 2. */
async function allButLast(a: ReturnType<typeof setup>) {
  for (const [s, e] of [[1, 1], [1, 2], [2, 1]] as const) await a.episode(s, e);
}

test("a film is added once played past 90%, with its title, year, poster and date", async () => {
  const a = setup();
  await a.film(89);
  expect(await a.collection.entry(FILM)).toEqual(ABSENT);
  expect(a.tmdb.calls).toEqual([]);
  expect(await a.film(90)).toBe(204);
  expect((await a.collection.list("watched")).items).toEqual([
    { id: 1, mediaType: "movie", title: "Movie 1", year: "2001", posterPath: "/m.jpg", addedAt: NOW, watchedAt: NOW, favourite: false },
  ]);
  expect(await a.saved(FILM_QUERY)).toEqual({ position: 90, duration: 100, finished: true });

  await a.film(95, 2); // first save already past 90%
  expect((await a.collection.entry({ mediaType: "movie", tmdbId: 2 })).status).toBe("watched");
});

test("To watch moves to Watched; a Watched title keeps its date and favourite", async () => {
  const a = setup();
  await a.collection.setStatus(FILM, "to_watch");
  await a.film(95);
  expect(await a.collection.entry(FILM)).toEqual(WATCHED);
  expect((await a.collection.list("to_watch")).items).toEqual([]);

  await a.collection.setStatus(SHOW, "to_watch");
  await allButLast(a);
  await a.episode(2, 2);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);

  const b = setup();
  await b.account(1, 100).collection.setFavourite(FILM, true); // watched and loved earlier
  await b.film(95);
  expect(await b.collection.entry(FILM)).toEqual({ status: "watched", favourite: true, watchedAt: 100 });
});

test("a film taken off Watched comes back only when watched again from before 90%", async () => {
  const a = setup();
  await a.film(95);
  await a.collection.setStatus(FILM, null);
  a.tmdb.calls = [];
  await a.film(96);
  await a.film(100);
  expect(await a.collection.entry(FILM)).toEqual(ABSENT);
  expect(a.tmdb.calls).toEqual([]);
  await a.film(10);
  await a.film(95);
  expect(await a.collection.entry(FILM)).toEqual(WATCHED);
});

test("a series is added on its last missing episode, whichever that is; specials and an unaired season don't count", async () => {
  const a = setup();
  for (const [s, e] of [[2, 1], [2, 2], [1, 2]] as const) await a.episode(s, e);
  expect(await a.collection.entry(SHOW)).toEqual(ABSENT); // S1 E1 is missing
  await a.episode(1, 1);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
  expect((await a.collection.list("watched")).items[0]).toMatchObject({ title: "Show 10", year: "2020", posterPath: "/s.jpg" });
});

test("a series taken off Watched comes back only when an episode is watched again", async () => {
  const a = setup();
  await allButLast(a);
  await a.episode(2, 2);
  await a.collection.setStatus(SHOW, null);
  a.tmdb.calls = [];
  await a.episode(2, 2, 100);
  expect(await a.collection.entry(SHOW)).toEqual(ABSENT);
  expect(a.tmdb.calls).toEqual([]);
  await a.episode(1, 1, 10);
  await a.episode(1, 1);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
});

test("a season still airing holds its series back, and specials never trigger", async () => {
  const a = setup();
  await a.episode(1, 1, 95, 11);
  await a.episode(2, 1, 95, 11);
  expect(await a.collection.entry({ mediaType: "tv", tmdbId: 11 })).toEqual(ABSENT);

  a.tmdb.calls = [];
  await a.episode(0, 1);
  await a.mark(0);
  expect(a.tmdb.calls).toEqual(["/tv/10/season/0"]); // marking reads the season; nothing else is asked
});

test("marking the last episode or season watched by hand adds the series", async () => {
  const a = setup();
  await a.mark(1);
  expect(await a.collection.entry(SHOW)).toEqual(ABSENT);
  expect(await a.mark(2)).toBe(204);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);

  await a.collection.setStatus(SHOW, null);
  a.tmdb.calls = [];
  await a.mark(2); // already finished
  await a.mark(1, 1);
  expect(await a.collection.entry(SHOW)).toEqual(ABSENT);
  expect(a.tmdb.calls).toEqual(["/tv/10/season/2", "/tv/10/season/1"]);

  await a.mark(1, 1, false); // unmarking never touches the lists
  expect(await a.collection.entry(SHOW)).toEqual(ABSENT);
  await a.mark(1, 1);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
  await a.mark(1, 1, false);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
});

test("marking answers 502 and marks nothing when TMDB fails during the add", async () => {
  const a = setup();
  await a.mark(1);
  // The season being marked loads; the series lookup that follows fails.
  Object.assign(a.tmdb, { status: 500, failing: "/tv/10" });
  expect(await a.mark(2)).toBe(502);
  expect(await a.saved("mediaType=tv&id=10&season=2&episode=1")).toBeNull();
  a.tmdb.status = 200;
  expect(await a.mark(2)).toBe(204);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
});

test("TMDB failing as a film or episode passes 90% still saves, and the next save adds it", async () => {
  const a = setup();
  await allButLast(a);
  a.tmdb.status = 500;
  expect(await a.film(95)).toBe(204);
  expect(await a.episode(2, 2)).toBe(204);
  expect((await a.saved(FILM_QUERY)).finished).toBe(false);
  expect((await a.saved(FILM_QUERY)).position).toBeCloseTo(90);
  expect(await a.collection.entry(FILM)).toEqual(ABSENT);
  a.tmdb.status = 200;
  await a.film(96);
  await a.episode(2, 2, 96);
  expect(await a.collection.entry(FILM)).toEqual(WATCHED);
  expect(await a.collection.entry(SHOW)).toEqual(WATCHED);
});

test("a title TMDB doesn't know stays finished and isn't retried", async () => {
  const a = setup();
  a.tmdb.status = 404;
  expect(await a.film(95)).toBe(204);
  expect(await a.episode(1, 1)).toBe(204);
  expect(await a.saved(FILM_QUERY)).toEqual({ position: 95, duration: 100, finished: true });
  a.tmdb.calls = [];
  await a.film(96);
  await a.episode(1, 1, 96);
  expect(a.tmdb.calls).toEqual([]);
});

test("two saves passing 90% at once both succeed and leave one entry, on that account only", async () => {
  const a = setup();
  expect(await Promise.all([a.film(95), a.film(96)])).toEqual([204, 204]);
  expect((await a.collection.list("watched")).total).toBe(1);
  expect((await a.account(2).collection.list("watched")).total).toBe(0);
});
