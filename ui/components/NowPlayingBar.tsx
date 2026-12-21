import { Link, useLocation } from "react-router";
import { backdropUrl } from "../lib/api";
import { useRemote } from "../remote/RemoteContext";
import { useLivePosition, type Live } from "../remote/live";
import { TvIcon } from "./WatchOn";
import styles from "./NowPlayingBar.module.css";

export const PLAY_ICON = <path d="M7 4.5v15l12-7.5z" />;
export const PAUSE_ICON = (
  <>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </>
);

/** The progress line under the mini player, moving with the video between the TV's reports. */
function Track({ np }: { np: Live }) {
  const position = useLivePosition(np);
  return (
    <div className={styles.track} aria-hidden="true">
      <div className={styles.fill} style={{ width: `${np.duration > 0 ? Math.min(100, (position / np.duration) * 100) : 0}%` }} />
    </div>
  );
}

/** Phone only (designs: Phone · Watch and cast, mini player): what plays and where, above the tabs. Tapping it opens the phone player or the remote. */
export function NowPlayingBar() {
  const remote = useRemote();
  const { pathname } = useLocation();
  if (!remote || pathname === "/remote/now-playing") return null;
  const onPhone = !!remote.phone.np;
  const np = remote.phone.np ?? remote.nowPlaying;
  if (!np) return null;
  const run = onPhone ? remote.phone.run : remote.command;
  const where = onPhone ? "On this phone" : `On ${remote.playingTv?.name ?? "TV"}`;
  const name = np.episode ? (np.episodeName ?? np.title) : np.title;
  return (
    <div className={styles.bar} data-now-playing>
      <div className={styles.row}>
        <Link to="/remote/now-playing" className={styles.open} aria-label={`${name}, ${where}. Open`}>
          {np.art ? <img className={styles.art} src={backdropUrl(np.art, "w300")} alt="" /> : <span className={styles.art} aria-hidden="true" />}
          <span className={styles.text}>
            <span className={styles.title}>{name}</span>
            <span className={onPhone ? styles.meta : `${styles.meta} ${styles.live}`}>
              {!onPhone && <TvIcon size={13} />}
              {where}
            </span>
          </span>
        </Link>
        <button type="button" className={styles.toggle} aria-label={np.playing ? "Pause" : "Play"} onClick={() => run({ cmd: np.playing ? "pause" : "play" })}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            {np.playing ? PAUSE_ICON : PLAY_ICON}
          </svg>
        </button>
      </div>
      <Track np={np} />
    </div>
  );
}
