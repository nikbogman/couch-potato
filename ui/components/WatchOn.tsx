// designs: Phone · Watch and cast. Where the phone plays: the Cast chip, the "Watch on" row under Play, and the Watch on sheet.
import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { seen, unpairTv } from "../lib/account";
import { useRemote, type Tv } from "../remote/RemoteContext";
import styles from "./WatchOn.module.css";

export const CastIcon = ({ size = 18 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4M2 20h.01" />
  </svg>
);

export const TvIcon = ({ size = 20 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="13" rx="2" />
    <path d="M8 21h8M12 17v4" />
  </svg>
);

export const PhoneIcon = ({ size = 20 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="7" y="2" width="10" height="20" rx="2" />
    <path d="M11 18h2" />
  </svg>
);

const Check = () => (
  <svg role="img" aria-label="Selected" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

/** Grey "Cast" while playing on the phone, green with the TV's name while casting. Opens the sheet. */
export function CastChip() {
  const remote = useRemote();
  if (!remote) return null;
  const { castTo, tvs } = remote;
  const online = tvs.filter((t) => t.online).length;
  return (
    <button
      type="button"
      className={castTo ? `${styles.chip} ${styles.casting}` : styles.chip}
      aria-label={castTo ? `Casting to ${castTo.name}, change` : `Cast to a TV, ${online} online`}
      onClick={remote.openSheet}
    >
      <CastIcon />
      <span>{castTo ? castTo.name : "Cast"}</span>
    </button>
  );
}

/** Under a title page's Play: where it will play. Opens the sheet. */
export function WatchOnRow() {
  const remote = useRemote();
  if (!remote) return null;
  return (
    <button type="button" className={styles.row} onClick={remote.openSheet}>
      Watch on <strong>{remote.castTo?.name ?? "this phone"}</strong>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>
  );
}

const status = (t: Tv, selected: boolean, elsewhere: boolean, playing: boolean) =>
  selected ? (playing ? "Casting now" : "Selected · plays here") : !t.online ? (t.lastSeen ? `Off · seen ${seen(t.lastSeen)}` : "Off") : elsewhere ? "Move here" : "Ready";

/** This phone, then the TVs (offline ones disabled), the one-at-a-time line and Pair a TV. */
export function WatchOnSheet({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const remote = useRemote();
  useEffect(() => dialog.current?.showModal(), []);
  if (!remote) return null;
  const { castTo, tvs, pick, phone, nowPlaying, playingTv } = remote;
  const online = tvs.filter((t) => t.online).length;
  return (
    <dialog ref={dialog} className={styles.sheet} aria-labelledby="watch-on" onClose={onClose} onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}>
      <div className={styles.grip} aria-hidden="true" />
      <div className={styles.head}>
        <h2 id="watch-on">Watch on</h2>
        {tvs.length > 0 && (
          <span>
            {online} of {tvs.length} TV{tvs.length === 1 ? "" : "s"} online
          </span>
        )}
      </div>
      <button type="button" className={styles.device} aria-current={!castTo || undefined} onClick={() => pick(null)}>
        <span className={styles.tile}>
          <PhoneIcon />
        </span>
        <span className={styles.text}>
          <span className={styles.name}>This phone</span>
          <span className={styles.sub}>{castTo ? "Watch here instead" : phone.np ? "Playing here" : "Plays here"}</span>
        </span>
        {!castTo && <Check />}
      </button>
      {tvs.length > 0 && <span className={styles.label}>Your TVs</span>}
      {tvs.map((t) => {
        const selected = t.id === castTo?.id;
        const sub = status(t, selected, !!(castTo || phone.np || nowPlaying), playingTv?.id === t.id);
        // An offline TV can't be picked, but it can be unpaired (a TV that's gone for good never comes online to do it itself).
        if (!t.online) return <OfflineTv key={t.id} tv={t} sub={sub} />;
        return (
          <button key={t.id} type="button" className={styles.device} aria-current={selected || undefined} onClick={() => pick(t.id)}>
            <span className={styles.tile}>
              <TvIcon />
              <span className={`${styles.dot} ${styles.on}`} />
            </span>
            <span className={styles.text}>
              <span className={styles.name}>{t.name}</span>
              <span className={selected ? `${styles.sub} ${styles.live}` : styles.sub}>{sub}</span>
            </span>
            {selected && <Check />}
          </button>
        );
      })}
      <p className={styles.note}>One TV at a time. Picking another moves what&rsquo;s playing there.</p>
      <Link to="/remote/pair" className={styles.pair} onClick={() => dialog.current?.close()}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Pair a TV
      </Link>
    </dialog>
  );
}

function OfflineTv({ tv, sub }: { tv: Tv; sub: string }) {
  const queryClient = useQueryClient();
  const unpair = useMutation({ mutationFn: () => unpairTv(Number(tv.id)), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }) });
  return (
    <div className={`${styles.device} ${styles.off}`}>
      <span className={styles.tile}>
        <TvIcon />
        <span className={styles.dot} />
      </span>
      <span className={styles.text}>
        <span className={styles.name}>{tv.name}</span>
        <span className={styles.sub}>{unpair.error ? unpair.error.message : sub}</span>
      </span>
      <button
        type="button"
        className={styles.unpair}
        disabled={unpair.isPending}
        onClick={() => confirm(`Unpair ${tv.name}? It signs out and shows a pairing code. Your lists are kept.`) && unpair.mutate()}
      >
        Unpair
      </button>
    </div>
  );
}
