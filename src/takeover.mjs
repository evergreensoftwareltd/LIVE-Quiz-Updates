// An older LIVE Quiz may still be running, out of sight: before 1.6.0 it never closed with its page.
// Left alone it keeps the address, so opening a new version would only show the old one's page again.
// So a newer copy closes the older one before it starts (and before it reads any saved files).
import { execFile } from "node:child_process";
import { newer } from "./update.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((r) => execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (e, out) => r(e ? "" : String(out))));

/** The version running on this port, or null if nothing is, or if it isn't LIVE Quiz. */
async function runningVersion(port, role) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 3000);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/events?role=${role}`, { signal: stop.signal });
    if (!r.ok || !String(r.headers.get("content-type")).startsWith("text/event-stream")) return null;
    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of r.body) {
      text += decoder.decode(chunk, { stream: true });
      const m = text.match(/^data: (.*)\n\n/m);
      if (!m) continue;
      const s = JSON.parse(m[1]);
      return s.t === "state" && s.settings && s.quiz ? String(s.version || "") : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** The process listening on this port. */
async function owner(port) {
  if (process.platform === "win32") {
    const line = (await run("netstat", ["-ano", "-p", "TCP"])).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((c) => c[1] === `127.0.0.1:${port}` && /:0$/.test(c[2] || ""));
    return Number(line?.[4]) || 0;
  }
  return Number((await run("/usr/sbin/lsof", ["-nP", "-t", `-iTCP@127.0.0.1:${port}`, "-sTCP:LISTEN"])).trim().split("\n")[0]) || 0;
}

async function gone(port, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    try {
      await fetch(`http://127.0.0.1:${port}/none`, { signal: AbortSignal.timeout(1000) });
    } catch (e) {
      if (e.cause?.code === "ECONNREFUSED") return true;
    }
  }
  return false;
}

/** Close an older LIVE Quiz that's still running. The same or a newer version is left alone. */
export async function closeOlderCopy(port, version) {
  // (older versions only tell the host page their version; asking as the overlay first means a
  //  newer copy never thinks its host page opened and closed)
  let old = await runningVersion(port, "overlay");
  if (old === "") old = await runningVersion(port, "host");
  if (!old || !newer(version, old)) return false;
  console.log(`Closing LIVE Quiz ${old}, which was still running.`);
  await fetch(`http://127.0.0.1:${port}/api/quit`, { method: "POST", body: "{}", signal: AbortSignal.timeout(3000) }).catch(() => undefined);
  if (await gone(port, 2500)) return true;
  const pid = await owner(port);
  if (!pid || pid === process.pid) return false;
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    try {
      process.kill(pid, signal);
    } catch {
      /* it has just closed */
    }
    if (await gone(port, 3000)) return true;
  }
  return false;
}
