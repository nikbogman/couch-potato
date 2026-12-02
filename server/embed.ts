// The self-hosted player (embed-service/). Its address and signing key stay in Worker secrets, never in the UI bundle:
// the iframe loads /play/... here and is sent on with a signed, expiring link.

// ponytail: one fixed lifetime; a film paused longer than this can't seek until the page reloads.
const LIFETIME_S = 6 * 3600;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** HMAC-SHA256(secret, id + exp), hex: what embed-service checks. */
export async function signEmbed(secret: string, id: string, exp: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(id + exp)));
}

export async function playRedirect(env: { EMBED_BASE?: string; EMBED_SECRET?: string }, type: string, id: string, t: string | undefined, now = Date.now()): Promise<Response> {
  if (!env.EMBED_BASE || !env.EMBED_SECRET) return new Response("The self-hosted player isn't set up (EMBED_BASE, EMBED_SECRET)", { status: 503 });
  if (type !== "movie" || !/^\d+$/.test(id)) return new Response("Only films play here", { status: 404 });
  const exp = Math.floor(now / 1000) + LIFETIME_S;
  const start = Math.floor(Number(t)) || 0;
  const url = `${env.EMBED_BASE.replace(/\/$/, "")}/embed/${id}?exp=${exp}&sig=${await signEmbed(env.EMBED_SECRET, id, exp)}${start > 0 ? `&t=${start}` : ""}`;
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });
}
