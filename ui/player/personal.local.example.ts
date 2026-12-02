// A local player: copy to `<anything>.local.ts` here (gitignored) and `bun run build` adds it before the self-hosted one.
// Keep addresses in .env as PUBLIC_* variables, which the build inlines.
import type { PlayerAdapter } from "./player";
import { actionCommand } from "./player";
import { parseTaggedMessage } from "./tagged";

const HOST = process.env.PUBLIC_EXAMPLE_PLAYER || "https://player.example";

const players: PlayerAdapter[] = [
  {
    id: "example",
    url: (t, startAt) => `${HOST}/${t.mediaType}/${t.id}${t.mediaType === "tv" ? `/${t.season}/${t.episode}` : ""}?t=${Math.floor(startAt)}`,
    // Events in the tagged dialect, under this player's own tag.
    parse(_origin, data) {
      const e = parseTaggedMessage("example-player", data);
      return e ? [e] : [];
    },
    command: actionCommand,
  },
];
export default players;
