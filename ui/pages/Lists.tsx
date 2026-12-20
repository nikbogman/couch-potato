import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router";
import { posterUrl } from "../lib/api";
import { addedAgo } from "../lib/added";
import { LIST_LABELS, useList, useMarks, type Kind, type List, type ListItem } from "../lib/collection";
import { Card } from "../components/Card";
import { ListIcon, listColor } from "../components/ListBadge";
import { ScrollRow } from "../components/ScrollRow";
import { LoadError, Status } from "../components/Status";
import { useBase, useRemote } from "../remote/RemoteContext";
import row from "../components/Row.module.css";
import styles from "./Lists.module.css";

const LISTS: List[] = ["to_watch", "watched", "favourites"];
/** What the counter squares say under their number (designs: Lists · 4). */
const COUNTED: Record<List, string> = { to_watch: "to go", watched: "seen", favourites: "loved" };
/** Films or Series narrows the page, counters included; neither chosen shows everything. */
const KINDS: { kind: Exclude<Kind, "all">; label: string; none: string }[] = [
  { kind: "movie", label: "Films", none: "films" },
  { kind: "tv", label: "Series", none: "series" },
];
const watchedOn = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

/** A list's first page as a row of poster cards (Home's To watch row), headed by the list's name. Empty says so. */
export function ListRow({ list, hideEmpty = false }: { list: List; hideEmpty?: boolean }) {
  const base = useBase();
  const { data, isError, refetch } = useList(list);
  const page = data?.pages[0];
  if (hideEmpty && (!page || !page.total)) return null;
  const title = LIST_LABELS[list];
  return (
    <section aria-label={title}>
      <h2 className={row.heading}>{title}</h2>
      {isError ? (
        <div className={row.status}>
          <LoadError what={title} retry={() => refetch()} />
        </div>
      ) : !page ? (
        <div className={row.status}>
          <Status>Loading…</Status>
        </div>
      ) : !page.items.length ? (
        <div className={row.status}>
          <Status>
            Nothing here yet. <Link to={`${base}/search`}>Find something in Explore</Link>
          </Status>
        </div>
      ) : (
        <ScrollRow>
          {page.items.map((r) => (
            <li key={`${r.mediaType}-${r.id}`} className={row.item}>
              <Card r={r} />
            </li>
          ))}
        </ScrollRow>
      )}
    </section>
  );
}

/** One counter square: the list's icon and its size. The selected one fills with the list's colour. */
function Counter({ list, kind, selected, onSelect, big, pill }: { list: List; kind: Kind; selected: boolean; onSelect: () => void; big: boolean; pill?: boolean }) {
  const total = useList(list, { kind }).data?.pages[0]?.matching;
  const icon = <ListIcon list={list} size={big ? 36 : 22} color={selected ? "var(--ink)" : listColor(list)} mark={selected ? listColor(list) : undefined} />;
  const number = total ?? "–";
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-label={`${LIST_LABELS[list]}${total === undefined ? "" : `, ${total}`}`}
      className={`${styles.counter} ${pill ? styles.pill : ""}`}
      style={{ "--c": listColor(list) } as CSSProperties}
      onClick={onSelect}
    >
      {pill ? (
        // The icon and number slide and shrink from where the square has them to where the pill does; only the label swaps
        // (the square's under the number fades out, the pill's beside it fades in). The row is the pill's layout, measured
        // by an invisible number so the label lands right after it.
        <>
          <span className={styles.mIcon}>{icon}</span>
          <span className={`${styles.number} ${styles.mNumber}`}>{number}</span>
          <span className={`${styles.what} ${styles.mWhat}`} aria-hidden="true">
            {COUNTED[list]}
          </span>
          <span className={styles.pillRow} aria-hidden="true">
            <span className={styles.slotIcon} />
            <span className={`${styles.number} ${styles.slotNumber}`}>{number}</span>
            <span className={styles.what}>{COUNTED[list]}</span>
          </span>
        </>
      ) : (
        <>
          {icon}
          <span className={styles.figure}>
            <span className={styles.number}>{number}</span>
            <span className={styles.what}>{COUNTED[list]}</span>
          </span>
        </>
      )}
    </button>
  );
}

/**
 * How far the squares have turned into pills, 0 to 1, once they are `under` px past the pin line. Chosen so the shrinking
 * pill's bottom stays on its square's bottom: it is pinned `pad * p` below the line and `square + (pill - square) * p` tall.
 */
export function morphProgress(under: number, square: number, pill: number, pad: number): number {
  const range = square - pill - pad;
  return range > 0 ? Math.min(1, Math.max(0, under / range)) : under > 0 ? 1 : 0;
}

/** One list at a time under three counter squares (designs: Lists · 4): rows on the phone, a poster grid on the TV. */
export function Lists() {
  const remote = useRemote();
  const base = useBase();
  const [params, setParams] = useSearchParams();
  const list = LISTS.find((l) => l === params.get("list")) ?? "to_watch";
  const kind = KINDS.find((k) => k.kind === params.get("type"))?.kind ?? "all";
  // Newest first; Films, Series or (neither chosen) everything. The counter squares count the same.
  const q = useList(list, { kind });
  const first = q.data?.pages[0];
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const sentinel = useRef<HTMLLIElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;

  // Infinite paging: the next page loads as the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && !isFetchingNextPage && fetchNextPage(), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  // As the counter squares scroll up under the top, they turn into a bar of pills: each pill is pinned at the top and its
  // bottom follows its square's, so it shrinks out of the square until it is pill-sized (p 0 -> 1). Driven by the scroll
  // position, not a timer. The pills take no room in the page, so nothing moves (a shrinking bar made scroll anchoring stutter).
  const squares = useRef<HTMLDivElement>(null);
  const pinned = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    let frame = 0;
    const place = () => {
      frame = 0;
      const sq = squares.current, pin = pinned.current;
      const bar = pin?.firstElementChild;
      if (!sq || !pin || !(bar instanceof HTMLElement)) return;
      const r = sq.getBoundingClientRect();
      const css = getComputedStyle(pin);
      const top = parseFloat(getComputedStyle(bar).top) || 0;
      const p = morphProgress(top - r.top, r.height, parseFloat(css.getPropertyValue("--pill-h")), parseFloat(css.getPropertyValue("--pad")));
      pin.style.setProperty("--p", String(p));
      pin.style.setProperty("--sq", `${r.height}px`);
      pin.style.setProperty("--x", `${r.left}px`);
      pin.style.setProperty("--w", `${r.width}px`);
      setStuck(p > 0);
    };
    const schedule = () => void (frame ||= requestAnimationFrame(place));
    place();
    // The phone scrolls inside its shell, the TV the window: a capturing listener hears both.
    addEventListener("scroll", schedule, { capture: true, passive: true });
    addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", schedule, { capture: true });
      removeEventListener("resize", schedule);
    };
  }, []);
  const counters = (pill: boolean) =>
    LISTS.map((l) => <Counter key={l} list={l} kind={kind} selected={l === list} big={!remote} pill={pill} onSelect={() => setParams(query(l, kind), { replace: true })} />);

  return (
    <div className={`${styles.page} ${remote ? "" : styles.tv}`}>
      <h1 className={styles.h1}>My lists</h1>
      <div className={styles.kinds} role="group" aria-label="Show only">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" className={styles.kind} aria-pressed={k.kind === kind} onClick={() => setParams(query(list, k.kind === kind ? "all" : k.kind), { replace: true })}>
            {k.label}
          </button>
        ))}
      </div>
      <div ref={squares} className={styles.counters} role="tablist" aria-label="List" inert={stuck} data-hidden={stuck || undefined}>
        {counters(false)}
      </div>
      <section role="tabpanel" aria-label={LIST_LABELS[list]}>
        <div ref={pinned} className={styles.pinned} data-shown={stuck || undefined} inert={!stuck}>
          <div className={styles.pills} role="tablist" aria-label="List">
            {counters(true)}
          </div>
        </div>
        {q.isError ? (
          <LoadError what={LIST_LABELS[list]} retry={() => q.refetch()} />
        ) : !first ? (
          <Status>Loading…</Status>
        ) : !items.length && kind !== "all" && first.total ? (
          <p className={styles.empty}>No {KINDS.find((k) => k.kind === kind)!.none} in {LIST_LABELS[list]}.</p>
        ) : !items.length ? (
          <p className={styles.empty}>
            Nothing here yet. <Link to={`${base}/search`}>Find something in Explore</Link>
          </p>
        ) : (
          <ul className={remote ? styles.list : styles.grid} data-cards={remote ? undefined : ""}>
            {items.map((r) =>
              remote ? (
                <ListRowItem key={`${r.mediaType}-${r.id}`} r={r} list={list} />
              ) : (
                <li key={`${r.mediaType}-${r.id}`}>
                  <Card r={r} badge />
                </li>
              ),
            )}
            {hasNextPage && (
              <li ref={sentinel} className={styles.more}>
                <Status>Loading more…</Status>
              </li>
            )}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The page's search params: the list (To watch is the default) and the kind (everything is the default). */
function query(list: List, kind: Kind): Record<string, string> {
  return { ...(list === "to_watch" ? {} : { list }), ...(kind === "all" ? {} : { type: kind }) };
}

function rowMeta(r: ListItem, list: List) {
  if (list === "watched" && r.watchedAt) return `Watched ${watchedOn.format(r.watchedAt)}`;
  const kind = r.mediaType === "tv" ? "Series" : null;
  const when = list === "to_watch" ? `added ${addedAgo(r.addedAt)}` : null;
  return [r.year, kind, when].filter(Boolean).join(" · ");
}

/** Poster with the list's colour along its bottom edge, title, one line of meta. The whole row opens the title. */
function ListRowItem({ r, list }: { r: ListItem; list: List }) {
  const mark = useMarks().data?.[`${r.mediaType}-${r.id}`] ?? list; // a favourite in Watched shows pink, as its card does
  return (
    <li className={styles.item}>
      <Link to={`/remote/${r.mediaType}/${r.id}`} className={styles.open}>
        <span className={styles.poster} style={{ "--c": listColor(mark) } as CSSProperties}>
          {r.posterPath && <img src={posterUrl(r.posterPath)} alt="" width={48} height={72} loading="lazy" />}
        </span>
        <span className={styles.grow}>
          <strong>{r.title}</strong>
          <span>{rowMeta(r, list)}</span>
        </span>
      </Link>
    </li>
  );
}
