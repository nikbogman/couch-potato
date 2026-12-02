import { expect, test } from "bun:test";
import { CLOSE, type ServerMessage } from "../../shared/protocol";
import { createRoom, type Sock } from "./room";

/** A fake hibernatable socket: records what the server sent and keeps its attachment like the platform does. */
function sock() {
  const sent: ServerMessage[] = [];
  let att: unknown = null;
  const s: Sock & { sent: ServerMessage[]; closed?: number } = {
    sent,
    send: (d) => void sent.push(JSON.parse(d)),
    close: (code) => void (s.closed = code),
    serializeAttachment: (v) => void (att = structuredClone(v)),
    deserializeAttachment: () => att,
  };
  return s;
}
const send = (room: ReturnType<typeof createRoom>, s: Sock, m: unknown) => room.message(s, JSON.stringify(m));
const state = { target: { mediaType: "movie" as const, id: 1 }, title: "T", episode: null, art: null, position: 5, duration: 100, playing: false, muted: false, volume: 1, player: "self" as const, canNext: false, fullscreen: false, episodeName: null };

test("a phone's play reaches the TV and presence follows the TV", () => {
  const all: Sock[] = [];
  const room = createRoom(() => all);
  const phone = sock(), tv = sock();
  all.push(phone, tv);
  room.open(phone, "remote");
  room.open(tv, "tv", "3");
  send(room, phone, { type: "play", tvId: "3", target: { mediaType: "movie", id: 7 } });
  expect(phone.sent).toEqual([{ type: "presence", tvs: [] }, { type: "presence", tvs: ["3"] }]);
  expect(tv.sent).toEqual([{ type: "remotes", count: 1 }, { type: "play", target: { mediaType: "movie", id: 7 } }]);
  room.close(tv);
  expect(phone.sent.at(-1)).toEqual({ type: "presence", tvs: [] });
});

test("garbage, oversize and binary messages are ignored", () => {
  const room = createRoom(() => []);
  const s = sock();
  room.open(s, "remote");
  room.message(s, "not json");
  room.message(s, new ArrayBuffer(4));
  room.message(s, JSON.stringify({ type: "play", tvId: "1", target: { mediaType: "movie", id: 1 }, pad: "x".repeat(5000) }));
  expect(s.sent).toEqual([{ type: "presence", tvs: [] }]); // only the hello from joining
});

test("the same TV's second socket closes its first, another TV's doesn't; kick closes by TV id", () => {
  const all: Sock[] = [];
  const room = createRoom(() => all);
  const a = sock(), b = sock(), other = sock(), phone = sock();
  all.push(a, b, other, phone);
  room.open(a, "tv", "1");
  room.open(other, "tv", "2");
  room.open(phone, "remote");
  room.open(b, "tv", "1");
  expect(a.closed).toBe(CLOSE.replaced);
  expect(other.closed).toBeUndefined();
  expect(a.deserializeAttachment()).toBeNull(); // a woken room won't take it for the TV
  room.kick("tv", CLOSE.signedOut, "1");
  expect(b.closed).toBe(CLOSE.signedOut);
  expect(phone.sent.at(-1)).toEqual({ type: "presence", tvs: ["2"] });
});

test("after hibernation a new room is rebuilt from the sockets: roles and cached state survive", () => {
  const all: Sock[] = [];
  const room = createRoom(() => all);
  const tv = sock(), phone = sock();
  all.push(tv, phone);
  room.open(tv, "tv", "4");
  send(room, tv, { type: "state", state });
  room.open(phone, "remote");

  // evicted: all in-memory state is gone, the sockets and their attachments remain
  const woken = createRoom(() => all);
  send(woken, phone, { type: "command", tvId: "4", command: { cmd: "play" } });
  expect(tv.sent.at(-1)).toEqual({ type: "command", command: { cmd: "play" } });

  const late = sock();
  all.push(late);
  woken.open(late, "remote");
  expect(phone.closed).toBe(CLOSE.replaced);
  expect(late.sent).toEqual([{ type: "presence", tvs: ["4"] }, { type: "state", tvId: "4", state }]);
  send(woken, tv, { type: "state", state: null });
  expect(late.sent.at(-1)).toEqual({ type: "state", tvId: "4", state: null });
});
