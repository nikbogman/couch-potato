// Bun bundles the UI, then everything in dist is lowered for the oldest TV we serve: webOS 6 (2021 LG) runs Chromium 79.
// esbuild rewrites the JS syntax (?., ??, ??=, class fields...) and lightningcss the CSS (inset, :is, nesting, color syntax...).
import { transform } from "esbuild";
import { transform as css } from "lightningcss";
import { legacyCss } from "../shared/legacy-css";
import { readdir } from "node:fs/promises";
import type { BunPlugin } from "bun";

const dist = import.meta.dir + "/../dist/";

// ui/player/local.ts is an empty list in the repo; here it becomes every gitignored ui/player/*.local.ts's players.
const players = import.meta.dir + "/../ui/player/";
const locals = [...new Bun.Glob("*.local.ts").scanSync(players)].sort();
const localPlayers: BunPlugin = {
  name: "local-players",
  setup(b) {
    b.onLoad({ filter: /[\\/]ui[\\/]player[\\/]local\.ts$/ }, () => ({
      loader: "ts",
      contents: locals.map((f, i) => `import p${i} from "./${f}";\n`).join("") + `export const LOCAL_PLAYERS = [${locals.map((_, i) => `...p${i}`).join(", ")}];`,
    }));
  },
};
const built = await Bun.build({ entrypoints: ["ui/index.html"], outdir: "dist", env: "PUBLIC_*", minify: true, publicPath: "/", naming: { asset: "[name].[ext]" }, plugins: [localPlayers] });
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
console.log(`local players: ${locals.join(", ") || "none"}`);

const chrome75 = (75 << 16) >>> 0;
for (const name of await readdir(dist)) {
  const path = dist + name;
  if (name.endsWith(".js")) {
    const out = await transform(await Bun.file(path).text(), { target: "chrome75", minify: true, format: "esm", legalComments: "none" });
    await Bun.write(path, out.code);
  } else if (name.endsWith(".css")) {
    const out = css({ filename: name, code: Buffer.from(await Bun.file(path).text()), minify: true, targets: { chrome: chrome75 } });
    await Bun.write(path, legacyCss(out.code.toString()));
  }
}
console.log("lowered for chrome 75");
