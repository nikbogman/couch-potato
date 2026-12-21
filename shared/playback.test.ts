import { expect, test } from "bun:test";
import { parseNowPlaying, parseRemoteCommand } from "./playback";
import { parseTarget } from "./protocol";

test("remote commands are validated and volume is clamped", () => {
  expect(parseRemoteCommand({ cmd: "seekTo", time: 12 })).toEqual({ cmd: "seekTo", time: 12 });
  expect(parseRemoteCommand({ cmd: "seekBy", delta: -30 })).toEqual({ cmd: "seekBy", delta: -30 });
  expect(parseRemoteCommand({ cmd: "setVolume", volume: 3 })).toEqual({ cmd: "setVolume", volume: 1 });
  expect(parseRemoteCommand({ cmd: "stop", junk: 1 })).toEqual({ cmd: "stop" });
  for (const bad of [null, {}, { cmd: "rm" }, { cmd: "seekTo" }, { cmd: "seekTo", time: -1 }, { cmd: "setMuted", muted: "yes" }, { cmd: "seekBy", delta: NaN }])
    expect(parseRemoteCommand(bad)).toBeNull();
});

const np = { target: { mediaType: "movie", id: 1 }, title: "T", episode: null, art: null, position: 1, duration: 2, playing: true, muted: false, volume: 0.5, player: "self", canNext: false, fullscreen: false, episodeName: null };

test("now-playing state: null is idle, malformed is undefined", () => {
  expect(parseNowPlaying(null, parseTarget)).toBeNull();
  expect(parseNowPlaying(np, parseTarget)).toEqual(np as never);
  expect(parseNowPlaying({ ...np, fullscreen: true }, parseTarget)?.fullscreen).toBe(true);
  const { fullscreen: _, ...older } = np;
  expect(parseNowPlaying(older, parseTarget)?.fullscreen).toBe(false);
  expect(parseNowPlaying({ ...np, player: 5 }, parseTarget)).toBeUndefined();
  expect(parseNowPlaying({ ...np, player: "x".repeat(41) }, parseTarget)).toBeUndefined();
  expect(parseNowPlaying({ ...np, position: "1" }, parseTarget)).toBeUndefined();
  expect(parseNowPlaying({ ...np, target: {} }, parseTarget)).toBeUndefined();
});

test("switchPlayer may name a player; without one (older phones, the pad) it cycles", () => {
  expect(parseRemoteCommand({ cmd: "switchPlayer", player: "p2" })).toEqual({ cmd: "switchPlayer", player: "p2" });
  expect(parseRemoteCommand({ cmd: "switchPlayer" })).toEqual({ cmd: "switchPlayer" });
  expect(parseRemoteCommand({ cmd: "switchPlayer", player: 3 })).toEqual({ cmd: "switchPlayer" });
});
