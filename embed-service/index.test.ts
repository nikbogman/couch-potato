import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "movies-"));
mkdirSync(join(dir, "The Matrix (1999) [tmdbid-603]"));
writeFileSync(join(dir, "The Matrix (1999) [tmdbid-603]", "The Matrix (1999) [tmdbid-603].mp4"), "0123456789");
writeFileSync(join(dir, "Untagged.mp4"), "x");
writeFileSync(join(dir, "Notes [tmdbid-1].txt"), "x");
Object.assign(process.env, { MOVIES_DIR: dir, EMBED_SECRET: "s3cret", APP_ORIGIN: "https://couch.test" });
const { app, sign } = await import("./index");

const exp = Math.floor(Date.now() / 1000) + 60;
const q = async (id: string, e = exp) => `exp=${e}&sig=${await sign(id, e)}`;
const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });

test("lists only tagged videos", async () => {
  expect(await (await get("/api/movies")).json()).toEqual([{ id: "603", title: "The Matrix (1999)" }]);
});

test("embed and stream need a valid, unexpired signature", async () => {
  expect((await get(`/embed/603?${await q("603")}`)).status).toBe(200);
  expect((await get("/embed/603")).status).toBe(403);
  expect((await get(`/embed/603?${await q("604")}`)).status).toBe(403); // signed for another id
  expect((await get(`/stream/603?${await q("603", exp - 120)}`)).status).toBe(403); // expired
  expect((await get(`/stream/603?exp=${exp}&sig=${"0".repeat(64)}`)).status).toBe(403);
});

test("ids resolve only from the index", async () => {
  for (const id of ["..%2F..%2Fetc%2Fpasswd", "Untagged", "1"]) expect((await get(`/stream/${id}?${await q(decodeURIComponent(id))}`)).status).toBe(404);
});

test("ranges", async () => {
  const s = await q("603");
  const whole = await get(`/stream/603?${s}`);
  expect([whole.status, whole.headers.get("accept-ranges"), await whole.text()]).toEqual([200, "bytes", "0123456789"]);
  const part = await get(`/stream/603?${s}`, { range: "bytes=2-4" });
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, "bytes 2-4/10", "234"]);
  expect(await (await get(`/stream/603?${s}`, { range: "bytes=7-" })).text()).toBe("789");
  expect(await (await get(`/stream/603?${s}`, { range: "bytes=-3" })).text()).toBe("789");
  expect((await get(`/stream/603?${s}`, { range: "bytes=10-" })).status).toBe(416);
});

test("only the app may frame it", async () => {
  const res = await get(`/embed/603?${await q("603")}&t=90`);
  expect(res.headers.get("content-security-policy")).toBe("frame-ancestors https://couch.test");
  expect(res.headers.get("x-frame-options")).toBeNull();
  expect(await res.text()).toContain("#t=90");
});
