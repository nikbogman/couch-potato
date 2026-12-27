type ProgressKey = { mediaType: "movie" | "tv"; tmdbId: number; season?: number | null; episode?: number | null };
export type Progress = Required<ProgressKey> & { position: number; duration: number; updatedAt: number; finished: boolean };

/** The slice of Cloudflare D1 the store uses (D1Database satisfies it), so tests can run it on bun:sqlite. */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
      run(): Promise<{ meta: { changes: number } }>;
    };
  };
}

/** An item counts as watched at this fraction. */
const FINISHED_AT = 0.9;
export const isFinished = (position: number, duration: number) => position >= duration * FINISHED_AT;
/** The furthest position that doesn't count as watched yet. */
export const justUnderFinished = (duration: number) => duration * FINISHED_AT * (1 - 1e-9);
export const CONTINUE_LIMIT = 20;
/** Candidates handed to the caller, who drops finished series and then applies CONTINUE_LIMIT. */
// ponytail: a pile of completed series could crowd real ones out of the first 40; page it if that ever happens.
const CANDIDATE_LIMIT = CONTINUE_LIMIT * 2;

type Row = {
  media_type: "movie" | "tv";
  tmdb_id: number;
  season: number | null;
  episode: number | null;
  position: number;
  duration: number;
  updated_at: number;
};

const toProgress = (r: Row): Progress => ({
  mediaType: r.media_type,
  tmdbId: r.tmdb_id,
  season: r.season,
  episode: r.episode,
  position: r.position,
  duration: r.duration,
  updatedAt: r.updated_at,
  finished: isFinished(r.position, r.duration),
});

/** `userId`'s watch progress on D1, one row per movie or episode (schema: migrations/). `now` is injectable for tests. */
export function createProgressStore(db: D1Like, userId: number, now: () => number = Date.now) {
  // ?1 user, ?2 media type, ?3 tmdb id, ?4 season, ?5 episode; null season/episode compare as -1 to match the unique index.
  const where = "user_id = ?1 and media_type = ?2 and tmdb_id = ?3 and ifnull(season, -1) = ifnull(?4, -1) and ifnull(episode, -1) = ifnull(?5, -1)";
  const key = (k: ProgressKey) => [userId, k.mediaType, k.tmdbId, k.season ?? null, k.episode ?? null];

  return {
    /** Insert or update. Watching again un-hides the item. Callers validate: duration > 0, position >= 0. */
    async save(k: ProgressKey & { position: number; duration: number }) {
      await db
        .prepare(`insert into progress (user_id, media_type, tmdb_id, season, episode, position, duration, updated_at)
          values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
          on conflict (user_id, media_type, tmdb_id, ifnull(season, -1), ifnull(episode, -1))
          do update set position = ?6, duration = ?7, updated_at = ?8, hidden = 0`)
        .bind(...key(k), Math.min(k.position, k.duration), k.duration, now())
        .run();
    },
    async get(k: ProgressKey): Promise<Progress | null> {
      const r = await db.prepare(`select * from progress where ${where}`).bind(...key(k)).first<Row>();
      return r && toProgress(r);
    },
    /**
     * Newest first: unfinished movies and each series' latest episode (finished or not: the caller works out what comes next).
     * A series is hidden when its latest row is; hide() flags every row and a new save clears only its own.
     * Not capped to 20 yet, see CANDIDATE_LIMIT.
     */
    async continueWatching(): Promise<Progress[]> {
      const { results } = await db
        .prepare(`select * from progress p
          where user_id = ?1 and hidden = 0 and (
            (media_type = 'movie' and position < duration * ${FINISHED_AT})
            or (media_type = 'tv' and rowid = (select rowid from progress q where q.user_id = ?1 and q.media_type = 'tv' and q.tmdb_id = p.tmdb_id
              order by updated_at desc, rowid desc limit 1)))
          order by updated_at desc, rowid desc limit ${CANDIDATE_LIMIT}`)
        .bind(userId)
        .all<Row>();
      return results.map(toProgress);
    },
    /** The most recently watched episode of a series. */
    async latest(tmdbId: number): Promise<Progress | null> {
      const r = await db
        .prepare(`select * from progress where user_id = ?1 and media_type = 'tv' and tmdb_id = ?2 order by updated_at desc, rowid desc limit 1`)
        .bind(userId, tmdbId)
        .first<Row>();
      return r && toProgress(r);
    },
    async seasonProgress(tmdbId: number, season: number): Promise<Progress[]> {
      const { results } = await db
        .prepare(`select * from progress where user_id = ?1 and media_type = 'tv' and tmdb_id = ?2 and season = ?3 order by episode`)
        .bind(userId, tmdbId, season)
        .all<Row>();
      return results.map(toProgress);
    },
    /** Every finished episode of a series. */
    async finishedEpisodes(tmdbId: number): Promise<{ season: number; episode: number }[]> {
      const { results } = await db
        .prepare(`select season, episode from progress where user_id = ?1 and media_type = 'tv' and tmdb_id = ?2 and position >= duration * ${FINISHED_AT}`)
        .bind(userId, tmdbId)
        .all<{ season: number; episode: number }>();
      return results;
    },
    /**
     * Mark episodes watched without playing them: a finished row (an existing one keeps its duration). Each gets a later
     * timestamp than the one before, so the last in the list counts as the latest and Play moves on from it.
     */
    async markWatched(tmdbId: number, episodes: { season: number; episode: number }[]) {
      const t = now();
      for (const [i, e] of episodes.entries()) {
        await db
          .prepare(`insert into progress (user_id, media_type, tmdb_id, season, episode, position, duration, updated_at)
            values (?1, 'tv', ?2, ?3, ?4, 1, 1, ?5)
            on conflict (user_id, media_type, tmdb_id, ifnull(season, -1), ifnull(episode, -1))
            do update set position = duration, updated_at = ?5, hidden = 0`)
          .bind(userId, tmdbId, e.season, e.episode, t + i)
          .run();
      }
    },
    /** Forget an episode's progress, or a whole season's when `episode` is null. */
    async unwatch(tmdbId: number, season: number, episode: number | null) {
      await db
        .prepare(`delete from progress where user_id = ?1 and media_type = 'tv' and tmdb_id = ?2 and season = ?3 and (?4 is null or episode = ?4)`)
        .bind(userId, tmdbId, season, episode)
        .run();
    },
    /** Every title in this viewer's progress or collection, once, at its strongest and latest. Reads the collection table too. */
    async seeds(): Promise<Seed[]> {
      const { results } = await db
        .prepare(`select media_type as mediaType, tmdb_id as tmdbId, max(at) as at, max(weight) as weight from (
            select media_type, tmdb_id, max(updated_at) as at, 1.0 + min(count(*), 10) / 10.0 as weight
              from progress where user_id = ?1 group by media_type, tmdb_id
            union all
            select media_type, tmdb_id, coalesce(watched_at, added_at), case when favourite then 3 when status = 'watched' then 2 else 1 end
              from collection where user_id = ?1)
          group by media_type, tmdb_id`)
        .bind(userId)
        .all<Seed>();
      return results;
    },
    /** Hide from Continue watching, keeping the progress. A series is hidden as a whole. False if there is nothing to hide. */
    async hide(k: ProgressKey): Promise<boolean> {
      const r =
        k.mediaType === "tv"
          ? await db.prepare(`update progress set hidden = 1 where user_id = ?1 and media_type = 'tv' and tmdb_id = ?2`).bind(userId, k.tmdbId).run()
          : await db.prepare(`update progress set hidden = 1 where ${where}`).bind(...key(k)).run();
      return r.meta.changes > 0;
    },
  };
}

export type ProgressStore = ReturnType<typeof createProgressStore>;

/** A title this viewer watched or kept, for recommendations. `weight`: 3 favourite, 2 watched, 1 to watch; progress 1.1-2 by episodes played. */
export type Seed = { mediaType: "movie" | "tv"; tmdbId: number; at: number; weight: number };
