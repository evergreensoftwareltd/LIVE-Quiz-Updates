#!/usr/bin/env node
// Builds the committed version on GitHub, in the PUBLIC repo (builds are free there).
//
//   node scripts/build-public.mjs
//
// Adds the files, as they are in the last commit, to the "source" branch. That branch has its own
// history (one commit per version, no personal email), and pushing to it starts the Build.
import { execFileSync } from "node:child_process";
import { root, VERSION } from "./bundle.mjs";

const URL = "https://github.com/evergreensoftwareltd/LIVE-Quiz-Updates.git";
const who = { name: "evergreensoftwareltd", email: "325368183+evergreensoftwareltd@users.noreply.github.com" };
const env = { ...process.env, GIT_AUTHOR_NAME: who.name, GIT_AUTHOR_EMAIL: who.email, GIT_COMMITTER_NAME: who.name, GIT_COMMITTER_EMAIL: who.email };
const git = (...a) => execFileSync("git", a, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

if (git("status", "--porcelain")) {
  console.error("Commit your changes first.");
  process.exit(1);
}
const tip = git("ls-remote", URL, "refs/heads/source").split(/\s/)[0];
if (tip) git("fetch", "-q", URL, "refs/heads/source");
const commit = git("commit-tree", "HEAD^{tree}", ...(tip ? ["-p", tip] : []), "-m", `LIVE Quiz ${VERSION}`);
git("push", "-q", URL, `${commit}:refs/heads/source`);
console.log(commit);
