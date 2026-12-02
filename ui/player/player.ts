// What every player is behind: the app only talks to this shape. Separate from the list (adapters.ts) so local players can import it.
import type { PlayerId, Target } from "../../shared/types";
import { clamp01, type PlaybackCommand } from "../../shared/playback";
import type { PlayerEvent } from "./playerEvent";

/** What `command` needs to know about the player: where it is, and whether it is playing. */
export type PlaybackNow = { position: number; duration: number; playing: boolean };

export type PlayerAdapter = {
  id: PlayerId;
  /** Shown as "Player <label>". The list numbers players without one by position. */
  label?: string;
  url(target: Target, startAt: number): string;
  /** A `message` event's origin and data to shared events. `current` is what is being tracked; `first` is true until the first valid event arrives. */
  parse(origin: string, data: unknown, current: Target, first: boolean): PlayerEvent[];
  /** The player's postMessage payload for a command. Absolute (never a toggle), so delivering it twice is harmless. */
  command(cmd: PlaybackCommand, now: PlaybackNow): object;
  /** Where playback starts, if no player says otherwise the first in the list. */
  preferred?: boolean;
  /** The player to switch to when this one says nothing for FALLBACK_AFTER_MS after loading. */
  fallback?: PlayerId;
};

const seekTime = (cmd: PlaybackCommand, now: PlaybackNow) => {
  const to = cmd.cmd === "seekTo" ? cmd.time : cmd.cmd === "seekBy" ? now.position + cmd.delta : 0;
  // Whole seconds, so every player gets an integer.
  return Math.round(Math.max(0, now.duration > 0 ? Math.min(to, now.duration) : to));
};

/** The `{action}` command dialect. */
export const actionCommand = (cmd: PlaybackCommand, now: PlaybackNow): object => {
  switch (cmd.cmd) {
    case "seekTo": case "seekBy": return { action: "seek", time: seekTime(cmd, now) };
    case "setVolume": return { action: "setVolume", volume: clamp01(cmd.volume) };
    case "setMuted": return { action: cmd.muted ? "mute" : "unmute" };
    case "togglePlay": return { action: now.playing ? "pause" : "play" };
    default: return { action: cmd.cmd };
  }
};
