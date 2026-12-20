// The only code that talks to TMDB (and so the only code that sees the API key). Raw TMDB shapes stay in this folder.
import type { TmdbEpisode, TmdbItem, TmdbMovie, TmdbPerson, TmdbTv } from "./types";

const BASE = "https://api.themoviedb.org/3";

/** `fetch` is injectable for tests. Every method throws an HTTP status (404 or 502), never a message that could carry the key. */
export function createTmdb(apiKey: string, fetch: typeof globalThis.fetch = globalThis.fetch) {
  async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${BASE}${path}`);
    url.search = new URLSearchParams({ api_key: apiKey, language: "en-US", ...params }).toString();
    let res: Response;
    try {
      res = await fetch(url.toString());
    } catch {
      throw 502;
    }
    if (res.status === 404) throw 404;
    if (!res.ok) throw 502;
    try {
      return (await res.json()) as T;
    } catch {
      throw 502;
    }
  }

  return {
    list: async (path: string, params?: Record<string, string>) => (await get<{ results?: TmdbItem[] }>(path, params)).results ?? [],
    movie: (id: string | number, params?: Record<string, string>) => get<TmdbMovie>(`/movie/${id}`, params),
    tv: (id: string | number, params?: Record<string, string>) => get<TmdbTv>(`/tv/${id}`, params),
    collection: async (id: number) => (await get<{ parts?: TmdbItem[] }>(`/collection/${id}`)).parts ?? [],
    /** What a person worked on, as crew, in films or shows. */
    crewCredits: async (personId: number, type: "movie" | "tv") => (await get<{ crew?: TmdbItem[] }>(`/person/${personId}/${type}_credits`)).crew ?? [],
    /** A person, with everything they acted in (cast) and worked on (crew), films and shows together. */
    person: (id: string | number) =>
      get<TmdbPerson & { combined_credits?: { cast?: TmdbItem[]; crew?: TmdbItem[] } }>(`/person/${id}`, { append_to_response: "combined_credits" }),
    season: async (id: number, season: number) => (await get<{ episodes?: TmdbEpisode[] }>(`/tv/${id}/season/${season}`)).episodes ?? [],
  };
}

export type Tmdb = ReturnType<typeof createTmdb>;
