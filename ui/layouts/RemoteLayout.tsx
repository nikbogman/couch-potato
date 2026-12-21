import { useEffect, useEffectEvent, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Target } from "../../shared/types";
import { NowPlayingBar } from "../components/NowPlayingBar";
import { CastChip, WatchOnSheet } from "../components/WatchOn";
import type { RemoteCommand } from "../../shared/playback";
import { RemoteContext, type Remote, type Tv } from "../remote/RemoteContext";
import { InUseElsewhere, useKicked } from "../remote/Kicked";
import { connectSocket, type Socket } from "../remote/socket";
import { usePhonePlayback } from "../remote/usePhonePlayback";
import { agrees, GUESS_MS, guessFor, withGuess, type Guess, type Live } from "../remote/live";
import { fetchMe } from "../lib/account";
import styles from "./RemoteLayout.module.css";

const NOTICE_MS = 2500;
const NOW_PLAYING = "/remote/now-playing";
const CAST_KEY = "couch.castTo"; // the TV Play goes to, remembered on this phone
// A dropped socket (the phone woke, switched apps, lost signal for a moment) usually comes back within seconds. Until this
// long has passed, keep showing the TVs and what they play, so a blip doesn't look like casting stopped; reconnecting
// brings presence and fresh state that replace it.
const OFFLINE_GRACE_MS = 10_000;

// designs: Phone · Watch and cast. The Remote tab is gone: the mini player and the now-playing screen replace it.
const TABS = [
  { to: "/remote", label: "Home", end: true, icon: <path d="M4 11l8-7 8 7v9H4z" strokeLinejoin="round" /> },
  { to: "/remote/lists", label: "Lists", icon: <path d="M5 6h14M5 12h14M5 18h9" /> },
  { to: "/remote/search", label: "Explore", icon: <><circle cx="12" cy="12" r="8" /><path d="M15 9l-2 4-4 2 2-4z" /></> },
];

function TabBar() {
  return (
    <footer className={styles.tabbar}>
      <nav aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={styles.tab}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {t.icon}
            </svg>
            {t.label}
          </NavLink>
        ))}
      </nav>
    </footer>
  );
}

const chevron = (d: string) => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/** Phone shell for `/remote/*`: connects as a remote, plays on the phone or casts to the TV, and moves playback between them. */
export function RemoteLayout() {
  const [online, setOnline] = useState<string[]>([]); // ids of the open TVs
  const [socket, setSocket] = useState<Socket | null>(null);
  const [states, setStates] = useState<Record<string, Live>>({}); // what each TV is playing, and when that was heard
  const [guess, setGuess] = useState<Guess | null>(null); // what the last command to the playing TV should do, until it says so
  const offline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [chosen, setChosen] = useState(() => localStorage.getItem(CAST_KEY));
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const onNowPlaying = pathname === NOW_PLAYING;
  const home = TABS.some((t) => t.to === pathname.replace(/\/$/, "")); // tab roots have no Back
  const titlePage = /^\/remote\/(movie|tv)\//.test(pathname);
  const { onKicked, elsewhere } = useKicked("remote");
  const kicked = useEffectEvent(onKicked);
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { phone, stage } = usePhonePlayback(onNowPlaying);
  // A TV this phone hasn't heard of was just paired: fetch the names again.
  const learn = useEffectEvent((ids: string[]) => {
    if (me.data && ids.some((id) => !me.data.tvs.some((t) => String(t.id) === id))) void queryClient.invalidateQueries({ queryKey: ["me"] });
  });

  useEffect(() => {
    const s = connectSocket(
      (m) => {
        if (m.type === "presence") {
          setOnline(m.tvs);
          setStates((all) => Object.fromEntries(Object.entries(all).filter(([id]) => m.tvs.includes(id))));
          learn(m.tvs);
        } else if (m.type === "state") {
          const state = m.state;
          setStates(({ [m.tvId]: _, ...rest }) => (state ? { ...rest, [m.tvId]: { ...state, heardAt: Date.now() } } : rest));
          setGuess((g) => (g && (!state || agrees(state, g)) ? null : g));
        }
      },
      (open) => {
        clearTimeout(offline.current);
        if (!open)
          offline.current = setTimeout(() => {
            setOnline([]); // still can't hear about the TVs: stop claiming them
            setStates({});
          }, OFFLINE_GRACE_MS);
      },
      kicked,
    );
    setSocket(s);
    return () => {
      clearTimeout(offline.current);
      s.close();
    };
  }, []);

  // A guess the TV never confirmed (a lost command) gives way to what the TV says.
  useEffect(() => {
    if (!guess) return;
    const id = setTimeout(() => setGuess(null), GUESS_MS);
    return () => clearTimeout(id);
  }, [guess]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);

  const tvs: Tv[] = (me.data?.tvs ?? []).map((t) => ({ id: String(t.id), name: t.name, online: online.includes(String(t.id)), lastSeen: t.lastSeen }));
  const castTo = tvs.find((t) => t.id === chosen && t.online) ?? null;
  const playingId = castTo && states[castTo.id] ? castTo.id : Object.keys(states)[0];
  const nowPlaying = playingId ? withGuess(states[playingId]!, guess, Date.now()) : null;
  const playingTv = tvs.find((t) => t.id === playingId) ?? null;
  const command = (command: RemoteCommand) => {
    if (!playingId || !socket) return;
    socket.send({ type: "command", tvId: playingId, command });
    const g = nowPlaying && guessFor(nowPlaying, command, Date.now());
    if (g) setGuess(g);
  };
  /** Casts to `tv`. The room releases any other TV that's playing. */
  const send = (tv: Tv, target: Target, at?: number) => socket?.send({ type: "play", tvId: tv.id, target, ...(at !== undefined && { at }) });
  const choose = (id: string | null) => {
    setChosen(id);
    if (id) localStorage.setItem(CAST_KEY, id);
    else localStorage.removeItem(CAST_KEY);
  };

  // One place plays at a time. Starting on one side stops the other, after saving its position.
  const play = (target: Target) => {
    if (castTo) void phone.stop().then(() => send(castTo, target));
    else {
      if (nowPlaying) command({ cmd: "stop" });
      phone.start(target);
    }
    navigate(NOW_PLAYING);
  };
  // Moving keeps the position: the phone saves before the TV loads (it resumes from the saved row); the TV's last state starts the phone.
  const pick = (id: string | null) => {
    setSheet(false);
    const next = tvs.find((t) => t.id === id && t.online) ?? null;
    if (id && !next) return;
    const prev = castTo;
    choose(id);
    if (next) {
      if (phone.np) void phone.stop().then((at) => at && send(next, at.target, at.position)).then(() => setNotice(`Now on ${next.name}`));
      else if (nowPlaying && playingTv && playingTv.id !== next.id) {
        send(next, nowPlaying.target, nowPlaying.position);
        setNotice(`Moved from ${playingTv.name} to ${next.name}`);
      } else if (next.id !== prev?.id) setNotice(`Casting to ${next.name}`);
    } else if (nowPlaying) {
      command({ cmd: "stop" });
      phone.start(nowPlaying.target, nowPlaying.position);
      setNotice("Back on this phone");
    } else if (prev) setNotice(`Stopped casting to ${prev.name}`);
  };
  const stop = () => {
    command({ cmd: "stop" });
    setNotice(`Stopped on ${playingTv?.name ?? "TV"}`);
  };

  const remote: Remote = { tv: online.length > 0, tvs, castTo, play, pick, stop, openSheet: () => setSheet(true), nowPlaying, playingTv, command, phone };
  const minimise = () => (key === "default" ? navigate("/remote") : navigate(-1));

  return (
    <RemoteContext value={remote}>
      <div className={`remote ${styles.shell}`}>
        {onNowPlaying ? (
          <header className={`${styles.header} ${styles.split}`}>
            <button type="button" className={styles.back} aria-label="Minimise" onClick={minimise}>
              {chevron("M6 9l6 6 6-6")}
            </button>
            {phone.np && <span className={styles.where}>Playing on this phone</span>}
            <CastChip />
          </header>
        ) : (
          !home && (
            // Subpages only: tab roots start with their own title (designs: Phone · Lists, Explore).
            <header className={`${styles.header} ${titlePage ? styles.split : ""}`}>
              {/* Opened straight on a subpage (no history entry): Back goes home instead of leaving the app. */}
              <button type="button" className={styles.back} aria-label="Back" onClick={minimise}>
                {chevron("M15 5l-7 7 7 7")}
              </button>
              {titlePage && <CastChip />}
            </header>
          )
        )}
        <main>
          {stage}
          <Outlet />
        </main>
        {!onNowPlaying && <NowPlayingBar />}
        {!onNowPlaying && <TabBar />}
        {sheet && <WatchOnSheet onClose={() => setSheet(false)} />}
        {elsewhere && <InUseElsewhere />}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
      </div>
    </RemoteContext>
  );
}
