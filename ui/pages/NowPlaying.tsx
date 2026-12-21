import { useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { backdropUrl } from "../lib/api";
import { PAUSE_ICON, PLAY_ICON } from "../components/NowPlayingBar";
import { PhoneIcon, TvIcon } from "../components/WatchOn";
import { mmss, PLAYERS } from "../player/adapters";
import { useRemote } from "../remote/RemoteContext";
import { useLivePosition, type Live } from "../remote/live";
import type { NowPlaying as Np, RemoteCommand } from "../../shared/playback";
import styles from "./NowPlaying.module.css";

const SKIP = 10;
const icon = { "aria-hidden": true, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/**
 * Now playing (designs: Phone · Watch and cast). On the phone: the embed (the layout's stage, above this), title, timeline and
 * the Player picker, Next episode or Full screen, then "Continue on a TV". Casting: the remote, the Player picker, Next episode,
 * Full screen (on the TV), Watch on phone and Stop.
 */
export function NowPlaying() {
  const remote = useRemote();
  const navigate = useNavigate();
  if (!remote) return null;
  const { phone, nowPlaying, castTo, tvs, pick } = remote;
  if (phone.np) {
    const np = phone.np;
    const online = tvs.filter((t) => t.online);
    return (
      <div className={styles.page}>
        <Names np={np} />
        <Scrub np={np} run={phone.run} />
        <PlayerPicker np={np} run={phone.run} />
        <div className={styles.actions}>
          {np.episode ? (
            <button type="button" className={styles.action} disabled={!np.canNext} onClick={() => phone.run({ cmd: "nextEpisode" })}>
              Next episode
            </button>
          ) : (
            <button type="button" className={styles.action} onClick={() => phone.run({ cmd: "fullscreen" })}>
              Full screen
            </button>
          )}
        </div>
        {online.length > 0 && (
          <div className={styles.continue}>
            <span>Continue on a TV</span>
            <div>
              {online.map((t) => (
                <button key={t.id} type="button" onClick={() => pick(t.id)}>
                  <span className={styles.dot} />
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
  if (!nowPlaying)
    return (
      <div className={styles.page}>
        <p className={styles.idle}>
          Nothing is playing. <Link to="/remote">Pick something to watch</Link>
        </p>
      </div>
    );
  const np = nowPlaying;
  const { command } = remote;
  const skip = (delta: number, label: string, path: string) => (
    <button type="button" className={styles.skip} aria-label={label} onClick={() => command({ cmd: "seekBy", delta })}>
      <svg {...icon} width="24" height="24">
        <path d={path} />
      </svg>
    </button>
  );
  return (
    <div className={styles.page}>
      <div className={styles.still}>
        {np.art && <img src={backdropUrl(np.art, "w780")} alt="" />}
        <span className={styles.on}>
          <TvIcon size={14} />
          On {remote.playingTv?.name ?? "TV"}
        </span>
      </div>
      <Names np={np} />
      <Scrub np={np} run={command} />
      <div className={styles.transport}>
        {skip(-SKIP, "Back 10 seconds", "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4")}
        <button type="button" className={styles.play} aria-label={np.playing ? "Pause" : "Play"} onClick={() => command({ cmd: np.playing ? "pause" : "play" })}>
          <svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
            {np.playing ? PAUSE_ICON : PLAY_ICON}
          </svg>
        </button>
        {skip(SKIP, "Forward 10 seconds", "M20 12a8 8 0 1 1-2.5-5.8M20 4v4h-4")}
      </div>
      <PlayerPicker np={np} run={command} />
      <div className={styles.actions}>
        {np.episode && (
          <button type="button" className={styles.action} disabled={!np.canNext} onClick={() => command({ cmd: "nextEpisode" })}>
            Next episode
          </button>
        )}
        <button type="button" className={styles.action} aria-pressed={np.fullscreen} onClick={() => command({ cmd: "fullscreen" })}>
          <TvIcon size={18} />
          {np.fullscreen ? "Exit full screen" : "Full screen"}
        </button>
        <button type="button" className={styles.action} onClick={() => pick(null)}>
          <PhoneIcon size={18} />
          Watch on phone
        </button>
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            remote.stop();
            navigate(-1);
          }}
        >
          Stop
        </button>
      </div>
    </div>
  );
}

function Names({ np }: { np: Np }) {
  return (
    <div className={styles.names}>
      <span className={styles.meta}>{np.episode ? `${np.title} · ${np.episode.replace(" ", " · ")}` : "Movie"}</span>
      <h1 className={styles.title}>{np.episode ? (np.episodeName ?? np.episode) : np.title}</h1>
    </div>
  );
}

/**
 * Which player (video source) plays it, as on the TV's dock: one segment per player, the one playing filled. Tapping another
 * switches to it at the same position. Hidden when the build has a single player. Not a device: that's Watch on phone / a TV.
 */
function PlayerPicker({ np, run }: { np: Np; run: (c: RemoteCommand) => void }) {
  if (PLAYERS.length < 2) return null;
  return (
    <div className={styles.picker} role="radiogroup" aria-label="Player">
      <span className={styles.pickerLabel} aria-hidden="true">
        Player
      </span>
      {PLAYERS.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={p.id === np.player}
          aria-label={`Player ${p.label}`}
          className={styles.segment}
          onClick={() => p.id !== np.player && run({ cmd: "switchPlayer", player: p.id })}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** Position with times; seeks when the thumb is let go. */
function Scrub({ np, run }: { np: Live; run: (c: RemoteCommand) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const live = useLivePosition(np);
  const shown = drag ?? live;
  const max = Math.max(np.duration, shown, 1);
  const commit = () => {
    if (drag !== null) run({ cmd: "seekTo", time: drag });
    setDrag(null);
  };
  return (
    <div className={styles.scrub}>
      <label htmlFor="scrub" className="sr-only">
        Position
      </label>
      <input
        id="scrub"
        className={styles.range}
        style={{ "--p": `${(shown / max) * 100}%` } as CSSProperties}
        type="range"
        min={0}
        max={max}
        step={1}
        value={shown}
        disabled={np.duration <= 0}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <div className={styles.times}>
        <span>{mmss(shown)}</span>
        <span>−{mmss(Math.max(0, np.duration - shown))}</span>
      </div>
    </div>
  );
}
