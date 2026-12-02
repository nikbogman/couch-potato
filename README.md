<div align="center">

<img src="ui/icons/icon.svg" width="88" alt="">

# couch potato

Track the films and series I watch, and watch from the couch, with my phone, a controller or a TV remote as the remote.

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflareworkers&logoColor=white)
![D1](https://img.shields.io/badge/D1-F38020?logo=cloudflare&logoColor=white)
![Durable Objects](https://img.shields.io/badge/Durable_Objects-F38020?logo=cloudflare&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)
![TMDB](https://img.shields.io/badge/TMDB-01B4E4?logo=themoviedatabase&logoColor=white)

</div>

## Why I built it

I watch a lot of movies and series, and they were spread across **too many apps, each with its own ads and subscription**. I wanted **one app, with no ads, that's free** (unlike Letterboxd's free tier), and that **knows my lists**: what I want to watch, what I've watched and what I loved. And I wanted to watch from the couch: the screen is **driven with a controller or a remote**, my **phone is the remote** for searching and playback, and the app **remembers where I left off**.

## Features

- **TV home screen**: continue watching, trending, and my lists, built for reading from across the room.
- **Lists**: to watch, watched and favourites, per account.
- **Progress**: every film and episode resumes where I stopped; a series opens on the episode I'm on.
- **Phone as remote**: search, browse and cast to a TV, with play, pause, seek, next episode and switch player.
- **Watch anywhere**: play on the phone itself, and move playback between the phone and a TV without losing the position.
- **Controllers and remotes**: d-pad navigation, gamepads, and a Bluetooth TV remote in the desktop app.
- **Accounts**: invite-only, one phone and any number of TVs each, paired with a QR code.
- **Self-hosted player**: my own films stream from my home server ([`embed-service/`](embed-service/README.md)).

## How it works

![Architecture: TV and phone talk to one Cloudflare Worker, which serves the UI, talks to D1, relays TV and phone messages through a Durable Object, and proxies TMDB. Video plays in the self-hosted player, loaded by the TV from the home server.](docs/architecture.svg)

The app runs on Cloudflare, within the free tier: one Worker, one D1 database and one Durable Object. Video comes from the self-hosted player on my home server, reached over Tailscale.

### The Worker <img src="https://cdn.simpleicons.org/cloudflareworkers/F38020" height="16" alt="">

A single [Hono](https://hono.dev) app handles every request, in this order:

1. **Accounts.** Every request resolves a session cookie to a user and a role: their **phone** (signed in with name and password at `/login`) or their **TV** (paired at `/pair`). Signed out, phones go to `/login`, everything else to `/pair`, and the API and WebSocket answer `401`. Account endpoints (`/api/me`, pairing, unpair, password, invites) live in `server/auth/`.
2. **`/ws`.** WebSocket upgrades go to the user's own relay Durable Object, with the role from the session (same-origin only).
3. **`/api/collection`.** The user's lists: read, add, mark watched, favourite.
4. **`/play/movie/:id`.** Signs a short-lived link to the self-hosted player and redirects there, so the player's address and key never reach the browser bundle.
5. **`/api/*`.** The TMDB proxy (search, trending, titles, seasons) and the user's watch progress. The TMDB key never leaves the server.
6. **Everything else.** Static assets: the React app and its icons.

The handler has no Cloudflare imports, so the whole server runs under `bun test` with in-memory fakes for D1, the assets binding and the relay.

### Accounts and pairing

I made my account with `scripts/owner.ts`; friends join through an invite link I make on my phone (Settings › Invite a friend), and get their own lists, TVs and remote. Each account has **one phone and any number of TVs**:

- **Phone:** name and password. Signing in on another phone signs the old one out.
- **TV:** nothing to type. The TV shows a QR code and a 6-character code; the phone scans it (or types the code), names the TV ("Living room") and approves. Pairing adds a TV; the others stay paired. The phone's Settings lists the TVs, with Rename and Unpair for each; Unpair (on the TV or the phone) sends that TV back to the code.

A session is a random token and only its hash is stored: the phone's on the user row, each TV's on its own row in `tvs` (with its name, when it was paired and when it was last seen), so replacing the phone or unpairing a TV revokes just that device. Sign-in, pairing and invites are rate limited per IP.

### The phone-to-TV relay <img src="https://cdn.simpleicons.org/cloudflare/F38020" height="16" alt="">

Each account has its own Durable Object, a room with one phone slot and one slot per TV id. A new connection in a slot closes the old one (close code 4001; 4002 when the TV is unpaired):

| From | Message | Effect |
|---|---|---|
| Phone | `play` | TV `tvId` opens the player for that title or episode, at `at` seconds if given |
| Phone | `command` | Play, pause, seek, fullscreen, next episode, switch player or stop on TV `tvId` |
| TV | `state` | What's playing now, sent to the phone tagged with the TV's id and cached for when it joins later |
| Server | `release` | Another TV was cast to: this one saves its progress and goes home |
| Server | `presence` / `remotes` | The phone learns which TVs are open; each TV learns whether the phone is connected |

One TV plays at a time, and the room enforces it: a `play` to one TV releases any other that is playing, and the new one starts where the released one was if it's the same title. Playback also moves between the phone and a TV, keeping the position.

The message types live in `shared/protocol.ts` and are checked on both sides.

### The database <img src="https://cdn.simpleicons.org/cloudflare/F38020" height="16" alt="">

D1 (SQLite) holds the accounts (`users`, `tvs`, `invites`, `pairings`) and, per user:

- **`collection`**: one row per title (`media_type` + `tmdb_id`), with its status, dates and favourite flag. The rules are enforced by the schema itself: a title is watched exactly when it has a watched date, and a favourite must be watched. Title, year and poster are copied from TMDB once, so lists load without calling TMDB.
- **`progress`**: position and duration per film or episode, updated as I watch.

Migrations are in `migrations/`.

### The TV and phone apps

One React 19 app serves both screens:

- **TV** (`/`): spatial navigation over real DOM focus, a Gamepad API loop for controllers, and focus following the mouse, so there is only ever one highlight.
- **Phone** (`/remote`): its own layout and tabs (Home, Lists, Explore). Play starts on the phone itself, or on the TV picked with the Cast chip; moving between them keeps the position. A mini player above the tabs opens the phone player, or the remote while casting. A phone opening the home page is sent here, and a home-screen shortcut opens it directly.
- **Desktop app** (`desktop/`, Tauri): the TV screen in its own window on Windows. It starts hidden at sign-in. The Bluetooth TV remote's **Home** brings it up full screen over everything and hides it again; Back on the home screen also returns to the desktop and pauses whatever was playing. Windows ignores the remote's d-pad, OK and Back (they are consumer-page HID codes), so the app reads them from the remote and types arrows, Enter and Escape (`desktop/src/remote.rs`). A mouse still works alongside.

Data comes through TanStack Query.

### The player <img src="https://cdn.simpleicons.org/docker/2496ED" height="16" alt="">

The player screen wraps an iframe and talks to it with `postMessage`: our own dock (seek, play/pause, volume, full screen) sends commands in, the player's events come back out and are saved as progress.

- **Self-hosted** ([`embed-service/`](embed-service/README.md)): a small Hono service in Docker on my home server. It indexes a folder of films by TMDB id and streams them as they are (HTTP Range, no transcoding), behind signed, expiring links, and only the app may frame it.
- **Local players**: more players can be added as `ui/player/*.local.ts` (gitignored; see `personal.local.example.ts`). The build loads them in front of the self-hosted one; a player can be the default, or name another to fall back to when it stays silent.

## Run it locally

Notes for me, or an AI agent, to set it up again. It needs [Bun](https://bun.sh), a Cloudflare account and a free [TMDB API key](https://www.themoviedb.org/settings/api).

```sh
bun install
cp .dev.vars.example .dev.vars   # fill in TMDB_API_KEY
bun run build
npx wrangler d1 migrations apply couch-potato --local
bun scripts/owner.ts <my name>   # my account; asks for a password
bun run dev                      # serves on the local network, so the phone can reach it
```

Checks:

```sh
bun test
bun run typecheck
```

## Deploy to Cloudflare

```sh
npx wrangler d1 migrations apply couch-potato --remote
bun scripts/owner.ts <my name> --remote   # once; again to reset my password
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put EMBED_BASE     # the self-hosted player, see embed-service/
npx wrangler secret put EMBED_SECRET
bun run deploy
```

Deploys run from my machine, not on push: the build includes the local players, which aren't in the repo.

Then I sign in on my phone, open the Worker's URL on the TV and scan its pairing code. Lists and progress from before accounts belong to my account (user 1).

## Notes

- Built for me and a few friends: accounts are by invite only, and only I can invite.
- Without `EMBED_BASE` and `EMBED_SECRET` set, the self-hosted player says it isn't set up.
- Film and series data comes from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
