import { expect, test } from "bun:test";
import { CLOSE, type ServerMessage } from "../../shared/protocol";
import { createRelay, type Client } from "./relay";

/** `got` leaves out the phone count the TV is sent; `counts` collects it. `closed` is the close code, if closed. */
const peer = () => {
  const p: Client & { got: ServerMessage[]; counts: number[]; closed?: number } = {
    got: [],
    counts: [],
    send: (m) => void (m.type === "remotes" ? p.counts.push(m.count) : p.got.push(m)),
    close: (code) => void (p.closed = code),
  };
  return p;
};
const movie = { mediaType: "movie", id: 550 } as const;
const state = (title: string, position = 5, target: object = movie) =>
  ({ target, title, episode: null, art: null, position, duration: 100, playing: true, muted: false, volume: 1, player: "self", canNext: false, fullscreen: false, episodeName: null }) as never;

function setup() {
  const relay = createRelay();
  const tv = (id = "1") => {
    const p = peer();
    relay.join(p, "tv", id);
    return p;
  };
  const remote = () => {
    const p = peer();
    relay.join(p, "remote");
    return p;
  };
  return { relay, tv, remote };
}

test("the phone casts and commands the TV it names, and only that one", () => {
  const { relay, tv, remote } = setup();
  const a = tv("1"), b = tv("2");
  const phone = remote();
  relay.receive(phone, { type: "play", tvId: "2", target: movie, at: 42 });
  relay.receive(phone, { type: "command", tvId: "2", command: { cmd: "pause" } });
  expect(b.got).toEqual([{ type: "sync" }, { type: "play", target: movie, at: 42 }, { type: "command", command: { cmd: "pause" } }]);
  expect(a.got).toEqual([{ type: "sync" }]);
});

test("casting to B while A plays releases A, and B starts where A was", () => {
  const { relay, tv, remote } = setup();
  const a = tv("1"), b = tv("2");
  const phone = remote();
  relay.receive(a, { type: "state", state: state("A", 1308) });
  relay.receive(phone, { type: "play", tvId: "2", target: { mediaType: "movie", id: "550" } as never });
  expect(a.got.at(-1)).toEqual({ type: "release" });
  expect(b.got.at(-1)).toEqual({ type: "play", target: { mediaType: "movie", id: "550" }, at: 1308 });
  expect(phone.got.at(-1)).toEqual({ type: "state", tvId: "1", state: null }); // A is idle at once, not when it gets round to saying so
  // A different title starts where it was saved, not at A's position
  relay.receive(b, { type: "state", state: state("B", 30) });
  relay.receive(phone, { type: "play", tvId: "1", target: { mediaType: "movie", id: 603 } });
  expect(a.got.at(-1)).toEqual({ type: "play", target: { mediaType: "movie", id: 603 } });
  expect(b.got.at(-1)).toEqual({ type: "release" });
});

test("a TV's state reaches the phone tagged with its id", () => {
  const { relay, tv, remote } = setup();
  tv("1");
  const b = tv("2");
  const phone = remote();
  relay.receive(b, { type: "state", state: state("B") });
  expect(phone.got.at(-1)).toEqual({ type: "state", tvId: "2", state: state("B") });
});

test("the same TV connecting again replaces its old socket; other TVs are untouched", () => {
  const { relay, tv, remote } = setup();
  const old = tv("1"), other = tv("2");
  const phone = remote();
  relay.receive(old, { type: "state", state: state("A") });
  const fresh = tv("1");
  expect(old.closed).toBe(CLOSE.replaced);
  expect(other.closed).toBeUndefined();
  expect(phone.got.slice(-2)).toEqual([{ type: "state", tvId: "1", state: null }, { type: "presence", tvs: ["1", "2"] }]);
  relay.receive(phone, { type: "play", tvId: "1", target: movie });
  expect(fresh.got).toEqual([{ type: "play", target: movie }]);
  relay.leave(old); // its close arrives later: changes nothing
  expect(phone.got.at(-1)).toEqual({ type: "presence", tvs: ["1", "2"] });
});

test("a new phone replaces the old one", () => {
  const { relay, tv, remote } = setup();
  const t = tv();
  const old = remote();
  const fresh = remote();
  expect(old.closed).toBe(CLOSE.replaced);
  relay.receive(old, { type: "play", tvId: "1", target: movie });
  expect(t.got).toEqual([{ type: "sync" }, { type: "sync" }]);
  relay.receive(t, { type: "state", state: state("A") });
  expect(fresh.got.at(-1)).toEqual({ type: "state", tvId: "1", state: state("A") });
  expect(t.counts).toEqual([0, 1, 1]);
});

test("play to a TV that isn't open is dropped and the phone gets the real list", () => {
  const { relay, tv, remote } = setup();
  tv("1");
  const phone = remote();
  relay.receive(phone, { type: "play", tvId: "9", target: movie });
  expect(phone.got).toEqual([
    { type: "presence", tvs: ["1"] },
    { type: "presence", tvs: ["1"] },
  ]);
});

test("the phone sees which TVs are open as they come and go", () => {
  const { relay, tv, remote } = setup();
  const phone = remote();
  const a = tv("1");
  tv("2");
  relay.leave(a);
  expect(phone.got).toEqual([{ type: "presence", tvs: [] }, { type: "presence", tvs: ["1"] }, { type: "presence", tvs: ["1", "2"] }, { type: "presence", tvs: ["2"] }]);
});

test("a TV cannot cast and a phone cannot report state; strangers and TVs without an id are ignored", () => {
  const { relay, tv, remote } = setup();
  const t = tv();
  const phone = remote();
  const stranger = peer();
  relay.join(peer(), "tv"); // no id: no slot
  relay.receive(t, { type: "play", tvId: "1", target: movie });
  relay.receive(stranger, { type: "play", tvId: "1", target: movie });
  relay.receive(phone, { type: "state", state: state("fake") });
  expect(t.got).toEqual([{ type: "sync" }]);
  expect(phone.got).toEqual([{ type: "presence", tvs: ["1"] }]);
});

test("a joining phone gets each playing TV's state and every TV is asked to sync; a leaving TV clears its state", () => {
  const { relay, tv, remote } = setup();
  const a = tv("1"), b = tv("2");
  relay.receive(b, { type: "state", state: state("B") });
  const phone = remote();
  expect(phone.got).toEqual([{ type: "presence", tvs: ["1", "2"] }, { type: "state", tvId: "2", state: state("B") }]);
  expect(a.got).toEqual([{ type: "sync" }]);
  expect(b.got).toEqual([{ type: "sync" }]);
  relay.leave(b);
  expect(phone.got.slice(-2)).toEqual([{ type: "state", tvId: "2", state: null }, { type: "presence", tvs: ["1"] }]);
  expect(relay.dump(b)).toBeUndefined();
});

test("every TV is told whether the phone is connected", () => {
  const { relay, tv, remote } = setup();
  const a = tv("1"), b = tv("2");
  const phone = remote();
  relay.leave(phone);
  expect(a.counts).toEqual([0, 1, 0]);
  expect(b.counts).toEqual([0, 1, 0]);
});

test("kick closes one TV by id, or the phone, and frees the slot", () => {
  const { relay, tv, remote } = setup();
  const a = tv("1"), b = tv("2");
  const phone = remote();
  relay.kick("tv", CLOSE.signedOut, "1");
  expect(a.closed).toBe(CLOSE.signedOut);
  expect(b.closed).toBeUndefined();
  expect(phone.got.at(-1)).toEqual({ type: "presence", tvs: ["2"] });
  relay.kick("tv", CLOSE.signedOut, "1"); // nobody there: nothing happens
  relay.kick("remote", CLOSE.replaced);
  expect(phone.closed).toBe(CLOSE.replaced);
});
