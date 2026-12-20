import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { fetchMovie, fetchProgress } from "../lib/api";
import { ListToggles } from "../components/ListToggles";
import { PlayButton } from "../components/PlayButton";
import { WatchOnRow } from "../components/WatchOn";
import { PageMessage } from "../components/Status";
import { RelatedRows } from "../components/Recommendations";
import { CastRow } from "../components/CastRow";
import { heroAction, PlayGlyph, TitleHero } from "../components/TitleHero";
import { formatRuntime, timeLeft } from "../lib/format";

/** Movie title page (designs: TV · Title): eyebrow, title, "year · runtime · genre · ★ rating", Play or Resume, then the list icons. */
export function Movie() {
  const { id = "" } = useParams();
  const { data: m, isError, error } = useQuery({ queryKey: ["movie", id], queryFn: () => fetchMovie(id) });
  // Wait for progress too, so the button doesn't flip from Play to Resume. A failed lookup just means Play.
  const progress = useQuery({
    queryKey: ["progress", "movie", id],
    queryFn: () => fetchProgress({ mediaType: "movie", id }),
  });
  if (isError) return <PageMessage>{error.message}.</PageMessage>;
  if (!m || progress.isPending) return <PageMessage>Loading…</PageMessage>;
  const saved = progress.data && !progress.data.finished ? progress.data : null;
  return (
    <>
      <TitleHero
        eyebrow="Movie"
        title={m.title}
        meta={[m.year, m.runtime ? formatRuntime(m.runtime) : null, m.genres[0], m.rating && `★ ${m.rating}`]}
        overview={m.overview}
        backdropPath={m.backdropPath}
      >
        <PlayButton target={{ mediaType: "movie", id: m.id }} hero className={heroAction.play} autoFocus>
          <PlayGlyph />
          {saved ? "Resume" : "Play"}
        </PlayButton>
        <WatchOnRow />
        <ListToggles mediaType="movie" id={m.id} />
        {saved && <span className={heroAction.aside}>{timeLeft(saved.position, saved.duration)}</span>}
      </TitleHero>
      <CastRow kind="movie" id={m.id} />
      <RelatedRows kind="movie" id={m.id} />
    </>
  );
}
