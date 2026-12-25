// The phone's Explore (designs: App · intended, Phone · Explore / search focused / results).
// Three states: browsing (hero, genres, trending films), searching with an empty field (recent, popular people, ideas), results.
// The URL holds the query (q), the Films/Series/People chip (type) and an open genre (genre); the TV keeps its own Explore (Search.tsx).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import {
  backdropUrl,
  fetchGenre,
  fetchHero,
  fetchPopularPeople,
  fetchTrending,
  posterUrl,
  profileUrl,
  search,
  type Person,
  type SearchResult,
} from "../lib/api";
import { useChangeEntry, useMarks, type List } from "../lib/collection";
import { useRecent, type Recent } from "../lib/recent";
import { ListIcon, listColor } from "../components/ListBadge";
import { ROLE } from "../components/PersonChip";
import { LoadError, Status } from "../components/Status";
import { TrendingRow } from "../components/TrendingRow";
import { useBase } from "../remote/RemoteContext";
import styles from "./PhoneExplore.module.css";

const DEBOUNCE_MS = 300;

type Kind = "movie" | "tv" | "person";
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "movie", label: "Films" },
  { kind: "tv", label: "Series" },
  { kind: "person", label: "People" },
];
const isKind = (v: string | null): v is Kind => v === "movie" || v === "tv" || v === "person";

/** Browse by genre: TMDB's ids differ between films and series for some (Sci-fi). The dot is a colour to tell them apart. */
export const GENRES = [
  { key: "crime", name: "Crime", movie: 80, tv: 80, dot: "var(--list-to_watch)" },
  { key: "comedy", name: "Comedy", movie: 35, tv: 35, dot: "var(--list-watched)" },
  { key: "scifi", name: "Sci-fi", movie: 878, tv: 10765, dot: "#7cb4f2" },
  { key: "documentary", name: "Documentary", movie: 99, tv: 99, dot: "var(--list-favourites)" },
] as const;

const TRY = [
  { label: "a title: Dune", q: "Dune" },
  { label: "an actor: Zendaya", q: "Zendaya" },
  { label: "a director: Villeneuve", q: "Villeneuve" },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

/** "2023", "2016 · Series": films go by year alone, as everywhere else. */
const titleMeta = (r: SearchResult) => [r.year, r.mediaType === "tv" ? "Series" : null].filter(Boolean).join(" · ");

/** Alternates films and series, so a mixed list doesn't open with ten films. */
const interleave = <T,>(a: T[], b: T[]) => a.flatMap((x, i) => (b[i] ? [x, b[i]!] : [x])).concat(b.slice(a.length));

export function PhoneExplore() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const type = isKind(params.get("type")) ? (params.get("type") as Kind) : null;
  const genre = GENRES.find((g) => g.key === params.get("genre")) ?? null;
  const [text, setText] = useState(q);
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const update = (next: { q?: string | null; type?: Kind | null; genre?: string | null }, replace = true) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace });
  };

  // Back/forward changes the URL; pull the input along (a no-op while typing, since q lags text).
  useEffect(() => setText((t) => (t.trim() === q ? t : q)), [q]);

  // Typing updates the URL after a short pause.
  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === q) return;
    const id = setTimeout(() => update({ q: trimmed, genre: null }), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text, q]); // update() reads this render's params

  const back = () => {
    setText("");
    setSearching(false);
    input.current?.blur();
    setParams({}, { replace: true });
  };

  const typing = !q && !genre && (searching || text.trim() !== "");
  const inSearch = typing || !!q || !!genre;

  return (
    <div className={styles.page}>
      {!inSearch && <h1 className={styles.h1}>Explore</h1>}
      <form
        role="search"
        className={`${styles.field} ${inSearch ? styles.active : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: text.trim(), genre: null });
          input.current?.blur();
        }}
      >
        {inSearch ? (
          <button type="button" className={styles.back} aria-label="Back to Explore" onClick={back}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
          </button>
        ) : (
          <svg className={styles.glass} aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
        )}
        <input
          ref={input}
          name="q"
          type="search"
          enterKeyHint="search"
          placeholder={genre ? `Search, or browse ${genre.name.toLowerCase()}` : "Films, series, actors, directors"}
          aria-label="Search films, series, actors and directors"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onFocus={() => setSearching(true)}
          onChange={(e) => setText(e.target.value)}
          className={styles.input}
        />
        {text && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onClick={() => {
              setText("");
              update({ q: null });
              input.current?.focus();
            }}
          >
            <XIcon />
          </button>
        )}
      </form>

      {q ? (
        <Results q={q} type={type} setType={(t) => update({ type: t })} />
      ) : genre ? (
        <GenreView genre={genre} type={type === "person" ? null : type} setType={(t) => update({ type: t })} />
      ) : typing ? (
        <Typing
          onTry={(t) => {
            setText(t);
            update({ q: t });
          }}
        />
      ) : (
        <Browse type={type} setType={(t) => update({ type: t })} openGenre={(key) => update({ genre: key, type: null }, false)} />
      )}
    </div>
  );
}

function XIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** Films · Series · People. One or none: pressing the chosen one again shows everything. With counts on results. */
function Chips({ value, onChange, counts, kinds = KINDS }: { value: Kind | null; onChange: (k: Kind | null) => void; counts?: Record<Kind, number>; kinds?: typeof KINDS }) {
  return (
    <div role="group" aria-label="Show only" className={styles.chips}>
      {kinds.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={value === kind}
          aria-label={counts ? `${label}, ${counts[kind]} result${counts[kind] === 1 ? "" : "s"}` : undefined}
          className={`${styles.chip} ${counts ? styles.counted : ""}`}
          onClick={() => onChange(value === kind ? null : kind)}
        >
          {label}
          {counts && (
            <span aria-hidden="true" className={styles.count}>
              {counts[kind]}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function Section({ title, label, action, children }: { title: string; label?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={styles.section}>
      <div className={styles.head}>
        <h2 className={label ? styles.label : styles.h2}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// ---- Browsing ----

function Browse({ type, setType, openGenre }: { type: Kind | null; setType: (k: Kind | null) => void; openGenre: (key: string) => void }) {
  return (
    <>
      <Chips value={type} onChange={setType} />
      {type === "person" ? (
        <PopularPeopleList />
      ) : type ? (
        <TrendingList kind={type} />
      ) : (
        <>
          <Hero />
          <Section title="Browse by genre">
            <div className={styles.genres}>
              {GENRES.map((g) => (
                <button key={g.key} type="button" className={styles.genre} onClick={() => openGenre(g.key)}>
                  {g.name}
                  <span className={styles.dot} style={{ background: g.dot }} aria-hidden="true" />
                </button>
              ))}
            </div>
          </Section>
          <div className={styles.bleed}>
            <TrendingRow title="Trending films" kind="movie" />
          </div>
        </>
      )}
    </>
  );
}

function Hero() {
  const base = useBase();
  const { data, isError, refetch } = useQuery({ queryKey: ["trending", "hero"], queryFn: fetchHero });
  const [at, setAt] = useState(0);
  if (isError) return <LoadError what="trending" retry={() => refetch()} />;
  if (!data) return <div className={`${styles.slide} ${styles.placeholder}`} aria-hidden="true" />;
  if (data.length === 0) return null;
  return (
    <Section title="Trending this week">
      <ul
        className={styles.slides}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {data.map((r) => (
          <li key={`${r.mediaType}-${r.id}`}>
            <Link to={`${base}/${r.mediaType}/${r.id}`} className={styles.slide}>
              <img src={backdropUrl(r.backdropPath, "w780")} alt="" loading="lazy" />
              <span className={styles.slideText}>
                <span className={styles.eyebrow}>{r.mediaType === "tv" ? "Series" : "Film"}</span>
                <strong>{r.title}</strong>
                <span>{[r.year, r.genres.join(", ")].filter(Boolean).join(" · ")}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {data.length > 1 && (
        <div className={styles.dots} aria-hidden="true">
          {data.map((r, i) => (
            <span key={`${r.mediaType}-${r.id}`} data-on={i === at || undefined} />
          ))}
        </div>
      )}
    </Section>
  );
}

function TrendingList({ kind }: { kind: "movie" | "tv" }) {
  const { data, isError, refetch } = useQuery({ queryKey: ["trending", kind], queryFn: () => fetchTrending(kind) });
  return (
    <Section title={kind === "movie" ? "Trending films" : "Trending series"}>
      {isError ? <LoadError what="trending" retry={() => refetch()} /> : !data ? <Status>Loading…</Status> : <TitleRows results={data} />}
    </Section>
  );
}

function usePopularPeople() {
  return useQuery({ queryKey: ["people", "popular"], queryFn: fetchPopularPeople, staleTime: 60 * 60_000 });
}

function PopularPeopleList() {
  const { data, isError, refetch } = usePopularPeople();
  return (
    <Section title="Popular people">
      {isError ? <LoadError what="people" retry={() => refetch()} /> : !data ? <Status>Loading…</Status> : <PersonRows people={data} />}
    </Section>
  );
}

function GenreView({ genre, type, setType }: { genre: (typeof GENRES)[number]; type: "movie" | "tv" | null; setType: (k: Kind | null) => void }) {
  const films = useQuery({ queryKey: ["genre", "movie", genre.movie], queryFn: () => fetchGenre("movie", genre.movie), enabled: type !== "tv" });
  const series = useQuery({ queryKey: ["genre", "tv", genre.tv], queryFn: () => fetchGenre("tv", genre.tv), enabled: type !== "movie" });
  const parts = type === "movie" ? [films] : type === "tv" ? [series] : [films, series];
  const failed = parts.find((p) => p.isError);
  const ready = parts.every((p) => p.data);
  const results = type === "movie" ? films.data : type === "tv" ? series.data : ready ? interleave(films.data!, series.data!) : undefined;
  return (
    <>
      <h1 className={styles.h1}>{genre.name}</h1>
      <Chips value={type} onChange={setType} kinds={KINDS.slice(0, 2)} />
      {failed ? (
        <LoadError what={genre.name.toLowerCase()} retry={() => failed.refetch()} />
      ) : !results ? (
        <Status>Loading…</Status>
      ) : (
        <Section title={type === "movie" ? "Popular films" : type === "tv" ? "Popular series" : "Popular films and series"} label>
          <TitleRows results={results} />
        </Section>
      )}
    </>
  );
}

// ---- Search focused, nothing typed ----

function Typing({ onTry }: { onTry: (q: string) => void }) {
  const base = useBase();
  const recent = useRecent();
  const people = usePopularPeople();
  return (
    <>
      {recent.list.length > 0 && (
        <Section
          title="Recent"
          action={
            <button type="button" className={styles.action} onClick={recent.clear}>
              Clear
            </button>
          }
        >
          <ul className={styles.recent}>
            {recent.list.map((r) => (
              <li key={`${r.kind}-${r.id}`}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="12" cy="12" r="8" />
                  <path d="M12 8v4l3 2" />
                </svg>
                <Link to={`${base}/${r.kind}/${r.id}`} onClick={() => recent.add(r)}>
                  {r.name}
                </Link>
                <button type="button" className={styles.remove} aria-label={`Remove ${r.name}`} onClick={() => recent.remove(r)}>
                  <XIcon />
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {people.data && people.data.length > 0 && (
        <Section title="Popular people">
          <ul className={styles.avatars}>
            {people.data.map((p) => (
              <li key={p.id}>
                <Link to={`${base}/person/${p.id}`} className={styles.avatar} onClick={() => recent.add({ kind: "person", id: p.id, name: p.name })}>
                  <Photo p={p} size={72} />
                  <span>{p.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Try searching">
        <div className={styles.ideas}>
          {TRY.map((t) => (
            <button key={t.q} type="button" className={styles.idea} onClick={() => onTry(t.q)}>
              {t.label}
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

// ---- Results ----

function Results({ q, type, setType }: { q: string; type: Kind | null; setType: (k: Kind | null) => void }) {
  const { data, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ["search", q],
    queryFn: () => search(q),
    placeholderData: keepPreviousData,
  });
  if (isError) return <LoadError what="results" retry={() => refetch()} />;
  if (!data) return <Status>Searching…</Status>;

  const films = data.results.filter((r) => r.mediaType === "movie");
  const series = data.results.filter((r) => r.mediaType === "tv");
  const counts = { movie: films.length, tv: series.length, person: data.people.length };
  const top = !type && data.top === "person" ? data.people[0] : undefined;
  const titles = type === "movie" ? films : type === "tv" ? series : type === "person" ? [] : data.results;
  const people = type === "person" || !type ? data.people.filter((p) => p !== top) : [];
  const empty = titles.length === 0 && people.length === 0 && !top;

  return (
    <div className={styles.results} aria-busy={isFetching && isPlaceholderData}>
      <Chips value={type} onChange={setType} counts={counts} />
      {empty && <Status>{type ? `No ${KINDS.find((k) => k.kind === type)!.label.toLowerCase()} for \u201c${q}\u201d.` : `No results for \u201c${q}\u201d.`}</Status>}
      {top && (
        <Section title="Top result" label>
          <TopPerson p={top} />
        </Section>
      )}
      {titles.length > 0 && (
        <Section title={type === "movie" ? "Films" : type === "tv" ? "Series" : "Films and series"} label>
          <TitleRows results={titles} />
        </Section>
      )}
      {people.length > 0 && (
        <Section title="People" label>
          <PersonRows people={people} />
        </Section>
      )}
    </div>
  );
}

function Photo({ p, size }: { p: Person; size: number }) {
  return (
    <span className={styles.photo} style={{ "--size": `${size}px` } as CSSProperties} aria-hidden="true">
      {p.profilePath ? <img src={profileUrl(p.profilePath)} alt="" loading="lazy" /> : initials(p.name)}
    </span>
  );
}

const role = (p: Person) => (p.department ? (ROLE[p.department] ?? p.department) : null);

function TopPerson({ p }: { p: Person }) {
  const base = useBase();
  const { add } = useRecent();
  return (
    <Link to={`${base}/person/${p.id}`} className={styles.top} onClick={() => add({ kind: "person", id: p.id, name: p.name })}>
      <Photo p={p} size={64} />
      <span className={styles.rowText}>
        <strong>{p.name}</strong>
        {role(p) && <span className={styles.role}>{role(p)}</span>}
        {p.knownFor && <span>{p.knownFor.join(", ")}</span>}
      </span>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 5l7 7-7 7" />
      </svg>
    </Link>
  );
}

function PersonRows({ people }: { people: Person[] }) {
  const base = useBase();
  const { add } = useRecent();
  return (
    <ul className={styles.rows}>
      {people.map((p) => (
        <li key={p.id} className={styles.row}>
          <Link to={`${base}/person/${p.id}`} className={styles.rowLink} onClick={() => add({ kind: "person", id: p.id, name: p.name })}>
            <Photo p={p} size={56} />
            <span className={styles.rowText}>
              <strong>{p.name}</strong>
              <span>{[role(p), p.knownFor?.[0]].filter(Boolean).join(" · ")}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TitleRows({ results }: { results: SearchResult[] }) {
  const marks = useMarks().data;
  const { add } = useRecent();
  return (
    <ul className={styles.rows}>
      {results.map((r) => (
        <TitleRow key={`${r.mediaType}-${r.id}`} r={r} mark={marks?.[`${r.mediaType}-${r.id}`]} onOpen={() => add({ kind: r.mediaType, id: r.id, name: r.title })} />
      ))}
    </ul>
  );
}

/** Poster, title and year, and on the right the list it's in: a filled check (Watched) or heart (Favourite), or the To watch bookmark to tap. */
function TitleRow({ r, mark, onOpen }: { r: SearchResult; mark: List | undefined; onOpen: () => void }) {
  const base = useBase();
  return (
    <li className={styles.row}>
      <Link to={`${base}/${r.mediaType}/${r.id}`} className={styles.rowLink} onClick={onOpen}>
        <span className={styles.poster} data-list={mark} style={mark ? ({ "--mark": listColor(mark) } as CSSProperties) : undefined}>
          {r.posterPath && <img src={posterUrl(r.posterPath)} alt="" loading="lazy" />}
        </span>
        <span className={styles.rowText}>
          <strong>{r.title}</strong>
          {titleMeta(r) && <span>{titleMeta(r)}</span>}
        </span>
      </Link>
      {mark === "watched" || mark === "favourites" ? (
        <span role="img" aria-label={mark === "watched" ? "In Watched" : "In Favourites"} className={styles.mark}>
          <ListIcon list={mark} size={26} />
        </span>
      ) : (
        <ToWatch r={r} on={mark === "to_watch"} />
      )}
    </li>
  );
}

function ToWatch({ r, on }: { r: SearchResult; on: boolean }) {
  const change = useChangeEntry(r.mediaType, r.id);
  return (
    <button
      type="button"
      className={styles.mark}
      aria-pressed={on}
      aria-label={on ? `Remove ${r.title} from To watch` : `Add ${r.title} to To watch`}
      disabled={change.isPending}
      onClick={() => change.mutate({ status: on ? null : "to_watch" })}
    >
      <ListIcon list="to_watch" size={26} filled={on} />
    </button>
  );
}
