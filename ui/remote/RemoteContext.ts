import { createContext, useContext } from "react";
import type { Target } from "../../shared/types";
import type { RemoteCommand } from "../../shared/playback";
import type { Live } from "./live";
import type { PhonePlayback } from "./usePhonePlayback";

/** A paired TV as the phone sees it. */
export type Tv = { id: string; name: string; online: boolean; lastSeen: number | null };

/** Present only under `/remote`: where the phone plays (itself or a TV), the TVs, and what plays now. Null on a TV screen. */
export type Remote = {
  /** A TV is open. */
  tv: boolean;
  tvs: Tv[];
  /** The TV Play sends to, when one is picked and online; null plays on the phone. */
  castTo: Tv | null;
  /** Plays a title where `castTo` says. */
  play(target: Target): void;
  /** Picks where to watch (a TV's id, or null for this phone), moving whatever plays now. */
  pick(tvId: string | null): void;
  /** Stops `playingTv` and says so. */
  stop(): void;
  /** Opens the Watch on sheet. */
  openSheet(): void;
  /** What a TV is playing (the picked one first), or null when none is. Includes what a command just sent should have done. */
  nowPlaying: Live | null;
  /** The TV `nowPlaying` is on. */
  playingTv: Tv | null;
  /** A playback command for `playingTv`. */
  command(cmd: RemoteCommand): void;
  phone: PhonePlayback;
};

export const RemoteContext = createContext<Remote | null>(null);
export const useRemote = () => useContext(RemoteContext);

/** Route prefix for in-app links: the phone keeps to /remote/*, the TV to the root. */
export const useBase = () => (useRemote() ? "/remote" : "");
