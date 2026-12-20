import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { fetchPerson, profileUrl } from "../lib/api";
import { Card } from "../components/Card";
import { ROLE } from "../components/PersonChip";
import { PageMessage } from "../components/Status";
import search from "./Search.module.css";
import styles from "./Person.module.css";

/** An actor's or director's page, opened from Explore: who they are, then everything they acted in or made, most popular first. */
export function Person() {
  const { id = "" } = useParams();
  const { data: p, isError, error } = useQuery({ queryKey: ["person", id], queryFn: () => fetchPerson(id) });
  if (isError) return <PageMessage>{error.message}.</PageMessage>;
  if (!p) return <PageMessage>Loading…</PageMessage>;
  return (
    <div className={search.page}>
      <header className={styles.head}>
        {p.profilePath && <img className={styles.photo} src={profileUrl(p.profilePath)} alt="" />}
        <div>
          {p.department && <span className={styles.role}>{ROLE[p.department] ?? p.department}</span>}
          <h1 className={styles.name}>{p.name}</h1>
          <p className={styles.count}>
            {p.results.length} film{p.results.length === 1 ? "" : "s"} and series
          </p>
        </div>
      </header>
      {p.results.length ? (
        <ul data-cards className={search.grid}>
          {p.results.map((r) => (
            <li key={`${r.mediaType}-${r.id}`}>
              <Card r={r} badge />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.count}>Nothing to show yet.</p>
      )}
    </div>
  );
}
