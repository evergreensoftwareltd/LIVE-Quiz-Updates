// Builds LIVE Quiz into one file per computer:
//   dist/windows/LIVE Quiz.exe      (Node single-executable app, built on Windows)
//   dist/mac/live-quiz.cjs + "Start LIVE Quiz.command"   (runs with Node on the Mac)
import { bundle as bundle_ } from "./bundle.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
// (QUIZ_DIST=folder builds somewhere else, e.g. while the app in dist is open)
const dist = process.env.QUIZ_DIST ? path.resolve(process.env.QUIZ_DIST) : path.join(root, "dist");
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, "windows"), { recursive: true });
fs.mkdirSync(path.join(dist, "mac"), { recursive: true });

const bundle = await bundle_(path.join(dist, "live-quiz.cjs"));
console.log("Bundled", (fs.statSync(bundle).size / 1e6).toFixed(1), "MB");

// Mac: the bundle plus a double-click starter.
fs.copyFileSync(bundle, path.join(dist, "mac", "live-quiz.cjs"));
const command = `#!/bin/bash
# Double-click to start LIVE Quiz. Keep this window open while you're live.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "LIVE Quiz needs Node.js (free). Opening the download page —"
  echo "install the LTS version, then double-click Start LIVE Quiz again."
  open "https://nodejs.org/en/download"
  read -n 1 -s -r -p "Press any key to close."
  exit 1
fi
node live-quiz.cjs
`;
fs.writeFileSync(path.join(dist, "mac", "Start LIVE Quiz.command"), command.replace(/\r\n/g, "\n"), { mode: 0o755 });

// Windows: a single .exe (Node SEA) — only possible when building on Windows.
if (process.platform === "win32") {
  const seaConfig = path.join(dist, "sea-config.json");
  const blob = path.join(dist, "sea.blob");
  fs.writeFileSync(seaConfig, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false }));
  execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });
  const exe = path.join(dist, "windows", "LIVE Quiz.exe");
  fs.copyFileSync(process.execPath, exe);
  execFileSync(process.execPath, [path.join(root, "node_modules", "postject", "dist", "cli.js"), exe, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"], { stdio: "inherit" });
  fs.rmSync(seaConfig);
  fs.rmSync(blob);
  console.log("Built", exe);
}
fs.rmSync(bundle);
