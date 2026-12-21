import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchMovie, fetchNextEpisode, fetchProgress, fetchSeason, fetchSeries } from "../lib/api";
import { usePhoneConnected } from "../remote/TvClient";
import { type Target } from "../../shared/types";
import { createPlaybackState, createStateReporter } from "../player/playbackState";
import { type NowPlaying, type PlaybackCommand, type RemoteCommand } from "../../shared/playback";
import { isDirection, playbackFor } from "../navigation/gamepad";
import { usePad } from "../navigation/gamepadInput";
import { pressArrow } from "../navigation/spatial";
import { watchPath } from "../../shared/protocol";
import { tvBridge } from "../remote/tvBridge";
import { adapter, createSilenceWatch, cyclePlayer, DEFAULT_PLAYER, FALLBACK_AFTER_MS, mmss, PLAYER_IDS, playerFromParam, resumePoint } from "../player/adapters";
import { type PlayerId } from "../../shared/types";
import { usePlayerProgress } from "../player/usePlayerProgress";
import { setPreferredPlayer } from "../player/preferred";
import { PageMessage } from "../components/Status";
import styles from "./Player.module.css";
import { WEBOS_BACK } from "../navigation/Navigation";

/** The toast for a phone command, or null for ones that show for themselves (switch, stop, next, volume). */
export function phoneToast(cmd: RemoteCommand, playingAfter: boolean): string | null {
  if (cmd.cmd === "play" || cmd.cmd === "pause" || cmd.cmd === "togglePlay") return playingAfter ? "Playing from phone" : "Paused from phone";
  if (cmd.cmd === "seekBy") return `${cmd.delta < 0 ? "Back" : "Forward"} ${Math.abs(cmd.delta)} s from phone`;
  if (cmd.cmd === "seekTo") return "Moved from phone";
  return null;
}

/** Inside telly (Tauri injects `__TAURI__`). Its window already covers the screen, so full screen there only hides the dock. */
const desktop = "__TAURI__" in globalThis;

const STARTUP_MS = 15_000; // how long after a load the player gets its one "is it really playing?" check
const NOTE_MS = 6000; // how long the "switched" note stays (it fades over the same time)
const IDLE_MS = 6000; // after this long without a key, pad or mouse the dock lets go of focus (it stays on screen)

/** Local clock time, 24-hour, for the meta line's "ends 23:14". */
export const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Full-screen player (outside TvLayout) for a movie or one episode. Starts at our saved position and records progress from the player's messages. */
export function Player({ kind }: { kind: "movie" | "tv" }) {
  const { id = "", season = "", episode = "" } = useParams();
  if (kind === "tv" && !(Number.isInteger(+season) && +season >= 0 && Number.isInteger(+episode) && +episode >= 1)) return <PageMessage>Episode not found.</PageMessage>;
  return <PlayerScreen id={id} season={kind === "tv" ? +season : undefined} episode={kind === "tv" ? +episode : undefined} />;
}

function PlayerScreen({ id, season, episode }: { id: string; season?: number; episode?: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const [params, setParams] = useSearchParams();
  const isTv = season !== undefined && episode !== undefined;
  const target: Target = isTv ? { mediaType: "tv", id, season, episode } : { mediaType: "movie", id };
  const { data: movie } = useQuery({
    queryKey: ["movie", id],
    queryFn: () => fetchMovie(id),
    enabled: !isTv,
  });
  const { data: series } = useQuery({
    queryKey: ["progress", "tv", id],
    queryFn: () => fetchSeries(id),
    enabled: isTv,
    gcTime: 0,
  });
  const title = isTv ? series?.title : movie?.title;
  const art = (isTv ? series?.backdropPath : movie?.backdropPath) ?? null;
  const { data: next } = useQuery({
    queryKey: ["next", id, season, episode],
    queryFn: () =>
      fetchNextEpisode({
        mediaType: "tv",
        id,
        season: season!,
        episode: episode!,
      }),
    enabled: isTv,
    staleTime: 5 * 60_000,
    retry: false,
  });
  // The episode's own name, for the band's title line (shared with the series page's cache).
  const { data: episodes } = useQuery({
    queryKey: ["progress", "tv", id, "season", season],
    queryFn: () => fetchSeason(id, season!),
    enabled: isTv,
    gcTime: 0,
  });
  const episodeName = episodes?.find((e) => e.episode === episode)?.name;
  const phone = usePhoneConnected();
  // Full screen: in a browser the page's real fullscreen, read back from the browser; in telly just our state. The dock hides only then.
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    if (desktop) return;
    const read = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", read);
    return () => document.removeEventListener("fullscreenchange", read);
  }, []);
  const frame = useRef<HTMLIFrameElement>(null);
  const playback = useState(createPlaybackState)[0];
  // What the iframe was loaded with. It must not follow the URL: auto-next moves the URL and the video plays on.
  // `player` is the one the iframe holds; `?player=` in the URL mirrors it so reload and back keep the choice.
  const [loaded, setLoaded] = useState<{
    target: Target;
    startAt: number;
    player: PlayerId;
  } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null); // the dock under the video: our own transport, so the remote never needs the embed's
  const [playing, setPlaying] = useState(false);
  // Whole seconds, so the player's frequent time events re-render only once a second.
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const showState = () => {
    const s = playback.get();
    setPlaying(s.playing);
    setPosition(Math.floor(s.position));
    setDuration(Math.floor(s.duration));
  };
  const movedTo = useRef<string | null>(null); // the episode we moved the URL to ourselves

  // Read once per visit (not a query): refetching would change the iframe src and reload the video.
  const here = `${season}/${episode}`;
  useEffect(() => {
    if (movedTo.current === here) return; // our own URL update after the player went on to the next episode
    movedTo.current = null;
    let live = true;
    setLoaded(null);
    // A cast that moved playback here says where it was; otherwise start where it was saved.
    const at = (location.state as { at?: number } | null)?.at;
    (at !== undefined ? Promise.resolve(at) : fetchProgress(target).then((p) => (p && !p.finished ? p.position : 0)))
      .catch(() => 0)
      .then(
        (startAt) =>
          live &&
          setLoaded({
            target,
            startAt,
            player: playerFromParam(params.get("player")),
          }),
      );
    return () => {
      live = false;
    };
    // `target` is built from these two
  }, [id, here]);

  const silence = useRef<ReturnType<typeof createSilenceWatch> | null>(null);
  const player = loaded?.player ?? playerFromParam(params.get("player"));
  // The player last asked for, ahead of React's next render: phone presses that arrive close together each move on from the previous one.
  const wanted = useRef<PlayerId>(player);
  // True for a few seconds after a load: the player may report "play" while the browser has blocked its autoplay (a title cast from
  // the phone has no click behind it), so we ask its real status once and start it if it is paused.
  const starting = useRef(false);
  // What the phone is shown. Read through a ref so the reporter (made once) always sees the latest title, player and episode.
  const live = useRef({
    target,
    title,
    art,
    canNext: !!next,
    player,
    full,
    episodeName,
  });
  live.current = {
    target,
    title,
    art,
    canNext: !!next,
    player,
    full,
    episodeName,
  };
  const reporter = useState(() =>
    createStateReporter(() => {
      const l = live.current;
      const state: NowPlaying = {
        target: l.target,
        title: (l.title ?? "").slice(0, 200),
        episode: l.target.mediaType === "tv" ? `S${l.target.season} E${l.target.episode}` : null,
        art: l.art,
        ...playback.get(),
        player: l.player,
        canNext: l.canNext,
        fullscreen: l.full,
        episodeName: l.episodeName?.slice(0, 200) ?? null,
      };
      tvBridge.push(state);
    }),
  )[0];
  const { stalled, leave, now, source } = usePlayerProgress(loaded?.target ?? null, adapter(player), (e) => {
    silence.current?.heard(); // any valid event proves the player is alive
    playback.event(e);
    showState();
    reporter.event(e.kind);
    if (starting.current) {
      if (e.kind === "ready") post({ cmd: "getStatus" });
      else if (e.kind === "status") {
        starting.current = false;
        if (e.paused) post({ cmd: "play" });
      }
    }
    if (isTv && e.kind === "episodechange" && e.season !== undefined && e.episode !== undefined && `${e.season}/${e.episode}` !== here) {
      movedTo.current = `${e.season}/${e.episode}`;
      navigate({ pathname: `/watch/tv/${id}/${e.season}/${e.episode}`, search }, { replace: true, state: { from: (location.state as { from?: string } | null)?.from } });
    }
  });
  /** Reload the same title in the other player, where this one is. The old tracker saves on its way out. Returns the start used. */
  const switchTo = (next: PlayerId): number | null => {
    if (!loaded || next === wanted.current) return null;
    wanted.current = next;
    const at = resumePoint(now(), loaded);
    setLoaded({ ...at, player: next });
    setParams(next === DEFAULT_PLAYER ? {} : { player: next }, {
      replace: true,
    });
    setPreferredPlayer(next); // the next title starts here too
    return at.startAt;
  };
  // A fresh load starts from our start time, not playing; tell the phone about it, and about a new title, player or next episode.
  useEffect(() => {
    if (!loaded) return;
    wanted.current = loaded.player;
    playback.reset(loaded.startAt);
    starting.current = true;
    const h = setTimeout(() => (starting.current = false), STARTUP_MS);
    return () => clearTimeout(h);
  }, [loaded]);
  useEffect(() => {
    if (loaded) reporter.push();
  }, [loaded, title, art, next, here, full, episodeName]);
  const fallBack = useEffectEvent((from: PlayerId, to: PlayerId) => {
    const at = switchTo(to);
    if (at !== null) setNote(`Player ${adapter(from).label} didn't respond, switched to player ${adapter(to).label} at ${mmss(at)}`);
  });
  // A player with a fallback gets FALLBACK_AFTER_MS from load to say anything. Two players falling back to each other would loop.
  useEffect(() => {
    const to = loaded && adapter(loaded.player).fallback;
    if (!loaded || !to) return;
    const w = (silence.current = createSilenceWatch(FALLBACK_AFTER_MS, () => fallBack(loaded.player, to)));
    return () => w.cancel();
  }, [loaded]);
  useEffect(() => {
    if (!note) return;
    const h = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(h);
  }, [note]);
  // After a switch by keyboard the checked segment takes the focus, as in any radio group.
  useEffect(() => {
    if (group.current?.contains(document.activeElement)) group.current.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [player]);

  // The player is a detour, never a step in history: Back returns to the title page's own entry when we came from it,
  // otherwise (Home's hero, a cast from the phone) the title page takes the player's place. Either way Back there leads home.
  const back = () =>
    void leave().then(() => {
      const title = isTv ? `/tv/${id}` : `/movie/${id}`;
      if ((location.state as { from?: string } | null)?.from === title && history.state?.idx > 0) navigate(-1);
      else navigate(title, { replace: true });
    });

  // Phone commands. The iframe is the only thing that plays; everything else is this screen's own navigation.
  const post = (cmd: PlaybackCommand) => {
    const a = loaded && adapter(loaded.player);
    if (!a) return;
    // To the iframe (where the players document their command listener) and, if different, to the window its events
    // come from (a nested player frame). Commands are absolute, so whichever listens, both hearing it does no harm.
    send(a.command(cmd, { ...playback.get() }));
  };
  const send = (payload: object) => {
    const top = frame.current?.contentWindow;
    const events = source() as Window | null;
    top?.postMessage(payload, "*");
    if (events && events !== top) events.postMessage(payload, "*");
  };
  // Not the cast's start position (`at`): the next episode starts where it was saved.
  const goNext = () => next && void leave().then(() => navigate({ pathname: watchPath({ mediaType: "tv", id, ...next }), search }, { replace: true, state: { from: (location.state as { from?: string } | null)?.from } }));
  // The player is told too (its own fullscreen UI). In a browser, a command from the phone has no press behind it,
  // so the browser refuses fullscreen unless a policy allows it (AutomaticFullscreenAllowedForUrls).
  const toggleFull = () => {
    const on = !full;
    send({ action: on ? "enterFullscreen" : "exitFullscreen" });
    if (desktop) setFull(on);
    else if (on) document.documentElement.requestFullscreen?.().catch(() => setFull(true)); // a pad press isn't a user gesture, so the browser may refuse: hide the dock instead
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  const run = useEffectEvent((cmd: RemoteCommand) => {
    if (cmd.cmd === "stop") back();
    else if (cmd.cmd === "fullscreen") toggleFull();
    else if (cmd.cmd === "switchPlayer") {
      setNote(null);
      switchTo(cmd.player && PLAYER_IDS.includes(cmd.player) ? cmd.player : cyclePlayer(wanted.current));
    } else if (cmd.cmd === "nextEpisode") goNext();
    else if (loaded) {
      // Before the page has loaded nothing can take the command, so it must not look done on the phone either.
      starting.current = false; // a deliberate command settles what the viewer wants
      post(cmd); // before the local state moves: the adapter works from the position and play state as they were
      playback.command(cmd);
      showState();
      reporter.push();
    }
  });
  const sync = useEffectEvent(() => {
    if (!loaded) return;
    post({ cmd: "getStatus" }); // the player's answer is a status event, which pushes state again
    reporter.push();
  });
  // A command from the phone gets a short toast, so the room sees it landed.
  const fromPhone = useEffectEvent((cmd: RemoteCommand) => {
    run(cmd);
    const said = phoneToast(cmd, playback.get().playing);
    if (said) setNote(said);
  });
  const release = useEffectEvent(() => void leave().then(() => navigate("/", { replace: true })));
  useEffect(() => tvBridge.attach({ run: (cmd) => fromPhone(cmd), sync, release: () => release() }), []);
  // telly hiding couch potato's window (`couch-hide`) closes the player, saving the position, as a cast elsewhere does: a
  // pause sent before the iframe is ready was lost, and the fallback player then started on its own out of sight.
  // A TV browser's Home only hides the page, which pauses the video.
  const pauseOnHide = useEffectEvent(() => run({ cmd: "pause" }));
  useEffect(() => {
    const close = () => release();
    const hide = () => document.visibilityState === "hidden" && pauseOnHide();
    addEventListener("couch-hide", close);
    document.addEventListener("visibilitychange", hide);
    return () => {
      removeEventListener("couch-hide", close);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  // Controller. Gamepad data only reaches this page while it has focus, so after every command we take focus back from the iframe.
  const refocusParent = () => {
    if (document.activeElement === frame.current) frame.current?.blur();
    window.focus();
  };
  const inBar = () => !!controls.current?.contains(document.activeElement);
  // After IDLE_MS without a key, pad press or mouse movement the dock lets go of focus (the next press lands on play/pause) and the
  // video takes the TV app's pointer. The dock stays on screen: only Full screen hides it.
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = () => {
    setIdle(false);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      if (inBar()) (document.activeElement as HTMLElement).blur(); // the next press brings them back on play/pause
      setIdle(true);
      setBandFocused(false);
    }, IDLE_MS);
  };
  // While the remote is in our dock the iframe is inert: players that focus themselves (on play, on every status) would otherwise take the
  // arrows and OK away from us. A mouse click on the video, or the TV app's pointer once the dock hides, still reaches it.
  const [bandFocused, setBandFocused] = useState(false);
  // A mouse in use lifts that: the embed's own controls and menus take clicks. The next key hands the iframe back to the remote.
  const [mouse, setMouse] = useState(false);
  // The dock button last focused, to return to when the iframe takes focus (some players focus themselves on play).
  const lastInBand = useRef<HTMLElement | null>(null);
  const focusBand = (el?: HTMLElement | null) =>
    // After React has shown the dock: a hidden button can't take focus.
    setTimeout(() => (el?.isConnected ? el : controls.current?.querySelector<HTMLElement>("[data-play]"))?.focus({ focusVisible: true } as FocusOptions));
  // A remote's first arrow or OK, with focus nowhere in our dock, shows it with play/pause focused, and does nothing else. In fullscreen it leaves fullscreen first.
  const onActivity = useEffectEvent((e: Event) => {
    wake();
    setMouse(!(e instanceof KeyboardEvent));
    const k = e instanceof KeyboardEvent ? e.key : "";
    if ((k.startsWith("Arrow") || k === "Enter") && (full || !inBar())) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (full) toggleFull();
      focusBand();
    }
  });
  // A click in the player (the TV app's pointer, or a mouse) or the player itself puts focus in its iframe, where our keys, Back included,
  // no longer reach. Take it back, onto the dock button that had it.
  const onBlur = useEffectEvent(() =>
    setTimeout(() => {
      if (document.activeElement !== frame.current) return;
      refocusParent();
      if (!idle && lastInBand.current) focusBand(lastInBand.current);
    }, 50),
  );
  useEffect(() => {
    wake();
    const activity = (e: Event) => onActivity(e);
    const blur = () => onBlur();
    const focusin = (e: FocusEvent) => {
      const inBand = e.target instanceof HTMLElement && !!controls.current?.contains(e.target);
      if (inBand) lastInBand.current = e.target as HTMLElement;
      setBandFocused(inBand);
    };
    window.addEventListener("keydown", activity, true);
    window.addEventListener("mousemove", activity);
    window.addEventListener("blur", blur);
    document.addEventListener("focusin", focusin);
    return () => {
      clearTimeout(idleTimer.current);
      window.removeEventListener("keydown", activity, true);
      window.removeEventListener("mousemove", activity);
      window.removeEventListener("blur", blur);
      document.removeEventListener("focusin", focusin);
    };
  }, []);
  usePad((a) => {
    wake();
    const el = document.activeElement;
    if (inBar() && isDirection(a)) return pressArrow(a); // Menu put focus in the dock: the d-pad drives it
    if (inBar() && a === "a" && el instanceof HTMLElement) return el.click();
    const c = playbackFor(a);
    if (c === "back")
      full ? toggleFull() : back(); // in fullscreen, Back leaves fullscreen first
    else if (c === "menu") {
      if (full)
        toggleFull(); // Menu leaves fullscreen, bringing the dock back
      else if (inBar() && el instanceof HTMLElement) el.blur();
      else group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    } else if (c) {
      run(c);
      refocusParent();
    }
  });
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const backKey = e.key === "Escape" || e.key === "Backspace" || e.keyCode === WEBOS_BACK;
    if (backKey && full)
      toggleFull(); // fullscreen first, as browsers do with Esc
    else if (backKey) back();
    else if ((e.key === "f" || e.key === "F") && !inBar()) toggleFull();
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const t = loaded?.target;
  const pct = duration ? Math.min(100, (100 * position) / duration) : 0;
  const left = duration - position;
  const meta = [...(isTv ? [title, `S${season} E${episode}`] : []), duration > 0 && left > 0 && `ends ${clock(Date.now() + left * 1000)}`].filter(Boolean).join(" · ");
  // Only Full screen (a press, or the phone's button) takes the dock away and the video edge to edge. Idle doesn't: going bare
  // on its own after a few seconds looked like the TV entering full screen by itself.
  const hidden = full;
  return (
    // designs: TV · Playing, G (open dock). data-bar: the arrows move focus within the dock, never into the iframe.
    <div className={styles.player} data-bar data-bare={hidden || undefined}>
      {/* No fullscreen for the embed: its own (a double-click) would hide our dock; ours does the same job. */}
      {loaded && t ? (
        <iframe
          ref={frame}
          className={styles.frame}
          src={adapter(loaded.player).url(t, loaded.startAt)}
          title={title ?? "Player"}
          allow="autoplay; picture-in-picture"
          onLoad={refocusParent}
          inert={bandFocused && !idle && !full && !mouse}
        />
      ) : (
        <div className={styles.frame} />
      )}
      <div ref={controls} className={styles.dock} hidden={hidden}>
        {(note || stalled) && (
          <div className={styles.status}>
            {note && (
              <p className={styles.note} role="status">
                {note}
              </p>
            )}
            {stalled && (
              <p className={styles.banner} role="status">
                Progress isn&rsquo;t being saved
              </p>
            )}
          </div>
        )}
        {/* Left/right on the slider seek 10 s; the bar shows where the player is. */}
        <div className={styles.timeline}>
          <span className={styles.time}>{mmss(position)}</span>
          <div
            className={styles.slider}
            role="slider"
            tabIndex={0}
            aria-label="Position"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={position}
            aria-valuetext={`${mmss(position)} of ${mmss(duration)}`}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault(); // the spatial move would take the arrow otherwise
              run({ cmd: "seekBy", delta: e.key === "ArrowLeft" ? -10 : 10 });
            }}
          >
            <div className={styles.fill} style={{ width: `${pct}%` }} />
            <div className={styles.thumb} style={{ left: `${pct}%` }} />
          </div>
          <span className={styles.time}>{mmss(duration)}</span>
        </div>
        <div className={styles.row}>
          <div className={styles.lead}>
            <button type="button" className={styles.back} onClick={back} aria-label="Back to title">
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <div className={styles.heading}>
              <h1 className={styles.name}>{isTv ? (episodeName ?? `Episode ${episode}`) : title}</h1>
              {meta && <span className={styles.meta}>{meta}</span>}
            </div>
          </div>
          <div className={styles.buttons} role="toolbar" aria-label="Playback">
            <button type="button" className={styles.far} onClick={() => run({ cmd: "seekBy", delta: -30 })} aria-label="Back 30 seconds">
              −30
            </button>
            <button type="button" className={styles.near} onClick={() => run({ cmd: "seekBy", delta: -10 })} aria-label="Back 10 seconds">
              −10
            </button>
            <button type="button" data-play className={styles.play} onClick={() => run({ cmd: "togglePlay" })} aria-label={playing ? "Pause" : "Play"}>
              <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5v14l11-7z" />}
              </svg>
            </button>
            <button type="button" className={styles.near} onClick={() => run({ cmd: "seekBy", delta: 10 })} aria-label="Forward 10 seconds">
              +10
            </button>
            <button type="button" className={styles.far} onClick={() => run({ cmd: "seekBy", delta: 30 })} aria-label="Forward 30 seconds">
              +30
            </button>
          </div>
          <div className={styles.tools}>
            <div
              ref={group}
              className={styles.switch}
              role="radiogroup"
              aria-label="Player"
            >
              {/* Left/right move between the players and on to Next and Full screen, like any other buttons; OK switches. */}
              {PLAYER_IDS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={p === player}
                  aria-label={`Player ${adapter(p).label}`}
                  className={p === player ? styles.active : ""}
                  onClick={() => {
                    setNote(null);
                    switchTo(p);
                  }}
                >
                  {p === player ? `Player ${adapter(p).label}` : adapter(p).label}
                </button>
              ))}
            </div>
            {next && (
              <button type="button" className={styles.text} onClick={goNext} aria-label="Next episode">
                Next
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 5l9 7-9 7z" />
                  <rect x="16" y="5" width="2.6" height="14" rx="1" />
                </svg>
              </button>
            )}
            <button type="button" className={styles.icon} onClick={toggleFull} aria-label="Full screen">
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
            </button>
            <span className={phone ? `${styles.dot} ${styles.on}` : styles.dot} role="img" aria-label={phone ? "Phone connected" : "No phone connected"} />
          </div>
        </div>
      </div>
    </div>
  );
}
