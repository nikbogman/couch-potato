import { expect, test } from "bun:test";
import { forget, MAX_RECENT, parse, remember, type Recent } from "./recent";

const r = (id: number, kind: Recent["kind"] = "movie"): Recent => ({ kind, id, name: `T${id}` });

test("remember puts the newest first, moves a repeat to the front, and keeps at most MAX_RECENT", () => {
  expect(remember([r(1), r(2)], r(3))).toEqual([r(3), r(1), r(2)]);
  expect(remember([r(1), r(2), r(3)], r(2))).toEqual([r(2), r(1), r(3)]);
  // Same id, different kind: a different thing.
  expect(remember([r(1)], r(1, "tv"))).toEqual([r(1, "tv"), r(1)]);
  const full = Array.from({ length: MAX_RECENT }, (_, i) => r(i));
  expect(remember(full, r(99))).toHaveLength(MAX_RECENT);
  expect(remember(full, r(99))[0]).toEqual(r(99));
});

test("forget drops just that entry", () => {
  expect(forget([r(1), r(2), r(1, "person")], r(1))).toEqual([r(2), r(1, "person")]);
});

test("parse keeps well-formed entries and survives junk", () => {
  expect(parse(null)).toEqual([]);
  expect(parse("not json")).toEqual([]);
  expect(parse('{"a":1}')).toEqual([]);
  expect(parse(JSON.stringify([r(1), { kind: "song", id: 2, name: "x" }, { kind: "tv", id: "3", name: "y" }, r(4, "person")]))).toEqual([r(1), r(4, "person")]);
});
