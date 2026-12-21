// Playing on the phone itself. The phone layout owns this, so the video keeps playing while the user browses (the mini player),
// and the iframe never moves in the DOM (moving an iframe reloads it): it is shown on the now-playing screen and parked elsewhere.
import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchMovie, fetchNextEpisode, fetchProgress, fetchSeason, fetchSeries } from "../lib/api";
import type { PlayerId, Target } from "../../shared/types";
import type { NowPlaying, PlaybackCommand, RemoteCommand } from "../../shared/playback";
import { adapter, createSilenceWatch, cyclePlayer, DEFAULT_PLAYER, FALLBACK_AFTER_MS, PLAYER_IDS, resumePoint } from "../player/adapters";
import { createPlaybackState } from "../player/playbackState";
import { usePlayerProgress } from "../player/usePlayerProgress";
import { preferredPlayer, setPreferredPlayer } from "../player/preferred";
import { parseTarget } from "../../shared/protocol";

type Loaded = { target: Target; startAt: number; player: PlayerId };
const PLAYING = "couch.phonePlaying";

export type PhonePlayback = {
  /** What the phone plays, in the TV's now-playing shape, or null. */
  np: NowPlaying | null;
  /** Starts a title here, at `startAt` or else where it was left. */
  start(target: Target, startAt?: number): void;
  /** Saves the position and stops. Returns where it was, for whatever takes over. */
  stop(): Promise<{ target: Target; position: number } | null>;
  run(cmd: RemoteCommand): void;
};

export function usePhonePlayback(shown: boolean): { phone: PhonePlayback; stage: React.ReactNode } {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [current, setCurrent] = useState<Target | null>(null); // follows the player's own auto-next; the iframe src doesn't
  const playback = useState(createPlaybackState)[0];
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const frame = useRef<HTMLIFrameElement>(null);
  const silence = useRef<ReturnType<typeof createSilenceWatch> | null>(null);
  const asked = useRef(0); // the latest start, so a slow progress lookup can't overwrite a newer one

  const t = current ?? loaded?.target ?? null;
  const tvId = t?.mediaType === "tv" ? String(t.id) : "";
  const season = t?.mediaType === "tv" ? t.season : 0;
  const episode = t?.mediaType === "tv" ? t.episode : 0;
  const movie = useQuery({ queryKey: ["movie", t?.id], queryFn: () => fetchMovie(String(t!.id)), enabled: t?.mediaType === "movie" });
  const series = useQuery({ queryKey: ["progress", "tv", tvId], queryFn: () => fetchSeries(tvId), enabled: !!tvId });
  const episodes = useQuery({ queryKey: ["progress", "tv", tvId, "season", season], queryFn: () => fetchSeason(tvId, season), enabled: !!tvId });
  const next = useQuery({
    queryKey: ["next", tvId, season, episode],
    queryFn: () => fetchNextEpisode({ mediaType: "tv", id: tvId, season, episode }),
    enabled: !!tvId,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const player = loaded?.player ?? DEFAULT_PLAYER;
  const { leave, now, source } = usePlayerProgress(loaded?.target ?? null, adapter(player), (e) => {
    silence.current?.heard();
    playback.event(e);
    if (e.kind === "episodechange" && t?.mediaType === "tv" && e.season !== undefined && e.episode !== undefined) setCurrent({ ...t, season: e.season, episode: e.episode });
    rerender();
  });

  const start = (target: Target, startAt?: number) => {
    const n = ++asked.current;
    const go = (at: number) => {
      if (n !== asked.current) return;
      playback.reset(at);
      setCurrent(null);
      setLoaded({ target, startAt: at, player: preferredPlayer() });
    };
    if (startAt !== undefined) go(startAt);
    else
      void fetchProgress(target)
        .then((p) => (p && !p.finished ? p.position : 0))
        .catch(() => 0)
        .then(go);
  };
  const stop = async () => {
    asked.current++;
    const at = loaded ? now() : null;
    await leave();
    setLoaded(null);
    setCurrent(null);
    return at;
  };
  const switchTo = (to: PlayerId) => {
    if (!loaded || to === loaded.player) return;
    setLoaded({ ...resumePoint(now(), loaded), player: to });
    setPreferredPlayer(to);
  };
  // A player with a fallback gets FALLBACK_AFTER_MS to say anything, as on the TV.
  const fallBack = useEffectEvent((to: PlayerId) => switchTo(to));
  useEffect(() => {
    const to = loaded && adapter(loaded.player).fallback;
    if (!to) return;
    const w = (silence.current = createSilenceWatch(FALLBACK_AFTER_MS, () => fallBack(to)));
    return () => w.cancel();
  }, [loaded]);

  const post = (cmd: PlaybackCommand) => {
    if (!loaded) return;
    const payload = adapter(loaded.player).command(cmd, { ...playback.get() });
    const top = frame.current?.contentWindow;
    const events = source() as Window | null;
    top?.postMessage(payload, "*");
    if (events && events !== top) events.postMessage(payload, "*");
  };
  const run = (cmd: RemoteCommand) => {
    if (!loaded) return;
    if (cmd.cmd === "switchPlayer") switchTo(cmd.player && PLAYER_IDS.includes(cmd.player) ? cmd.player : cyclePlayer(loaded.player));
    else if (cmd.cmd === "nextEpisode") {
      if (t?.mediaType === "tv" && next.data) void leave().then(() => start({ ...t, ...next.data! }));
    } else if (cmd.cmd === "fullscreen") void frame.current?.requestFullscreen?.().catch(() => {});
    else if (cmd.cmd === "stop") void stop();
    else {
      post(cmd);
      playback.command(cmd);
      rerender();
    }
  };

  const s = playback.get();
  const title = t?.mediaType === "tv" ? series.data?.title : movie.data?.title;
  const np: NowPlaying | null =
    loaded && t
      ? {
          target: t,
          title: title ?? "",
          episode: t.mediaType === "tv" ? `S${t.season} E${t.episode}` : null,
          episodeName: episodes.data?.find((e) => e.episode === episode)?.name ?? null,
          art: (t.mediaType === "tv" ? series.data?.backdropPath : movie.data?.backdropPath) ?? null,
          ...s,
          player: loaded.player,
          canNext: !!next.data,
          fullscreen: false,
        }
      : null;

  // A reload keeps playing where it was: what plays and how far in are kept for this tab (not across app starts).
  const restore = useEffectEvent(() => {
    try {
      const { target, position } = JSON.parse(sessionStorage.getItem(PLAYING) ?? "null") ?? {};
      const at = parseTarget(target);
      if (at && typeof position === "number") start(at, position);
    } catch {}
  });
  useEffect(() => restore(), []);

  // Full screen (ours or the embed's own button) turns the video sideways; leaving it goes back to upright. Phones that can't
  // lock (iPhone, a plain browser tab outside full screen) ignore it; the installed app is portrait by its manifest anyway.
  useEffect(() => {
    const o = screen.orientation as ScreenOrientation & { lock?(to: string): Promise<void> };
    const turn = () => void o?.lock?.(document.fullscreenElement ? "landscape" : "portrait").catch(() => {});
    document.addEventListener("fullscreenchange", turn);
    return () => document.removeEventListener("fullscreenchange", turn);
  }, []);
  const kept = np && `${JSON.stringify(np.target)}@${Math.floor(np.position / 5) * 5}`; // written every 5 s of playback, not every event
  useEffect(() => {
    if (np) sessionStorage.setItem(PLAYING, JSON.stringify({ target: np.target, position: Math.floor(np.position) }));
    else if (!loaded) sessionStorage.removeItem(PLAYING);
  }, [kept, !!loaded]);

  const stage = loaded ? (
    <div className={shown ? "phone-stage" : "phone-stage parked"} aria-hidden={!shown || undefined}>
      <iframe
        ref={frame}
        src={adapter(loaded.player).url(loaded.target, loaded.startAt)}
        title={title ?? "Player"}
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
      />
    </div>
  ) : null;

  return { phone: { np, start, stop, run }, stage };
}
