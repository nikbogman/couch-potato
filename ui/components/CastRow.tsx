import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchCredits, profileUrl, type CreditPerson } from "../lib/api";
import { useBase } from "../remote/RemoteContext";
import { ScrollRow } from "./ScrollRow";
import row from "./Row.module.css";
import styles from "./CastRow.module.css";

/**
 * Cast & crew under a title page's hero, apart from the suggestions: the director (a series' creators) first, then the cast
 * in billing order. Each opens that person's films and series. Hidden while loading and on error, like the suggestion rows.
 */
export function CastRow({ kind, id }: { kind: "movie" | "tv"; id: string | number }) {
  const { data } = useQuery({ queryKey: ["credits", kind, String(id)], queryFn: () => fetchCredits(kind, id), staleTime: 30 * 60_000 });
  if (!data?.length) return null;
  return (
    <section aria-label="Cast and crew" className={styles.section}>
      <h2 className={row.heading}>Cast &amp; crew</h2>
      <ScrollRow>
        {data.map((p) => (
          <li key={p.id} className={styles.item}>
            <CastCard p={p} />
          </li>
        ))}
      </ScrollRow>
    </section>
  );
}

function CastCard({ p }: { p: CreditPerson }) {
  const base = useBase();
  const initials = p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  const crew = p.role === "Director" || p.role === "Creator";
  return (
    <Link to={`${base}/person/${p.id}`} className={styles.card}>
      <span className={styles.photo} aria-hidden="true">
        {p.profilePath ? <img src={profileUrl(p.profilePath)} alt="" loading="lazy" /> : initials}
      </span>
      <strong className={styles.name}>{p.name}</strong>
      {p.role && <span className={crew ? styles.crew : styles.role}>{p.role}</span>}
    </Link>
  );
}
