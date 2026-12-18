// TMDB response shapes, only the fields the app reads.

export type TmdbItem = {
  media_type?: string;
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  popularity?: number;
  /** In a person's credits: what they did on it ("Director", "Creator"). */
  job?: string;
};

export type Genre = { id: number; name: string };
type Appended = { recommendations?: { results?: TmdbItem[] } };

export type TmdbMovie = {
  id: number;
  title?: string;
  release_date?: string;
  runtime?: number | null;
  vote_average?: number;
  genres?: Genre[];
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  belongs_to_collection?: { id: number; name?: string } | null;
  credits?: { crew?: { id: number; name?: string; job?: string }[] };
} & Appended;

export type TmdbTv = {
  id: number;
  name?: string;
  first_air_date?: string;
  last_air_date?: string;
  status?: string;
  vote_average?: number;
  networks?: { name: string }[];
  genres?: Genre[];
  created_by?: { id: number; name?: string }[];
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  seasons?: { season_number: number; name?: string; episode_count?: number }[];
} & Appended;

export type TmdbEpisode = {
  episode_number: number;
  name?: string;
  runtime?: number | null;
  overview?: string;
  still_path?: string | null;
  air_date?: string | null;
};
