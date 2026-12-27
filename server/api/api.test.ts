import { expect, test } from "bun:test";
import { createApi } from ".";
import { memoryStores } from "../progress/testDb";

type Fetch = (url: string) => Promise<Response>;

function api(fetch: Fetch) {
  const f = fetch as typeof globalThis.fetch;
  return createApi({ apiKey: "KEY", fetch: f, ...memoryStores(f) });
}
const get = (a: ReturnType<typeof api>, q?: string) =>
  a(new Request(`http://x/api/search${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`));

test("search keeps movies and tv in TMDB order, lists people apart, and maps fields", async () => {
  let called = "";
  const res = await get(
    api(async (url) => {
      called = url;
      return Response.json({
        results: [
          { media_type: "tv", id: 1, name: "Severance", first_air_date: "2022-02-18", poster_path: "/s.jpg" },
          { media_type: "person", id: 2, name: "Seven Someone", profile_path: "/p.jpg", known_for_department: "Acting" },
          { media_type: "movie", id: 3, title: "Se7en", release_date: "1995-09-22", poster_path: null },
          { media_type: "movie", id: 4, title: "Untitled", release_date: "" },
        ],
      });
    }),
    "sev",
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    results: [
      { id: 1, mediaType: "tv", title: "Severance", year: "2022", posterPath: "/s.jpg" },
      { id: 3, mediaType: "movie", title: "Se7en", year: "1995", posterPath: null },
      { id: 4, mediaType: "movie", title: "Untitled", year: null, posterPath: null },
    ],
    people: [{ id: 2, name: "Seven Someone", profilePath: "/p.jpg", department: "Acting" }],
    top: "title",
  });
  const u = new URL(called);
  expect(u.pathname).toBe("/3/search/multi");
  expect(u.searchParams.get("query")).toBe("sev");
  expect(u.searchParams.get("language")).toBe("en-US");
  expect(u.searchParams.get("api_key")).toBe("KEY");
});

test("blank query returns no results without calling TMDB", async () => {
  const res = await get(api(() => Promise.reject(new Error("should not be called"))), "   ");
  expect(await res.json()).toEqual({ results: [], people: [], top: null });
  const missing = await get(api(() => Promise.reject(new Error("should not be called"))));
  expect(await missing.json()).toEqual({ results: [], people: [], top: null });
});

test("TMDB failure becomes a 502 that does not leak the key", async () => {
  for (const f of [
    async () => new Response("nope", { status: 401 }),
    async () => {
      throw new Error("boom https://api.themoviedb.org/3/x?api_key=KEY");
    },
  ]) {
    const res = await get(api(f), "sev");
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("KEY");
  }
});

test("search names a person as the top result when TMDB ranks them first, with what they're known for", async () => {
  const res = await get(
    api(async () =>
      Response.json({
        results: [
          { media_type: "person", id: 525, name: "Christopher Nolan", known_for_department: "Directing", known_for: [{ title: "Inception" }, { title: "Interstellar" }, { name: "Westworld" }, { title: "Tenet" }] },
          { media_type: "movie", id: 872585, title: "Oppenheimer", release_date: "2023-07-19" },
        ],
      }),
    ),
    "nolan",
  );
  const body = (await res.json()) as { top: string; people: { knownFor?: string[] }[] };
  expect(body.top).toBe("person");
  expect(body.people[0]!.knownFor).toEqual(["Inception", "Interstellar", "Westworld"]);
});

test("trending/all keeps films and series with a backdrop, adds genre names, and stops at five", async () => {
  let called = "";
  const items = [
    { media_type: "tv", id: 1, name: "Silent Night", first_air_date: "2026-01-01", backdrop_path: "/b.jpg", genre_ids: [80, 9648, 18] },
    { media_type: "person", id: 2, name: "Someone", backdrop_path: "/x.jpg" },
    { media_type: "movie", id: 3, title: "No backdrop" },
    ...Array.from({ length: 6 }, (_, i) => ({ media_type: "movie", id: 10 + i, title: `M${i}`, backdrop_path: "/m.jpg" })),
  ];
  const res = await api(async (url) => ((called = url), Response.json({ results: items })))(new Request("http://x/api/trending/all"));
  const { results } = (await res.json()) as { results: { id: number; backdropPath: string; genres: string[] }[] };
  expect(new URL(called).pathname).toBe("/3/trending/all/week");
  expect(results.map((r) => r.id)).toEqual([1, 10, 11, 12, 13]);
  expect(results[0]).toMatchObject({ mediaType: "tv", title: "Silent Night", year: "2026", backdropPath: "/b.jpg", genres: ["Crime", "Mystery"] });
});

test("popular people come from TMDB's popular list", async () => {
  let called = "";
  const res = await api(async (url) => ((called = url), Response.json({ results: [{ id: 1, name: "Zendaya", known_for_department: "Acting" }] })))(
    new Request("http://x/api/people/popular"),
  );
  expect(new URL(called).pathname).toBe("/3/person/popular");
  expect(await res.json()).toEqual({ people: [{ id: 1, name: "Zendaya", profilePath: null, department: "Acting" }] });
});

test("discover lists a genre's popular titles, and refuses a genre that isn't an id", async () => {
  let called = "";
  const a = api(async (url) => ((called = url), Response.json({ results: [{ id: 5, name: "Dark", first_air_date: "2017-12-01" }] })));
  const res = await a(new Request("http://x/api/discover/tv?genre=80"));
  expect(await res.json()).toEqual({ results: [{ id: 5, mediaType: "tv", title: "Dark", year: "2017", posterPath: null }] });
  const u = new URL(called);
  expect(u.pathname).toBe("/3/discover/tv");
  expect(u.searchParams.get("with_genres")).toBe("80");
  expect(u.searchParams.get("sort_by")).toBe("popularity.desc");
  expect((await a(new Request("http://x/api/discover/movie?genre=80,35"))).status).toBe(400);
});

test("unknown api paths are 404", async () => {
  const res = await api(async () => new Response("{}"))(new Request("http://x/api/nope"));
  expect(res.status).toBe(404);
});

test("trending maps items, defaults media type from the path, and calls the weekly endpoint", async () => {
  let called = "";
  const a = api(async (url) => {
    called = url;
    return Response.json({ results: [{ id: 9, name: "Show", first_air_date: "2024-01-01", poster_path: "/p.jpg" }] });
  });
  const res = await a(new Request("http://x/api/trending/tv"));
  expect(await res.json()).toEqual({
    results: [{ id: 9, mediaType: "tv", title: "Show", year: "2024", posterPath: "/p.jpg" }],
  });
  const u = new URL(called);
  expect(u.pathname).toBe("/3/trending/tv/week");
  expect(u.searchParams.get("language")).toBe("en-US");
});

test("trending failure is a 502 without the key, and other kinds are 404", async () => {
  const res = await api(async () => new Response("no", { status: 500 }))(new Request("http://x/api/trending/movie"));
  expect(res.status).toBe(502);
  expect(await res.text()).not.toContain("KEY");
  const bad = await api(async () => new Response("{}"))(new Request("http://x/api/trending/person"));
  expect(bad.status).toBe(404);
});

test("movie details are mapped, and TMDB 404 / failure map to 404 / 502", async () => {
  let called = "";
  const a = api(async (url) => {
    called = url;
    if (url.includes("/movie/404")) return new Response("{}", { status: 404 });
    if (url.includes("/movie/500")) return new Response("{}", { status: 500 });
    return Response.json({
      id: 603, title: "The Matrix", release_date: "1999-03-30", runtime: 136, vote_average: 8.217,
      genres: [{ id: 1, name: "Action" }, { id: 2, name: "Sci-Fi" }],
      overview: "A hacker.", backdrop_path: "/b.jpg", cast: ["ignored"],
    });
  });
  const res = await a(new Request("http://x/api/movie/603"));
  expect(await res.json()).toEqual({
    id: 603, title: "The Matrix", year: "1999", runtime: 136, rating: "8.2",
    genres: ["Action", "Sci-Fi"], overview: "A hacker.", backdropPath: "/b.jpg",
  });
  expect(new URL(called).pathname).toBe("/3/movie/603");
  expect((await a(new Request("http://x/api/movie/404"))).status).toBe(404);
  const bad = await a(new Request("http://x/api/movie/500"));
  expect(bad.status).toBe(502);
  expect(JSON.stringify(await bad.json())).not.toContain("KEY");
});

const post = (a: ReturnType<typeof api>, path: string, body: unknown, method = "POST") =>
  a(new Request(`http://x${path}`, { method, body: typeof body === "string" ? body : JSON.stringify(body) }));
const tmdbMovie = async (url: string) => {
  const id = new URL(url).pathname.split("/").pop();
  if (id === "500") return new Response("no", { status: 500 });
  return Response.json({ id: Number(id), title: `Movie ${id}`, release_date: "2001-01-01", poster_path: "/p.jpg", backdrop_path: "/b.jpg" });
};

test("progress: save, read back with the finished flag, and validate input", async () => {
  const a = api(tmdbMovie);
  expect((await post(a, "/api/progress", { mediaType: "movie", tmdbId: 7, position: 60, duration: 100 })).status).toBe(204);
  const res = await a(new Request("http://x/api/progress?mediaType=movie&id=7"));
  expect(await res.json()).toEqual({ progress: { position: 60, duration: 100, finished: false } });
  await post(a, "/api/progress", { mediaType: "movie", tmdbId: 7, position: 95, duration: 100 });
  expect(((await (await a(new Request("http://x/api/progress?mediaType=movie&id=7"))).json()) as any).progress.finished).toBe(true);
  expect(await (await a(new Request("http://x/api/progress?mediaType=movie&id=8"))).json()).toEqual({ progress: null });
  for (const bad of [
    { mediaType: "movie", tmdbId: 7, position: -1, duration: 100 },
    { mediaType: "movie", tmdbId: 7, position: 1, duration: 0 },
    { mediaType: "song", tmdbId: 7, position: 1, duration: 10 },
    { mediaType: "movie", tmdbId: "x", position: 1, duration: 10 },
    "not json",
  ]) {
    expect((await post(a, "/api/progress", bad)).status).toBe(400);
  }
});

test("progress accepts a beacon-style body with a text/plain content type", async () => {
  const a = api(tmdbMovie);
  const res = await a(
    new Request("http://x/api/progress", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ mediaType: "movie", tmdbId: 1, position: 5, duration: 50 }),
    }),
  );
  expect(res.status).toBe(204);
});

test("continue watching lists unfinished movies with TMDB details, newest first, and remove hides one", async () => {
  const a = api(tmdbMovie);
  for (const [tmdbId, position] of [[1, 10], [2, 20], [3, 99]] as const)
    await post(a, "/api/progress", { mediaType: "movie", tmdbId, position, duration: 100 });
  const body = (await (await a(new Request("http://x/api/continue"))).json()) as { results: any[] };
  expect(body.results.map((r) => r.id)).toEqual([2, 1]);
  expect(body.results[0]).toEqual({
    id: 2, mediaType: "movie", title: "Movie 2", year: "2001", posterPath: "/p.jpg", backdropPath: "/b.jpg", position: 20, duration: 100,
  });
  expect((await a(new Request("http://x/api/continue/movie/2", { method: "DELETE" }))).status).toBe(204);
  expect((await a(new Request("http://x/api/continue/movie/404", { method: "DELETE" }))).status).toBe(404);
  const after = (await (await a(new Request("http://x/api/continue"))).json()) as { results: any[] };
  expect(after.results.map((r) => r.id)).toEqual([1]);
});

test("continue watching skips an item whose TMDB lookup fails", async () => {
  const a = api(tmdbMovie);
  await post(a, "/api/progress", { mediaType: "movie", tmdbId: 500, position: 10, duration: 100 });
  await post(a, "/api/progress", { mediaType: "movie", tmdbId: 1, position: 10, duration: 100 });
  const body = (await (await a(new Request("http://x/api/continue"))).json()) as { results: any[] };
  expect(body.results.map((r) => r.id)).toEqual([1]);
});

test("a person's page: acted in and directed, most popular first, once each, without talk-show spots", async () => {
  let called = "";
  const a = api(async (url) => {
    called = url;
    return Response.json({
      id: 525,
      name: "Christopher Nolan",
      profile_path: "/n.jpg",
      known_for_department: "Directing",
      combined_credits: {
        cast: [
          { media_type: "tv", id: 9, name: "Late Show", popularity: 99, genre_ids: [10767] },
          { media_type: "movie", id: 1, title: "Inception", release_date: "2010-07-15", popularity: 50 },
        ],
        crew: [
          { media_type: "movie", id: 2, title: "Oppenheimer", release_date: "2023-07-19", popularity: 80, job: "Director" },
          { media_type: "movie", id: 2, title: "Oppenheimer", release_date: "2023-07-19", popularity: 80, job: "Screenplay" },
          { media_type: "movie", id: 1, title: "Inception", release_date: "2010-07-15", popularity: 50, job: "Director" },
          { media_type: "movie", id: 3, title: "Some Film", popularity: 70, job: "Thanks" },
        ],
      },
    });
  });
  const res = await a(new Request("http://x/api/person/525"));
  expect(await res.json()).toEqual({
    id: 525,
    name: "Christopher Nolan",
    profilePath: "/n.jpg",
    department: "Directing",
    results: [
      { id: 2, mediaType: "movie", title: "Oppenheimer", year: "2023", posterPath: null },
      { id: 1, mediaType: "movie", title: "Inception", year: "2010", posterPath: null },
    ],
  });
  const u = new URL(called);
  expect(u.pathname).toBe("/3/person/525");
  expect(u.searchParams.get("append_to_response")).toBe("combined_credits");
});

test("an unknown person is a 404", async () => {
  const res = await api(async () => new Response("", { status: 404 }))(new Request("http://x/api/person/1"));
  expect(res.status).toBe(404);
});

test("a film's cast & crew: its directors, then the cast in billing order, once each", async () => {
  let called = "";
  const a = api(async (url) => {
    called = url;
    return Response.json({
      id: 27205,
      credits: {
        crew: [
          { id: 525, name: "Christopher Nolan", job: "Director", profile_path: "/n.jpg" },
          { id: 525, name: "Christopher Nolan", job: "Writer" },
          { id: 7, name: "Someone", job: "Editor" },
        ],
        cast: [
          { id: 2, name: "Elliot Page", character: "Ariadne", order: 2 },
          { id: 1, name: "Leonardo DiCaprio", character: "Cobb", order: 0, profile_path: "/l.jpg" },
          { id: 525, name: "Christopher Nolan", character: "Cameo", order: 9 },
        ],
      },
    });
  });
  const res = await a(new Request("http://x/api/credits/movie/27205"));
  expect(await res.json()).toEqual({
    people: [
      { id: 525, name: "Christopher Nolan", profilePath: "/n.jpg", role: "Director" },
      { id: 1, name: "Leonardo DiCaprio", profilePath: "/l.jpg", role: "Cobb" },
      { id: 2, name: "Elliot Page", profilePath: null, role: "Ariadne" },
    ],
  });
  expect(new URL(called).searchParams.get("append_to_response")).toBe("credits");
});

test("a series' cast & crew: its creators, then the cast across all seasons", async () => {
  const a = api(async () =>
    Response.json({
      id: 1,
      created_by: [{ id: 9, name: "Dan Erickson" }],
      aggregate_credits: { cast: [{ id: 3, name: "Adam Scott", order: 0, roles: [{ character: "Mark S." }] }] },
    }),
  );
  const res = await a(new Request("http://x/api/credits/tv/1"));
  expect((await res.json()).people).toEqual([
    { id: 9, name: "Dan Erickson", profilePath: null, role: "Creator" },
    { id: 3, name: "Adam Scott", profilePath: null, role: "Mark S." },
  ]);
});
