import { useQuery } from "@tanstack/react-query";
import { fetchForYou, fetchRelated, type SearchResult } from "../lib/api";
import { Card } from "./Card";
import { ScrollRow } from "./ScrollRow";
import styles from "./Row.module.css";

// Hidden while loading and on error, like Continue watching: these rows are extras, not something to apologise for.
// Suggestions change slowly, and Home's row costs several TMDB calls: keep them for half an hour.
const STALE = 30 * 60_000;

function PosterRow({ title, results, badge = false }: { title: string; results: SearchResult[]; badge?: boolean }) {
  return (
    <section aria-label={title}>
      <h2 className={styles.heading}>{title}</h2>
      <ScrollRow>
        {results.map((r) => (
          <li key={`${r.mediaType}-${r.id}`} className={styles.item}>
            <Card r={r} badge={badge} />
          </li>
        ))}
      </ScrollRow>
    </section>
  );
}

/** Under a title page: the rest of its franchise, more from its director or creator, more of its genres, then suggestions. */
export function RelatedRows({ kind, id }: { kind: "movie" | "tv"; id: string | number }) {
  const { data } = useQuery({ queryKey: ["related", kind, String(id)], queryFn: () => fetchRelated(kind, id), staleTime: STALE });
  if (!data?.length) return null;
  return (
    <div className={styles.stack}>
      {data.map((r) => (
        <PosterRow key={r.kind} title={r.title} results={r.results} />
      ))}
    </div>
  );
}

/** Home: ranked by what you watched and kept. Movies and series mixed, so cards say which. */
export function ForYouRow() {
  const { data } = useQuery({ queryKey: ["for-you"], queryFn: fetchForYou, staleTime: STALE });
  return data?.length ? <PosterRow title="Recommended for you" results={data} badge /> : null;
}
