# Architecture

couch potato runs on Cloudflare's free tier, with one Worker, one D1 database and one Durable Object class.

![The TV and phone talk to one Cloudflare Worker, which uses D1, a Durable Object and TMDB. The included player streams from a home server.](architecture.svg)

In this document, "TV" means any big screen running the app. Mine is a PC and a monitor.

## The Worker

One [Hono](https://hono.dev) app in [`server/handler.ts`](../server/handler.ts) handles every request. It checks the session first, so only the sign-in pages, icons and manifests are public.

| Path | What it does |
|---|---|
| `/login`, `/pair`, `/join` | Sign-in, TV pairing and invites, open without a session |
| `/ws` | Connects a TV or phone to its account's relay |
| `/api/collection` | Reads and changes lists |
| `/api/*` | Proxies TMDB and saves watch progress, so the TMDB key stays on the server |
| `/play/movie/:id` | Redirects to the included player with a signed link that lasts six hours |
| Everything else | Serves the React app |

The handler doesn't import anything from Cloudflare, so `bun test` can run it with fake bindings.

## Accounts and pairing

Each account has one phone and any number of TVs. New accounts need an invite link from the owner.

- **Phones** sign in with a name and password. Signing in on a new phone signs the old one out.
- **TVs** show a QR code and a six-character code that expire after five minutes. The phone scans or types it, names the TV and approves.

The cookie holds a random token and the database keeps only its hash. Each TV has its own token, so unpairing one leaves the others signed in. Passwords are hashed with PBKDF2, and sign-in, pairing and invites are rate limited per IP.

## The relay

Each account has its own Durable Object, which passes WebSocket messages between the phone and the TVs. It hibernates when nothing is being sent.

| From | Message | Effect |
|---|---|---|
| Phone | `play` | Opens a title on the chosen TV |
| Phone | `command` | Plays, pauses, seeks, stops or changes episode or player |
| TV | `state` | Tells the phone what is playing |
| Relay | `presence` | Tells the phone which TVs are open |
| Relay | `remotes` | Tells a TV whether the phone is connected |
| Relay | `sync` | Asks a TV for fresh state when the phone joins |
| Relay | `release` | Tells a TV to save its progress and go home, because another one took over |

Only one TV plays at a time. Message types live in [`shared/protocol.ts`](../shared/protocol.ts), and both sides validate what they receive.

## The database

| Table | Holds |
|---|---|
| `users`, `tvs` | Accounts and their signed-in devices |
| `invites`, `pairings` | Short-lived links and codes |
| `collection` | One row per film or series on a list |
| `progress` | Position and duration per film or episode |

The schema enforces the list rules. A title is watched only if it has a watched date, and only watched titles can be favourites. Titles and posters are copied from TMDB, so lists load without calling it.

## The screens

One React app has two layouts.

- **TV at `/`** moves focus with a keyboard, controller or remote. Focus also follows the mouse, so there is only ever one highlight.
- **Phone at `/remote`** has its own tabs, and plays on the phone itself or on a chosen TV.

On Windows, [telly](https://github.com/nikbogman/telly) opens the TV layout in its own window and passes on button presses from a Bluetooth remote.

## Players

A player runs in an iframe and exchanges `postMessage` events with the app. Each one has an adapter ([`ui/player/player.ts`](../ui/player/player.ts)) that does three things.

1. Builds the URL for a title and start time.
2. Turns the player's messages into shared events, which drive progress and the phone's display.
3. Turns the app's commands into messages the player understands.

The included player is [`embed-service/`](../embed-service/README.md), which streams films from a folder on a home server. It plays films only, not series.

Other players go in `ui/player/*.local.ts`, which git ignores. If a build has any, they replace the included player. One can be the default, and one can name another to fall back to if it stays silent for 15 seconds. My own build uses local players.

## Setup notes

These are mainly for me. Setup needs [Bun](https://bun.sh), a Cloudflare account and a [TMDB API key](https://www.themoviedb.org/settings/api).

### Run locally

```sh
bun install
cp .dev.vars.example .dev.vars   # add the TMDB key
bun run build
npx wrangler d1 migrations apply couch-potato --local
bun scripts/owner.ts <name>      # creates the owner account
bun run dev                      # also reachable from a phone on the same network
```

Run the checks with `bun test` and `bun run typecheck`.

### Deploy

```sh
npx wrangler d1 migrations apply couch-potato --remote
bun scripts/owner.ts <name> --remote   # first time, or to reset the password
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put EMBED_BASE     # only for the included player
npx wrangler secret put EMBED_SECRET   # only for the included player
bun run deploy                         # builds first
```

Deploys run from my machine, because local players aren't in the repo.
