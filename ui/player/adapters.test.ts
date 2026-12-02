import { expect, test } from "bun:test";
import type { Target } from "../../shared/types";
import { adapter, createSilenceWatch, cyclePlayer, DEFAULT_PLAYER, mmss, PLAYER_IDS, PLAYERS, playerFromParam, resumePoint, SELF_TAG } from "./adapters";

const movie: Target = { mediaType: "movie", id: 603 };
const ep: Target = { mediaType: "tv", id: 1396, season: 1, episode: 2 };

test("silence watch fires once after the timeout when nothing is heard", () => {
  const { timers, advance } = fakeTimers();
  let fired = 0;
  createSilenceWatch(15_000, () => fired++, timers);
  advance(14_999);
  expect(fired).toBe(0);
  advance(1);
  expect(fired).toBe(1);
  advance(60_000);
  expect(fired).toBe(1);
});

test("silence watch stays quiet once an event is heard, or after cancel", () => {
  const { timers, advance } = fakeTimers();
  let fired = 0;
  const w = createSilenceWatch(15_000, () => fired++, timers);
  advance(5000);
  w.heard();
  advance(60_000);
  const w2 = createSilenceWatch(15_000, () => fired++, timers);
  w2.cancel();
  advance(60_000);
  expect(fired).toBe(0);
});

test("mm:ss and h:mm:ss", () => {
  expect(mmss(0)).toBe("0:00");
  expect(mmss(75.9)).toBe("1:15");
  expect(mmss(3725)).toBe("1:02:05");
});

test("resume point: the player's own position wins, else our loaded start only for the same title", () => {
  const loaded = { target: ep, startAt: 300 };
  expect(resumePoint({ target: ep, position: 42 }, loaded)).toEqual({ target: ep, startAt: 42 });
  expect(resumePoint({ target: ep, position: 0 }, loaded)).toEqual({ target: ep, startAt: 300 });
  const next: Target = { ...ep, episode: 3 };
  expect(resumePoint({ target: next, position: 0 }, loaded)).toEqual({ target: next, startAt: 0 });
  expect(resumePoint(null, loaded)).toEqual({ target: ep, startAt: 300 });
});

function fakeTimers() {
  let now = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  return {
    timers: {
      set: (fn: () => void, ms: number) => {
        pending.set(next, { at: now + ms, fn });
        return next++;
      },
      clear: (h: unknown) => void pending.delete(h as number),
    },
    advance(ms: number) {
      now += ms;
      for (const [h, t] of [...pending]) if (t.at <= now) (pending.delete(h), t.fn());
    },
  };
}

const now = { position: 100, duration: 1000, playing: true };

test("commands use { action }; togglePlay becomes an explicit play or pause", () => {
  const self = adapter("self");
  const c = (cmd: Parameters<typeof self.command>[0]) => self.command(cmd, now);
  expect(c({ cmd: "play" })).toEqual({ action: "play" });
  expect(c({ cmd: "pause" })).toEqual({ action: "pause" });
  expect(c({ cmd: "togglePlay" })).toEqual({ action: "pause" });
  expect(self.command({ cmd: "togglePlay" }, { ...now, playing: false })).toEqual({ action: "play" });
  expect(c({ cmd: "getStatus" })).toEqual({ action: "getStatus" });
  expect(c({ cmd: "seekTo", time: 42 })).toEqual({ action: "seek", time: 42 });
  expect(c({ cmd: "seekBy", delta: 30 })).toEqual({ action: "seek", time: 130 });
  expect(c({ cmd: "seekBy", delta: -300 })).toEqual({ action: "seek", time: 0 });
  expect(c({ cmd: "seekBy", delta: 5000 })).toEqual({ action: "seek", time: 1000 });
  expect(c({ cmd: "setVolume", volume: 1.5 })).toEqual({ action: "setVolume", volume: 1 });
  expect(c({ cmd: "setMuted", muted: true })).toEqual({ action: "mute" });
  expect(c({ cmd: "setMuted", muted: false })).toEqual({ action: "unmute" });
});

test("without local players only the self-hosted one is there; unknown ids fall back to it", () => {
  expect(PLAYER_IDS).toEqual(["self"]);
  expect(PLAYERS[0]!.label).toBe("1");
  expect(DEFAULT_PLAYER).toBe("self");
  expect(cyclePlayer("self")).toBe("self");
  expect(playerFromParam("old-id")).toBe("self");
  expect(playerFromParam(null)).toBe("self");
  expect(adapter("gone").id).toBe("self");
});

test("the self-hosted player loads through the Worker's /play and hears only its own tag", () => {
  expect(adapter("self").url(movie, 90.7)).toBe("/play/movie/603?t=90");
  expect(adapter("self").url(movie, 0)).toBe("/play/movie/603");
  const e = { source: SELF_TAG, event: "timeupdate", currentTime: 5, duration: 100 };
  expect(adapter("self").parse("https://embed.test", e, movie, false)).toEqual([{ kind: "timeupdate", currentTime: 5, duration: 100 }]);
  expect(adapter("self").parse("https://embed.test", { ...e, source: "other-player" }, movie, false)).toEqual([]);
});
