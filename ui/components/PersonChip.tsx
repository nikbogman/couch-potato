import { Link } from "react-router";
import { profileUrl, type Person } from "../lib/api";
import { useBase } from "../remote/RemoteContext";
import styles from "./PersonChip.module.css";

/** What they're known for, as a word on the chip. */
export const ROLE: Record<string, string> = { Acting: "Actor", Directing: "Director", Writing: "Writer", Production: "Producer", Creator: "Creator" };

/** A person found by search: round photo (or their initials), name and role. Opens their films and series. */
export function PersonChip({ p }: { p: Person }) {
  const base = useBase();
  const initials = p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  return (
    <Link to={`${base}/person/${p.id}`} className={styles.chip}>
      <span className={styles.photo} aria-hidden="true">
        {p.profilePath ? <img src={profileUrl(p.profilePath)} alt="" loading="lazy" /> : initials}
      </span>
      <span className={styles.text}>
        <strong>{p.name}</strong>
        {p.department && <span>{ROLE[p.department] ?? p.department}</span>}
      </span>
    </Link>
  );
}
