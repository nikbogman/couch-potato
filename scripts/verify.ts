// Starts the app with made-up data for a check in a browser: `bun scripts/verify.ts`, Ctrl-C to stop.
// It builds its own database in .wrangler/verify from nothing each time. The one `bun run dev` uses is never touched.
// The account and the titles are described in docs/features/README.md.
import { rmSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { hashPassword } from "../server/auth/crypto";

const STATE = ".wrangler/verify";
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" };
const wrangler = (...args: string[]) => [process.execPath, "x", "wrangler", ...args, "--persist-to", STATE];

function run(...args: string[]) {
  const r = Bun.spawnSync(wrangler(...args), { env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode === 0) return;
  console.error(`wrangler ${args.slice(0, 3).join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
  process.exit(1);
}

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });

process.chdir(import.meta.dir + "/..");
rmSync(STATE, { recursive: true, force: true });
mkdirSync(STATE, { recursive: true });

const day = 86_400_000;
const now = Date.now();
type Title = [type: "movie" | "tv", id: number, title: string, year: string, poster: string, status: "to_watch" | "watched", favourite: 0 | 1];
const titles: Title[] = [
  ["movie", 603, "The Matrix", "1999", "/bV9qTVHTVf0gkW0j7p7M0ILD4pG.jpg", "watched", 1],
  ["movie", 13, "Forrest Gump", "1994", "/Cw4hIUIAmSYfK9QfaUW5igp9La.jpg", "watched", 0],
  ["movie", 27205, "Inception", "2010", "/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg", "to_watch", 0],
  ["tv", 1396, "Breaking Bad", "2008", "/anFx9aTOOYqgS3v7x3R84Kz67ly.jpg", "to_watch", 0],
];
const sql = [
  `insert into users (id, name, password_hash, owner, created_at) values (1, 'tester', '${await hashPassword("sofa-1234")}', 1, ${now});`,
  ...titles.map(
    ([type, id, title, year, poster, status, favourite], i) =>
      `insert into collection (user_id, media_type, tmdb_id, title, year, poster_path, status, added_at, watched_at, favourite)
       values (1, '${type}', ${id}, '${title}', '${year}', '${poster}', '${status}', ${now - (i + 1) * day}, ${status === "watched" ? now - (i + 1) * day : "null"}, ${favourite});`,
  ),
  // Halfway through a film, and through the second episode of a series.
  `insert into progress (user_id, media_type, tmdb_id, season, episode, position, duration, updated_at) values
     (1, 'movie', 27205, null, null, 4000, 8880, ${now - day}),
     (1, 'tv', 1396, 1, 2, 1200, 2880, ${now - 2 * day});`,
].join("\n");
writeFileSync(`${STATE}/seed.sql`, sql);

run("d1", "migrations", "apply", "couch-potato", "--local");
run("d1", "execute", "couch-potato", "--local", "--file", `${STATE}/seed.sql`);

const url = `http://127.0.0.1:${await freePort()}`;
// `wrangler dev` builds the UI first (wrangler.jsonc).
const dev = Bun.spawn(wrangler("dev", "--ip", "127.0.0.1", "--port", new URL(url).port, "--inspector-port", String(await freePort())), {
  env,
  stdio: ["ignore", "inherit", "inherit"],
});
dev.exited.then((code) => process.exit(code || 1));
for (;;) {
  const ok = await fetch(`${url}/login`).then((r) => r.ok, () => false);
  if (ok) break;
  await Bun.sleep(300);
}
console.log(`\nready ${url}`);
