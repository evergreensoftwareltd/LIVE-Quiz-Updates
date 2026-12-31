// One-click updates.
//
// The app people download is a launcher with a copy of LIVE Quiz inside it. An update is just a new
// copy of LIVE Quiz (one .cjs file, the same for Mac and Windows), kept in the app's own data folder.
// On start the launcher runs the newest copy it has. Nothing in Applications is touched, so macOS
// and SmartScreen have nothing new to ask about.
//
// Every update is signed with a private key that never leaves the publisher's computer, and is
// checked when it's downloaded AND each time it's started. An update that fails to start twice is
// thrown away and the built-in copy runs instead.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const PUBLIC_KEY = "MCowBQYDK2VwAyEA98e87hXLWFG2uwjgcNWHN2OvSCBu19LSfXtBtdK0GjY=";
const FEED = process.env.QUIZ_UPDATE_URL || "https://github.com/evergreensoftwareltd/LIVE-Quiz-Updates/releases/latest/download/latest.json";
const MAX_BYTES = 30 * 1024 * 1024;

const DIR = process.platform === "win32"
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "LIVE Quiz")
  : process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "LIVE Quiz")
    : path.join(os.homedir(), ".live-quiz");
const CURRENT = path.join(DIR, "update.json"); // { version, file, signature }
const TRIES = path.join(DIR, "starting.json"); // { version, tries } — only there until it has started

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};
const isVersion = (v) => /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(v));

/** Is version a newer than version b? */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** What gets signed: the version and the file together, so neither can be swapped. */
export const signedBytes = (version, file) => Buffer.concat([Buffer.from(`live-quiz-update:${version}\n`), file]);

export function verify(version, file, signature) {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(PUBLIC_KEY, "base64"), type: "spki", format: "der" });
    return isVersion(version) && crypto.verify(null, signedBytes(version, file), key, Buffer.from(String(signature), "base64"));
  } catch {
    return false;
  }
}

/** The downloaded copy to run instead of the built-in one, if it's newer, genuine and working. */
export function installedUpdate(builtIn) {
  const cur = readJson(CURRENT);
  if (!cur || !isVersion(cur.version) || !newer(cur.version, builtIn)) return null;
  const t = readJson(TRIES);
  const tries = t?.version === cur.version ? t.tries : 0;
  if (tries >= 2) {
    discardUpdate();
    return null;
  }
  try {
    const file = path.join(DIR, `live-quiz-${cur.version}.cjs`);
    const bytes = fs.readFileSync(file);
    if (!verify(cur.version, bytes, cur.signature)) return null;
    fs.writeFileSync(TRIES, JSON.stringify({ version: cur.version, tries: tries + 1 }));
    return { version: cur.version, file, code: bytes.toString("utf8") };
  } catch {
    return null;
  }
}

export function discardUpdate() {
  for (const f of [CURRENT, TRIES]) fs.rmSync(f, { force: true });
}

/** Called once the app is up: the copy that's running works. */
export function startedOk() {
  fs.rmSync(TRIES, { force: true });
}

export class Updater {
  constructor({ version, enabled, onChange }) {
    this.version = version;
    this.enabled = enabled;
    this.onChange = onChange;
    this.found = null;
    this.status = { state: "none", version: null, notes: "", message: "" }; // none | checking | latest | available | downloading | restarting | error
  }

  set(state, extra = {}) {
    this.status = { ...this.status, message: "", ...extra, state };
    this.onChange?.();
  }

  /** Look for a newer version. `quiet`: say nothing if the internet is off. */
  async check(quiet = true) {
    if (["downloading", "restarting"].includes(this.status.state)) return;
    if (!this.enabled) return quiet ? undefined : this.set("error", { message: "Updates only work in the installed app." });
    if (!quiet) this.set("checking");
    try {
      const r = await fetch(FEED, { signal: AbortSignal.timeout(15000), cache: "no-store" });
      if (!r.ok) throw new Error(`the update page answered ${r.status}`);
      const j = await r.json();
      if (!isVersion(j.version) || !j.url || !j.signature) throw new Error("the update page wasn't readable");
      if (newer(j.version, this.version)) {
        this.found = j;
        this.set("available", { version: j.version, notes: String(j.notes || "").slice(0, 600) });
      } else this.set("latest", { version: null, notes: "" });
    } catch (e) {
      if (!quiet) this.set("error", { message: `Couldn't check for updates (${e.message}). Check the internet and try again.` });
    }
  }

  /** Download, check and switch to the new version. Resolves true when it's ready to restart. */
  async install() {
    const j = this.found;
    if (!this.enabled || !j || this.status.state === "downloading") return false;
    this.set("downloading");
    try {
      const r = await fetch(j.url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`download answered ${r.status}`);
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length > MAX_BYTES || !verify(j.version, bytes, j.signature)) throw new Error("the download wasn't genuine, so it was thrown away");
      fs.mkdirSync(DIR, { recursive: true });
      const name = `live-quiz-${j.version}.cjs`;
      fs.writeFileSync(path.join(DIR, name + ".part"), bytes);
      fs.renameSync(path.join(DIR, name + ".part"), path.join(DIR, name));
      fs.rmSync(TRIES, { force: true });
      fs.writeFileSync(CURRENT + ".part", JSON.stringify({ version: j.version, signature: j.signature }));
      fs.renameSync(CURRENT + ".part", CURRENT);
      for (const f of fs.readdirSync(DIR)) if (/^live-quiz-.*\.cjs$/.test(f) && f !== name) fs.rmSync(path.join(DIR, f), { force: true });
      this.set("restarting");
      return true;
    } catch (e) {
      this.set("error", { message: `Couldn't update (${e.message}). You can carry on using this version.` });
      return false;
    }
  }
}

/** Start the app again; the new one waits for this one to close, and doesn't open another tab. */
export function relaunch() {
  const env = { ...process.env, QUIZ_RESTART: "1" };
  const opts = { detached: true, stdio: "ignore", env };
  const child = process.platform === "win32"
    ? spawn("cmd.exe", ["/c", "start", "LIVE Quiz", process.execPath], { ...opts, windowsHide: true })
    : spawn(process.execPath, [], opts);
  child.on("error", () => undefined);
  child.unref();
}
