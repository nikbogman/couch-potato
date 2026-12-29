# embed-service

The player included with [couch potato](../README.md). It streams films from a folder on a home server into the app.

## Name your films

Each path needs a TMDB id, written the way Jellyfin or Plex does it. Files without one are skipped.

```
/movies/The Matrix (1999) [tmdbid-603]/The Matrix (1999).mp4
/movies/Heat (1995) {tmdb-949}.mp4
```

Files are served as they are, so they have to play in a browser already. MP4 with H.264 video and AAC audio is the safe choice. HEVC works only on some devices, and AC3 or DTS audio is silent.

This converts the audio and keeps the video as it is.

```sh
ffmpeg -i in.mkv -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac -movflags +faststart "out [tmdbid-603].mp4"
```

## Run it

The Docker setup expects [Caddy](https://caddyserver.com) on a shared network called `caddy`.

1. Create a `.env` file in this folder.

   ```sh
   MOVIES_PATH=/srv/movies                # your films, mounted read-only
   EMBED_SECRET=                          # from `openssl rand -hex 32`
   APP_ORIGIN=https://couch.example.com   # the only site allowed to show the player
   ```

2. Start the service with `docker compose up -d --build`.

3. Add it to your Caddyfile. The app uses HTTPS, so the player has to as well.

   ```caddyfile
   embed.example.ts.net {
   	reverse_proxy embed:8080
   }
   ```

4. Give the app the player's address as `EMBED_BASE`, and the same `EMBED_SECRET`. [Setup](../docs/setup.md) shows where they go.

I use a Tailscale address, so every device that plays films needs Tailscale.

To run it without Docker, use `bun install`, then start it with the folder in `MOVIES_DIR`.

```sh
MOVIES_DIR=/path/to/movies EMBED_SECRET=… APP_ORIGIN=http://localhost:8787 bun index.ts
```

It listens on port 8080 unless `PORT` is set. Run the tests with `bun test`.

## How it works

| Route | Returns |
|---|---|
| `/embed/:id` | The player page, starting at `t` seconds if given |
| `/stream/:id` | The film, with HTTP Range support for seeking |
| `/api/movies` | The id and title of every film, without a signature |

The player page and the film need a signed link that expires. The app's Worker creates it, with `sig` as the hex HMAC-SHA256 of the id followed by `exp`, a Unix time. This keeps the server's address and key out of the app's code.

The page reports playback to the app with `postMessage`, and takes commands such as play, pause and seek the same way.
