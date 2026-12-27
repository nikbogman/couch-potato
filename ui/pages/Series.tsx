import { useEffect, useRef } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { backdropUrl, fetchSeason, fetchSeries, setWatched, type EpisodeSummary, type SeriesDetails } from "../lib/api";
import { PlayButton } from "../components/PlayButton";
import { WatchOnRow } from "../components/WatchOn";
import { ScrollRow } from "../components/ScrollRow";
import { ListToggles } from "../components/ListToggles";
import { ListIcon } from "../components/ListBadge";
import { invalidateCollection } from "../lib/collection";
import { LoadError, PageMessage, Status } from "../components/Status";
import { RelatedRows } from "../components/Recommendations";
import { CastRow } from "../components/CastRow";
import { heroAction, PlayGlyph, TitleHero } from "../components/TitleHero";
import { usePad } from "../navigation/gamepadInput";
import { placeFocus } from "../navigation/spatial";
import { formatRuntime, timeLeft } from "../lib/format";
import { useRemote } from "../remote/RemoteContext";
import styles from "./Series.module.css";

/** Mark episodes or a season watched; everything progress-shaped (Play, episode lists, Continue watching) and the lists refetch. */
function useMarkWatched(id: number) {
  const qc = useQueryClient();
  return useMutation({
    // One at a time per series: two marks at once would each see the other's episode unwatched, and it'd never reach Watched.
    scope: { id: `mark-watched-${id}` },
    mutationFn: ({ season, watched, episode }: { season: number; watched: boolean; episode?: number }) => setWatched(id, season, watched, episode),
    onSuccess: () => {
      void invalidateCollection(qc);
      return qc.invalidateQueries({ queryKey: ["progress"] });
    },
  });
}

export function Series() {
  const { id = "" } = useParams();
  // gcTime 0: progress changes while you watch, so never paint a cached copy on the way back.
  const { data: s, isError, error } = useQuery({ queryKey: ["progress", "tv", id], queryFn: () => fetchSeries(id), gcTime: 0 });
  if (isError) return <PageMessage>{error.message}.</PageMessage>;
  if (!s) return <PageMessage>Loading…</PageMessage>;
  return <SeriesPage s={s} />;
}

function SeriesPage({ s }: { s: SeriesDetails }) {
  const [params, setParams] = useSearchParams();
  const { next } = s;
  const remote = useRemote();
  const asked = Number(params.get("season"));
  const season = s.seasons.some((x) => x.season === asked) ? asked : (next?.season ?? s.seasons[0]?.season);
  const meta = [s.years?.slice(0, 4), `${s.seasons.length} season${s.seasons.length === 1 ? "" : "s"}`, s.genres[0], s.rating && `★ ${s.rating}`];
  const resume = next?.progress;
  return (
    <div className={styles.page}>
      <TitleHero eyebrow={["Series", s.network].filter(Boolean).join(" · ")} title={s.title} meta={meta} overview={s.overview} backdropPath={s.backdropPath} layout="series">
        {next && (
          <PlayButton target={{ mediaType: "tv", id: s.id, season: next.season, episode: next.episode }} hero className={heroAction.play}>
            <PlayGlyph />
            {resume ? "Resume" : "Play"} S{next.season} · E{next.episode}
          </PlayButton>
        )}
        <WatchOnRow />
        <ListToggles mediaType="tv" id={s.id} />
        {resume && <span className={heroAction.aside}>{timeLeft(resume.position, resume.duration)}</span>}
      </TitleHero>
      {season !== undefined && (
        <Picker s={s} season={season} select={(n) => setParams({ season: String(n) }, { replace: true })} />
      )}
      <CastRow kind="tv" id={s.id} />
      <RelatedRows kind="tv" id={s.id} />
    </div>
  );
}

/** Season tabs and the episode list. On first load it centres the next episode (marked current) and, on the TV, focuses it (or the season's first), so Enter plays it. */
function Picker({ s, season, select }: { s: SeriesDetails; season: number; select: (n: number) => void }) {
  const tabs = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const remote = useRemote();
  const placed = useRef(false);
  // The previous season stays on screen while the next one loads: no "Loading…" flash, and the focused row isn't torn out.
  const { data: episodes, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ["progress", "tv", String(s.id), "season", season],
    queryFn: () => fetchSeason(String(s.id), season),
    gcTime: 0,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (placed.current || !episodes || isPlaceholderData) return;
    placed.current = true;
    const want = s.next && s.next.season === season ? list.current?.querySelector<HTMLElement>(`[data-episode="${s.next.episode}"]`) : null;
    const first = want ?? list.current?.querySelector<HTMLElement>("a");
    if (first && !remote) placeFocus(first); // a touch screen has no focus to place
    want?.scrollIntoView({ block: "center", inline: "center" });
  }, [episodes, isPlaceholderData, s.next, season, remote]);

  // LB / RB step through the seasons, then land on the new season's next (or first) episode once it loads.
  usePad((a) => {
    const to = s.seasons[s.seasons.findIndex((x) => x.season === season) + (a === "rb" ? 1 : a === "lb" ? -1 : 0)];
    if (!to || remote || (a !== "lb" && a !== "rb")) return;
    placed.current = false;
    select(to.season);
  });

  // Arrow keys move along the tabs and select as they go.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = s.seasons[s.seasons.findIndex((x) => x.season === season) + step];
    if (!step || !to) return;
    e.preventDefault();
    select(to.season);
    tabs.current?.querySelectorAll<HTMLElement>('[role="tab"]')[s.seasons.indexOf(to)]?.focus();
  };

  return (
    <section ref={list} className={styles.picker} aria-label="Episodes">
      <div className={styles.pickerHead}>
      {!remote && <h2 className={styles.h2}>Episodes</h2>}
      <div ref={tabs} role="tablist" aria-label="Seasons" className={styles.tabs} onKeyDown={onKeyDown}>
        {s.seasons.map((x) => (
          <button
            key={x.season}
            type="button"
            role="tab"
            aria-selected={x.season === season}
            tabIndex={x.season === season ? 0 : -1}
            className={`${styles.tab} ${x.season === season ? styles.selected : ""}`}
            onClick={() => select(x.season)}
          >
            Season {x.season}
          </button>
        ))}
      </div>
      {!!episodes?.length && !isPlaceholderData && <SeasonMark id={s.id} season={season} episodes={episodes} />}
      </div>
      {isError ? (
        <LoadError what="episodes" retry={() => refetch()} />
      ) : !episodes ? (
        <Status>Loading…</Status>
      ) : !episodes.length ? (
        <Status>No episodes have aired yet.</Status>
      ) : remote ? (
        <ul className={styles.list}>
          {episodes.map((e) => (
            <li key={e.episode}>
              <EpisodeRow id={s.id} season={season} e={e} current={s.next?.season === season && s.next.episode === e.episode} />
            </li>
          ))}
        </ul>
      ) : (
        <ScrollRow className={styles.cards} wheel>
          {episodes.map((e) => (
            <li key={e.episode} className={styles.cardItem}>
              <EpisodeCard id={s.id} season={season} e={e} current={s.next?.season === season && s.next.episode === e.episode} />
            </li>
          ))}
        </ScrollRow>
      )}
    </section>
  );
}

/** "Mark season watched", or "Season watched" (pressing it clears the season) once every aired episode is. */
function SeasonMark({ id, season, episodes }: { id: number; season: number; episodes: EpisodeSummary[] }) {
  const mark = useMarkWatched(id);
  const all = episodes.every((e) => e.progress?.finished);
  return (
    <button type="button" className={styles.seasonMark} aria-pressed={all} disabled={mark.isPending} onClick={() => mark.mutate({ season, watched: !all })}>
      <ListIcon list="watched" size={28} filled={all} />
      {mark.isError ? "Couldn’t save" : all ? "Season watched" : "Mark season watched"}
    </button>
  );
}

/** The watched check beside an episode: outlined until watched; pressing it flips the episode. */
function EpisodeMark({ on, label, pending, toggle, className }: { on: boolean; label: string; pending: boolean; toggle: () => void; className?: string }) {
  return (
    <button type="button" tabIndex={-1} className={className} aria-pressed={on} aria-label={`${label} watched`} title={on ? "Watched" : "Mark watched"} disabled={pending} onClick={toggle}>
      <ListIcon list="watched" size={44} filled={on} />
    </button>
  );
}

function EpisodeRow({ id, season, e, current }: { id: number; season: number; e: EpisodeSummary; current: boolean }) {
  const remote = useRemote();
  const mark = useMarkWatched(id);
  const p = e.progress;
  return (
    <div className={styles.rowWrap}>
    <PlayButton target={{ mediaType: "tv", id, season, episode: e.episode }} className={styles.row} data-episode={e.episode} aria-current={current || undefined}>
      <div className={styles.still}>
        {e.stillPath && <img src={backdropUrl(e.stillPath, "w300")} alt="" width={300} height={169} loading="lazy" />}
        {p && !p.finished && (
          <div className={styles.track} aria-hidden="true">
            <div className={styles.fill} style={{ width: `${Math.min(100, (p.position / p.duration) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className={styles.text}>
        <div className={styles.head}>
          <span className={styles.name}>
            {e.episode}. {e.name}
          </span>
          {e.runtime && <span className={styles.runtime}>{formatRuntime(e.runtime)}</span>}
        </div>
        <p className={styles.blurb}>{e.overview}</p>
      </div>
      {remote && (
        <span className={styles.cast} role="img" aria-label={remote.castTo ? `Play on ${remote.castTo.name}` : "Play"}>
          ▶
        </span>
      )}
    </PlayButton>
    <EpisodeMark
      on={!!p?.finished}
      label={`Episode ${e.episode}`}
      pending={mark.isPending}
      toggle={() => mark.mutate({ season, watched: !p?.finished, episode: e.episode })}
      className={styles.check}
    />
    </div>
  );
}

/**
 * TV episode card (designs: TV · Title): still with "E4" and a progress edge (grey once watched), name, "57 min · Watched".
 * X (Delete) flips watched; the check on the still does the same with a mouse, out of the arrow-key order like Card's remove.
 */
function EpisodeCard({ id, season, e, current }: { id: number; season: number; e: EpisodeSummary; current: boolean }) {
  const mark = useMarkWatched(id);
  const p = e.progress;
  const toggle = () => !mark.isPending && mark.mutate({ season, watched: !p?.finished, episode: e.episode });
  const fill = p ? (p.finished ? 100 : Math.min(100, (p.position / p.duration) * 100)) : 0;
  const meta = p?.finished ? [e.runtime && formatRuntime(e.runtime), "Watched"] : p ? [timeLeft(p.position, p.duration)] : [e.runtime && formatRuntime(e.runtime)];
  return (
    <div className={styles.cardWrap}>
    <PlayButton
      target={{ mediaType: "tv", id, season, episode: e.episode }}
      className={styles.card}
      data-episode={e.episode}
      aria-current={current || undefined}
      aria-keyshortcuts="Delete"
      onKeyDown={(k) => k.key === "Delete" && (k.preventDefault(), toggle())}
    >
      <span className={styles.frame}>
        {e.stillPath && <img src={backdropUrl(e.stillPath, "w300")} alt="" width={300} height={169} loading="lazy" />}
        <span className={styles.ep}>E{e.episode}</span>
        {fill > 0 && <span className={`${styles.edge} ${p?.finished ? styles.done : ""}`} style={{ width: `${fill}%` }} aria-hidden="true" />}
      </span>
      <span className={styles.cardTitle}>{e.name}</span>
      <span className={styles.cardMeta}>{meta.filter(Boolean).join(" · ")}</span>
    </PlayButton>
    <EpisodeMark on={!!p?.finished} label={`Episode ${e.episode}`} pending={mark.isPending} toggle={toggle} className={styles.cardCheck} />
    </div>
  );
}
