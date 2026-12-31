// Bundles the app (server + chat library + the two pages) into one CommonJS file.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..");
export const VERSION = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;

export async function bundle(outfile) {
  const pages = {};
  for (const f of ["host.html", "overlay.html", "host-games.js", "overlay-games.js"]) pages[f] = fs.readFileSync(path.join(root, "src", "public", f), "utf8");
  // Overlay fonts (Sora + Inter, SIL Open Font License), served from /fonts/.
  for (const f of fs.readdirSync(path.join(root, "src", "public", "fonts"))) if (f.endsWith(".woff2")) pages["fonts/" + f] = fs.readFileSync(path.join(root, "src", "public", "fonts", f)).toString("base64");
  await build({
    entryPoints: [path.join(root, "src", "main.mjs")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile,
    define: { __LIVE_QUIZ_PAGES__: JSON.stringify(pages), __LIVE_QUIZ_VERSION__: JSON.stringify(VERSION), "import.meta.url": "undefined" },
    logLevel: "warning",
    legalComments: "eof",
  });
  return outfile;
}

export function seaBlob(main, blob) {
  const cfg = blob + ".json";
  fs.writeFileSync(cfg, JSON.stringify({ main, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false }));
  return cfg;
}
