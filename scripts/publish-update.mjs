#!/usr/bin/env node
// Publishes the version in package.json so that everyone's LIVE Quiz offers it with one click.
//
//   node scripts/publish-update.mjs --notes "What's new"
//   node scripts/publish-update.mjs --notes "…" --out folder     (only make the files: for testing)
//
// 1. Checks that everything is committed, and that GitHub has built exactly these files
//    (scripts/build-public.mjs starts that build).
// 2. Bundles LIVE Quiz into one file and signs it with the private key in
//    %USERPROFILE%\.gamecast-keys\live-quiz-update-key.pem (BACK IT UP: without it, installed apps
//    can't be updated). The public half is in src/update.mjs.
// 3. Makes release v<version> in the PUBLIC repo with: the signed update, latest.json, the full Mac
//    and Windows downloads for new computers, and the source code (the AGPL licence asks for it).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bundle, root, VERSION } from "./bundle.mjs";
import { signedBytes, verify } from "../src/update.mjs";

const REPO = "evergreensoftwareltd/LIVE-Quiz-Updates";
const opt = (n) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : ""; };
const run = (cmd, ...a) => execFileSync(cmd, a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const fail = (m) => { console.error(m); process.exit(1); };

const notes = opt("notes") || fail('Say what\'s new: --notes "…"');
const testing = opt("out");
const out = testing ? path.resolve(testing) : fs.mkdtempSync(path.join(os.tmpdir(), "live-quiz-update-"));
fs.mkdirSync(out, { recursive: true });

let buildId;
if (!testing) {
  if (run("git", "status", "--porcelain")) fail("Commit your changes first.");
  const tree = run("git", "rev-parse", "HEAD^{tree}");
  const runs = JSON.parse(run("gh", "run", "list", "--repo", REPO, "--workflow", "Build", "--branch", "source", "--status", "success", "--limit", "10", "--json", "databaseId,headSha"));
  buildId = runs.find((r) => run("gh", "api", `repos/${REPO}/git/commits/${r.headSha}`, "--jq", ".tree.sha") === tree)?.databaseId;
  if (!buildId) fail("GitHub hasn't built this version yet. Run node scripts/build-public.mjs, wait for the Build to go green, then try again.");
}

const name = `live-quiz-${VERSION}.cjs`;
const file = await bundle(path.join(out, name));
const bytes = fs.readFileSync(file);
const key = crypto.createPrivateKey(fs.readFileSync(path.join(os.homedir(), ".gamecast-keys", "live-quiz-update-key.pem")));
const signature = crypto.sign(null, signedBytes(VERSION, bytes), key).toString("base64");
if (!verify(VERSION, bytes, signature)) fail("The signing key doesn't match the public key in src/update.mjs.");
const base = opt("base") || `https://github.com/${REPO}/releases/download/v${VERSION}`;
fs.writeFileSync(path.join(out, "latest.json"), JSON.stringify({ version: VERSION, notes, url: `${base}/${name}`, signature }, null, 2));
if (testing) {
  console.log("Made", out);
  process.exit(0);
}

const got = fs.mkdtempSync(path.join(os.tmpdir(), "live-quiz-build-"));
run("gh", "run", "download", String(buildId), "--repo", REPO, "--dir", got);
for (const [from, to] of [["mac/LIVE Quiz for Mac.zip", "LIVE.Quiz.for.Mac.zip"], ["windows/LIVE Quiz for Windows.zip", "LIVE.Quiz.for.Windows.zip"]]) fs.copyFileSync(path.join(got, from), path.join(out, to));
run("git", "archive", "--format=zip", "-o", path.join(out, "Source code (AGPL).zip"), "HEAD");
const files = fs.readdirSync(out).map((f) => path.join(out, f));
if (files.filter((f) => /for\.(Mac|Windows)\.zip$/.test(f)).length !== 2) fail("The Mac or Windows download is missing from the latest build.");
// A draft first, so nobody is offered an update that's only half uploaded.
run("gh", "release", "create", `v${VERSION}`, ...files, "--repo", REPO, "--title", `LIVE Quiz ${VERSION}`, "--notes", notes, "--draft");
run("gh", "release", "edit", `v${VERSION}`, "--repo", REPO, "--draft=false", "--latest");
console.log(`Published LIVE Quiz ${VERSION}. Open copies offer it within 6 hours, others when they next open.`);
