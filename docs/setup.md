# Setup

These notes are mainly for me. Setup needs [Bun](https://bun.sh), a Cloudflare account and a [TMDB API key](https://www.themoviedb.org/settings/api).

## Run locally

```sh
bun install
cp .dev.vars.example .dev.vars   # add the TMDB key
bun run build
npx wrangler d1 migrations apply couch-potato --local
bun scripts/owner.ts <name>      # creates the owner account
bun run dev                      # also reachable from a phone on the same network
```

Run the checks with `bun test` and `bun run typecheck`.

## Add a player

The included player needs [`embed-service/`](../embed-service/README.md) running, with `EMBED_BASE` and `EMBED_SECRET` set in `.dev.vars`.

To use another one, copy [`personal.local.example.ts`](../ui/player/personal.local.example.ts) to a `*.local.ts` file in the same folder and build again. [Players](architecture.md#players) explains how they work.

## Deploy

```sh
npx wrangler d1 migrations apply couch-potato --remote
bun scripts/owner.ts <name> --remote   # first time, or to reset the password
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put EMBED_BASE     # only for the included player
npx wrangler secret put EMBED_SECRET   # only for the included player
bun run deploy                         # builds first
```

Deploys run from my machine, because local players aren't in the repo.
