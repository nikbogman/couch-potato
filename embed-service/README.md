# embed-service

couch potato's self-hosted player. It lists the films in a folder and plays them in an iframe, with HTTP Range
for seeking. It doesn't transcode: files are served as they are.

## Files

Each film's path needs its TMDB id, the way Jellyfin or Plex name it:

```
/movies/The Matrix (1999) [tmdbid-603]/The Matrix (1999) [tmdbid-603].mp4
/movies/Heat (1995) {tmdb-949}.mp4
```

Files without an id are skipped. Use MP4 with H.264 video and AAC audio: every desktop browser plays it. HEVC plays only
where the OS has a decoder, and AC3/DTS audio plays silent in browsers. To convert without re-encoding the video:

```sh
ffmpeg -i in.mkv -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac -movflags +faststart "out [tmdbid-603].mp4"
```

## Env

| Var | |
|---|---|
| `MOVIES_DIR` | Folder to index (recursively). |
| `EMBED_SECRET` | HMAC key for links. The app's Worker needs the same one. `openssl rand -hex 32` |
| `APP_ORIGIN` | The app's origin, e.g. `https://couch.example.com`. Only it may frame the player (`frame-ancestors`), and the player only talks to it. |
| `PORT` | Default `8080`. |

## Routes

- `GET /api/movies`: `[{ id, title }]`.
- `GET /embed/:id?exp=&sig=[&t=]`: the player page. `t` is the start in seconds.
- `GET /stream/:id?exp=&sig=`: the file, with Range.

`sig` is hex HMAC-SHA256(`EMBED_SECRET`, `id + exp`) and `exp` a unix time. The app's Worker makes these links
(`/play/movie/:id` on the app redirects to `/embed/...`), so the homelab address and the key never reach the browser bundle.

```html
<iframe src="https://embed.example.ts.net/embed/603?exp=1767225600&sig=…" allow="autoplay; fullscreen" allowfullscreen></iframe>
```

The page posts `{ source: "self-player", event, currentTime, duration }` to the parent and takes `{ action }` commands
(play, pause, seek, setVolume, mute, unmute, getStatus), so the app's dock, progress and phone remote work with it.

## Run

```sh
bun install
MOVIES_DIR=/path/to/movies EMBED_SECRET=… APP_ORIGIN=http://localhost:8787 bun index.ts
bun test
```

Docker, behind Caddy on the `caddy` network, movies mounted read-only (`docker-compose.yml`):

```sh
MOVIES_PATH=/srv/movies EMBED_SECRET=… APP_ORIGIN=https://couch.example.com docker compose up -d --build
```

```caddyfile
embed.example.ts.net {
	reverse_proxy embed:8080
}
```

The app is served over HTTPS, so the player must be too (an http iframe is blocked as mixed content). On a tailnet, Caddy
gets a certificate for the `*.ts.net` name; every machine that watches needs Tailscale. Then, for the app:

```sh
npx wrangler secret put EMBED_BASE     # https://embed.example.ts.net
npx wrangler secret put EMBED_SECRET
```
