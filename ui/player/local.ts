// Players kept out of the repo. Each `ui/player/*.local.ts` (gitignored) default-exports a PlayerAdapter[]; the build
// (scripts/build.ts) puts them all in place of this empty list. Tests and a fresh clone see none. See personal.local.example.ts.
import type { PlayerAdapter } from "./player";

export const LOCAL_PLAYERS: PlayerAdapter[] = [];
