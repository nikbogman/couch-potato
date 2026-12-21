import { expect, test } from "bun:test";
import type { NowPlaying } from "../../shared/playback";
import { agrees, GUESS_MS, guessFor, positionAt, withGuess, type Live } from "./live";

const np: Live = { target: { mediaType: "movie", id: 1 }, title: "T", episode: null, art: null, position: 100, duration: 200, playing: true, muted: false, volume: 1, player: "p1", canNext: false, fullscreen: false, episodeName: null, heardAt: 0 };

test("the time runs on from the last report while playing, stops at the end, and holds while paused", () => {
  expect(positionAt(np, 2500)).toBe(102.5);
  expect(positionAt(np, 500_000)).toBe(200);
  expect(positionAt({ ...np, playing: false }, 2500)).toBe(100);
});

test("Pause shows at once, where the video is, until the TV says it paused", () => {
  const g = guessFor(np, { cmd: "pause" }, 3000)!;
  expect(g).toEqual({ playing: false, position: 103, sentAt: 3000 });
  const shown = withGuess(np, g, 3500);
  expect([shown.playing, positionAt(shown, 9000)]).toEqual([false, 103]);
  expect(agrees({ ...np, playing: true }, g)).toBe(false); // a report sent before the TV got the command
  expect(agrees({ ...np, playing: false, position: 103.4 } as NowPlaying, g)).toBe(true);
});

test("a seek jumps at once and plays on from there; a guess the TV never confirms runs out", () => {
  const g = guessFor(np, { cmd: "seekBy", delta: 10 }, 1000)!;
  expect(g.position).toBe(111);
  expect(positionAt(withGuess(np, g, 1000), 2000)).toBe(112);
  expect(withGuess(np, g, 1000 + GUESS_MS + 1)).toBe(np);
  expect(guessFor(np, { cmd: "fullscreen" }, 0)).toBeNull();
});
