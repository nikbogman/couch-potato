import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { playRedirect, signEmbed } from "./embed";

const env = { EMBED_BASE: "https://embed.test/", EMBED_SECRET: "s3cret" };

test("signs like embed-service: HMAC-SHA256(secret, id + exp), hex", async () => {
  expect(await signEmbed("s3cret", "603", 1700000000)).toBe(createHmac("sha256", "s3cret").update("6031700000000").digest("hex"));
});

test("sends a film on to a signed, expiring embed link", async () => {
  const res = await playRedirect(env, "movie", "603", "90.7", 1_000_000_000_000);
  const exp = 1_000_000_000 + 6 * 3600;
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe(`https://embed.test/embed/603?exp=${exp}&sig=${await signEmbed("s3cret", "603", exp)}&t=90`);
});

test("refuses what it can't play", async () => {
  expect((await playRedirect({}, "movie", "603", undefined)).status).toBe(503);
  expect((await playRedirect(env, "tv", "1396", undefined)).status).toBe(404);
  expect((await playRedirect(env, "movie", "../x", undefined)).status).toBe(404);
});
