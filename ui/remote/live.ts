// What the phone shows of a TV's playback between the TV's reports (about one a second, plus one per event), so pressing
// Pause or seeking shows at once and the time runs smoothly, instead of waiting a round trip and stepping once a second.
import { useEffect, useState } from "react";
import type { NowPlaying, RemoteCommand } from "../../shared/playback";

/** A TV's state as last heard, and when (Date.now()): its position was right at `heardAt`. */
export type Live = NowPlaying & { heardAt?: number };

/** What a command the phone just sent should do, shown until the TV's state agrees or GUESS_MS passes. */
export type Guess = { playing?: boolean; position?: number; sentAt: number };

/** Long enough for a round trip through the relay on a slow phone network; short enough that a lost command doesn't stick. */
export const GUESS_MS = 4000;
/** How close a reported position must be to a guessed seek to count as agreeing (a second of play, plus some slack). */
const NEAR_S = 2.5;

/** Where the video is at `now`: the last heard position, plus the time since if it's playing (never past the end). */
export function positionAt(np: Live, now: number): number {
  if (!np.playing || np.heardAt === undefined) return np.position;
  const p = np.position + Math.max(0, now - np.heardAt) / 1000;
  return np.duration > 0 ? Math.min(p, np.duration) : p;
}

/** The guess for a command, or null for commands that show for themselves (switch, next, stop, full screen, volume). */
export function guessFor(np: Live, cmd: RemoteCommand, now: number): Guess | null {
  const at = positionAt(np, now);
  if (cmd.cmd === "play" || cmd.cmd === "pause" || cmd.cmd === "togglePlay") {
    const playing = cmd.cmd === "togglePlay" ? !np.playing : cmd.cmd === "play";
    return { playing, position: at, sentAt: now };
  }
  if (cmd.cmd === "seekTo") return { position: cmd.time, sentAt: now };
  if (cmd.cmd === "seekBy") return { position: Math.max(0, at + cmd.delta), sentAt: now };
  return null;
}

/** The TV's state now says what the guess did: the guess can go. */
export function agrees(np: NowPlaying, g: Guess): boolean {
  return (g.playing === undefined || np.playing === g.playing) && (g.position === undefined || Math.abs(np.position - g.position) < NEAR_S);
}

/** The heard state with a live guess laid over it. */
export function withGuess(np: Live, g: Guess | null, now: number): Live {
  if (!g || now - g.sentAt > GUESS_MS) return np;
  return {
    ...np,
    ...(g.playing !== undefined && { playing: g.playing }),
    ...(g.position !== undefined && { position: g.position, heardAt: g.sentAt }),
  };
}

/** The position to draw, ticking while it plays. Only the parts that show the time use it, so nothing else re-renders. */
export function useLivePosition(np: Live | null): number {
  const [now, setNow] = useState(Date.now);
  const ticking = !!np?.playing && np.heardAt !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [ticking]);
  return np ? positionAt(np, ticking ? Math.max(now, Date.now()) : now) : 0;
}
