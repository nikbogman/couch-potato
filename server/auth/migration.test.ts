import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createCollection } from "../collection/store";
import { createProgressStore, type D1Like } from "../progress/store";
import { createAccounts } from "./accounts";
import { hashPassword, sha256 } from "./crypto";

const migration = (f: string) => readFileSync(new URL(`../../migrations/${f}`, import.meta.url), "utf8");
const d1 = (db: Database): D1Like => ({
  prepare: (sql) => ({
    bind: (...v) => ({
      first: async <T>() => db.query(sql).get(...(v as never[])) as T | null,
      all: async <T>() => ({ results: db.query(sql).all(...(v as never[])) as T[] }),
      run: async () => ({ meta: { changes: db.query(sql).run(...(v as never[])).changes } }),
    }),
  }),
});

test("the single-user lists and progress from before accounts become the owner's (user 1)", async () => {
  const db = new Database(":memory:");
  db.run(migration("0001_progress.sql"));
  db.run(migration("0002_collection.sql"));
  db.run("insert into collection (media_type, tmdb_id, title, status, added_at, watched_at, favourite) values ('movie', 550, 'Fight Club', 'watched', 1, 2, 1)");
  db.run("insert into progress (media_type, tmdb_id, season, episode, position, duration, updated_at) values ('tv', 95396, 2, 4, 1308, 3180, 3)");

  db.run(migration("0003_accounts.sql"));
  // what scripts/owner.ts runs
  db.query("insert into users (id, name, password_hash, owner, created_at) values (1, 'Nik', ?1, 1, 4) on conflict (id) do update set name = excluded.name, password_hash = excluded.password_hash, owner = 1, phone_session = null")
    .run(await hashPassword("test pass 123"));

  const lists = createCollection(d1(db), 1, async () => null);
  expect(await lists.list("favourites")).toMatchObject({ total: 1, items: [{ id: 550, title: "Fight Club", favourite: true }] });
  const progress = createProgressStore(d1(db), 1);
  expect(await progress.latest(95396)).toMatchObject({ season: 2, episode: 4, position: 1308 });
  expect((await createCollection(d1(db), 2, async () => null).list("favourites")).total).toBe(0); // nobody else sees it
});

test("the account's one TV moves to the tvs table and stays signed in; the phone too", async () => {
  const db = new Database(":memory:");
  for (const f of ["0001_progress.sql", "0002_collection.sql", "0003_accounts.sql"]) db.run(migration(f));
  const tvToken = "a".repeat(64), phoneToken = "b".repeat(64);
  db.query("insert into users (id, name, password_hash, owner, tv_session, phone_session, paired_at, created_at) values (1, 'Nik', 'x', 1, ?1, ?2, 50, 4)").run(await sha256(tvToken), await sha256(phoneToken));
  db.query("insert into users (id, name, password_hash, created_at) values (2, 'Ana', 'x', 5)").run(); // no TV

  db.run(migration("0004_tvs.sql"));
  const accounts = createAccounts(d1(db), () => 100);
  expect(await accounts.session(`1.${tvToken}`)).toEqual({ id: 1, name: "Nik", owner: true, role: "tv", tv: { id: 1, name: "TV", pairedAt: 50 } });
  expect(await accounts.session(`1.${phoneToken}`)).toMatchObject({ role: "remote" });
  expect(await accounts.tvs(1)).toEqual([{ id: 1, name: "TV", pairedAt: 50, lastSeen: 50 }]);
  expect(await accounts.tvs(2)).toEqual([]);
});
