// Self-hosted embed player: lists the movies in MOVIES_DIR and plays them in an iframe-able page. No transcoding: files are served
// as they are, so they must already play in a browser (MP4 with H.264 + AAC is the safe choice).
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const env = (k: string) => process.env[k] || (console.error(`${k} is not set`), process.exit(1));
const MOVIES_DIR = env("MOVIES_DIR");
const SECRET = env("EMBED_SECRET");
const APP_ORIGIN = env("APP_ORIGIN");

const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mkv: "video/x-matroska" };
/** The TMDB id in a file or folder name, Jellyfin's `[tmdbid-603]` or Plex's `{tmdb-603}`. */
const TAG = /[[{]tmdb(?:id)?-(\d+)[\]}]/i;

type Movie = { id: string; title: string; path: string; type: string };
let index = new Map<string, Movie>();

/** Every video under MOVIES_DIR whose path carries a TMDB id. Ids come only from here, never from a request path. */
export async function scan(dir = MOVIES_DIR): Promise<Map<string, Movie>> {
  const found = new Map<string, Movie>();
  for (const rel of await readdir(dir, { recursive: true })) {
    const type = TYPES[rel.split(".").pop()!.toLowerCase()];
    const id = rel.match(TAG)?.[1];
    if (!type || !id || found.has(id)) continue;
    const name = rel.split(/[\\/]/).pop()!;
    const title = name.replace(/\.[^.]+$/, "").replace(TAG, "").trim();
    found.set(id, { id, title, path: join(dir, rel), type });
  }
  return found;
}

/** A file added since the last scan is found on its first request. */
async function find(id: string) {
  if (!index.has(id)) index = await scan();
  return index.get(id);
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const key = crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** HMAC-SHA256(secret, id + exp), hex. The app's Worker signs the same way. */
export const sign = async (id: string, exp: number) => hex(await crypto.subtle.sign("HMAC", await key, new TextEncoder().encode(id + exp)));

async function signed(id: string, exp: string | undefined, sig: string | undefined) {
  const e = Number(exp);
  if (!Number.isInteger(e) || e < Date.now() / 1000 || !sig) return false;
  const want = await sign(id, e);
  return want.length === sig.length && timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const app = new Hono();

// Only the app may frame these pages.
app.use(async (c, next) => {
  await next();
  c.header("Content-Security-Policy", `frame-ancestors ${APP_ORIGIN}`);
});

app.get("/api/movies", async (c) => {
  index = await scan();
  return c.json([...index.values()].map(({ id, title }) => ({ id, title })));
});

app.get("/embed/:id", async (c) => {
  const id = c.req.param("id");
  const { exp, sig, t } = c.req.query();
  if (!(await signed(id, exp, sig))) return c.text("Link expired or invalid", 403);
  const movie = await find(id);
  if (!movie) return c.text("Not in the library", 404);
  const start = Math.max(0, Math.floor(Number(t)) || 0);
  const src = `/stream/${id}?exp=${exp}&sig=${sig}${start ? `#t=${start}` : ""}`;
  return c.html(page(movie.title, src));
});

app.get("/stream/:id", async (c) => {
  const id = c.req.param("id");
  const { exp, sig } = c.req.query();
  if (!(await signed(id, exp, sig))) return c.text("Link expired or invalid", 403);
  const movie = await find(id);
  if (!movie) return c.text("Not in the library", 404);
  const file = Bun.file(movie.path);
  const size = file.size;
  const headers = { "Content-Type": movie.type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" };
  const m = c.req.header("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return new Response(file, { headers: { ...headers, "Content-Length": String(size) } });
  // `bytes=500-`, `bytes=500-999` or the last N bytes, `bytes=-500`.
  const [, a, b] = m;
  const start = a ? Number(a) : Math.max(0, size - Number(b));
  const end = a && b ? Math.min(Number(b), size - 1) : size - 1;
  if ((!a && !b) || start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  // `.stream()`: a sliced file's own body loses its end once re-wrapped (Bun 1.3.8), and the CSP middleware re-wraps it.
  return new Response(file.slice(start, end + 1).stream(), {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
  });
});

/**
 * The player page. It speaks the app's "tagged" dialect: `{source, event, currentTime, duration}` up to the app, and
 * `{action}` commands down (play, pause, seek, setVolume, mute, unmute, getStatus), so the app's dock, progress and phone remote work.
 */
const page = (title: string, src: string) => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;display:block}</style></head>
<body><video controls playsinline autoplay src="${esc(src)}"></video>
<script>
const v = document.querySelector("video"), app = ${JSON.stringify(APP_ORIGIN)};
const send = (event, extra) => parent !== window && parent.postMessage({ source: "self-player", event, currentTime: v.currentTime, duration: v.duration || 0, ...extra }, app);
const status = () => send("playerstatus", { paused: v.paused, muted: v.muted, volume: v.volume });
v.addEventListener("loadedmetadata", () => send("ready"));
for (const e of ["play", "pause", "seeked", "ended"]) v.addEventListener(e, () => send(e));
// The app reads a timeupdate as "playing", and browsers send one just after a pause.
v.addEventListener("timeupdate", () => !v.paused && send("timeupdate"));
v.addEventListener("volumechange", status);
addEventListener("message", (e) => {
  if (e.origin !== app || typeof e.data !== "object" || !e.data) return;
  const d = e.data;
  if (d.action === "play") v.play().catch(() => {});
  else if (d.action === "pause") v.pause();
  else if (d.action === "seek" && Number.isFinite(d.time)) v.currentTime = d.time;
  else if (d.action === "setVolume" && Number.isFinite(d.volume)) v.volume = Math.min(1, Math.max(0, d.volume));
  else if (d.action === "mute" || d.action === "unmute") v.muted = d.action === "mute";
  else if (d.action === "getStatus") status();
});
</script></body></html>`;

if (import.meta.main) {
  index = await scan();
  console.log(`${index.size} movies in ${MOVIES_DIR}`);
}

export default { port: Number(process.env.PORT) || 8080, fetch: app.fetch };
