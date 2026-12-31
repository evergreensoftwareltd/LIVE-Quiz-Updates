// Builds "LIVE Quiz.app" — a universal (Apple Silicon + Intel) Mac app that needs nothing else
// installed. Must run on a Mac (uses codesign, lipo and ditto); CI does this on GitHub.
// Output: dist/LIVE Quiz for Mac.zip
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { bundle, seaBlob, root, VERSION } from "./bundle.mjs";

if (process.platform !== "darwin") {
  console.error("build-mac.mjs must be run on macOS.");
  process.exit(1);
}
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });
const dist = path.join(root, "dist");
const work = path.join(dist, "mac-work");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const main = await bundle(path.join(work, "live-quiz.cjs"));
const blob = path.join(work, "sea.blob");
run(process.execPath, ["--experimental-sea-config", seaBlob(main, blob)]);

async function nodeBinary(arch) {
  if (arch === process.arch) return process.execPath;
  // The official Node.js build for the other chip, same version as this one.
  const name = `node-${process.version}-darwin-${arch}`;
  const tgz = path.join(work, `${name}.tar.gz`);
  const res = await fetch(`https://nodejs.org/dist/${process.version}/${name}.tar.gz`);
  if (!res.ok) throw new Error(`Node download failed: ${res.status}`);
  fs.writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
  run("tar", ["-xzf", tgz, "-C", work]);
  return path.join(work, name, "bin", "node");
}

const parts = [];
for (const arch of ["arm64", "x64"]) {
  const out = path.join(work, `live-quiz-${arch}`);
  fs.copyFileSync(await nodeBinary(arch), out);
  fs.chmodSync(out, 0o755);
  run("codesign", ["--remove-signature", out]);
  run(process.execPath, [path.join(root, "node_modules/postject/dist/cli.js"), out, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2", "--macho-segment-name", "NODE_SEA"]);
  parts.push(out);
}

const app = path.join(dist, "LIVE Quiz.app");
fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(path.join(app, "Contents", "MacOS"), { recursive: true });
fs.mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
run("lipo", ["-create", ...parts, "-output", path.join(app, "Contents", "MacOS", "live-quiz")]);
// No window of its own: it runs quietly and opens the host page in the browser.
// LSUIElement keeps it out of the Dock; close it with Quit on the host page.
fs.writeFileSync(
  path.join(app, "Contents", "Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>LIVE Quiz</string>
  <key>CFBundleDisplayName</key><string>LIVE Quiz</string>
  <key>CFBundleIdentifier</key><string>uk.co.evergreensoftware.livequiz</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleExecutable</key><string>live-quiz</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`,
);
run("codesign", ["--sign", "-", "--force", "--deep", app]); // ad-hoc signature (required on Apple Silicon)
run("codesign", ["--verify", "--deep", "--strict", app]);

const stage = path.join(work, "LIVE Quiz");
fs.mkdirSync(stage);
run("ditto", [app, path.join(stage, "LIVE Quiz.app")]);
fs.copyFileSync(path.join(root, "README.md"), path.join(stage, "README.md"));
const zip = path.join(dist, "LIVE Quiz for Mac.zip");
fs.rmSync(zip, { force: true });
run("ditto", ["-c", "-k", "--keepParent", stage, zip]);
fs.rmSync(work, { recursive: true, force: true });
console.log("Built", zip);
