/** A movie, or one episode of a series, by TMDB id: what gets played and what progress is saved against. */
export type Target = { mediaType: "movie"; id: string | number } | { mediaType: "tv"; id: string | number; season: number; episode: number };

/** An embedded player's id. The list itself is the UI's (ui/player/adapters.ts): it can include local players. */
export type PlayerId = string;
