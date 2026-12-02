// The signed-in account: who it is, pairing a TV, password and invites (server/auth/routes.ts).

/** A paired TV as the phone's Settings sees it. */
export type PairedTv = { id: number; name: string; pairedAt: number; lastSeen: number | null };
/** `tv`: this TV, on a TV. `tvs`: the account's TVs, on the phone. */
export type Me = { name: string; owner: boolean; role: "tv" | "remote"; tv: { id: number; name: string; pairedAt: number } | null; tvs: PairedTv[] };

/** The server's `{ error }` message, or `fallback`. */
async function fail(res: Response, fallback: string): Promise<never> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(body?.error ?? fallback);
}

const post = (path: string, body?: unknown) =>
  fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me");
  if (!res.ok) return fail(res, "Couldn't load your account");
  return (await res.json()) as Me;
}

/** Approve the TV showing `code`, naming it. Throws with a message to show. */
export async function approvePairing(code: string, name: string) {
  const res = await post("/api/pair", { code, name });
  if (!res.ok) return fail(res, "Couldn't pair the TV");
}

export async function unpairTv(tvId: number) {
  const res = await post("/api/unpair", { tvId });
  if (!res.ok) return fail(res, "Couldn't unpair the TV");
}

export async function renameTv(tvId: number, name: string) {
  const res = await post("/api/rename", { tvId, name });
  if (!res.ok) return fail(res, "Couldn't rename the TV");
}

/** "today", "yesterday" or "13 Nov", for when a TV was last seen. */
export function seen(ms: number, now = Date.now()) {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(ms)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : shortDate(ms);
}

export async function changePassword(current: string, next: string) {
  const res = await post("/api/password", { current, next });
  if (!res.ok) return fail(res, "Couldn't change the password");
}

export async function createInvite(): Promise<{ url: string; expiresAt: number }> {
  const res = await post("/api/invite");
  if (!res.ok) return fail(res, "Couldn't make an invite");
  return (await res.json()) as { url: string; expiresAt: number };
}

export async function cancelInvite() {
  const res = await fetch("/api/invite", { method: "DELETE" });
  if (!res.ok) return fail(res, "Couldn't cancel the invite");
}

/** "13 Nov" */
export const shortDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
