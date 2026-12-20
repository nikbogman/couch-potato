import type { TmdbCredit } from "../tmdb/types";
import { tmdbError, type Ctx } from "./http";
import type { MediaType } from "./search";

/** One person on a title page's Cast & crew row. role: "Director", "Creator", or the character played. */
export type CreditPerson = { id: number; name: string; profilePath: string | null; role: string };

/** Top-billed cast shown; TMDB lists hundreds for a long series. */
const CAST = 20;

const toCredit = (c: TmdbCredit, role: string): CreditPerson => ({ id: c.id, name: c.name ?? "", profilePath: c.profile_path ?? null, role });

/** GET /api/credits/:type/:id: who made it (directors, or a series' creators), then the cast in billing order. Once each. */
export async function credits(ctx: Ctx, type: MediaType, id: string) {
  try {
    let people: CreditPerson[];
    if (type === "movie") {
      const m = await ctx.tmdb.movie(id, { append_to_response: "credits" });
      people = [
        ...(m.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => toCredit(c, "Director")),
        ...[...(m.credits?.cast ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, CAST).map((c) => toCredit(c, c.character ?? "")),
      ];
    } else {
      const t = await ctx.tmdb.tv(id, { append_to_response: "aggregate_credits" });
      people = [
        ...(t.created_by ?? []).map((c) => toCredit(c, "Creator")),
        ...[...(t.aggregate_credits?.cast ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, CAST).map((c) => toCredit(c, c.roles?.[0]?.character ?? "")),
      ];
    }
    const seen = new Set<number>();
    return Response.json({ people: people.filter((p) => !seen.has(p.id) && seen.add(p.id)) });
  } catch (status) {
    return tmdbError(status);
  }
}
