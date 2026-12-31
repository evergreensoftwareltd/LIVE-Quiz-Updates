// Starts LIVE Quiz: the newest downloaded update if there is one, otherwise the copy built in.
import Module from "node:module";
import path from "node:path";
import { VERSION, PACKAGED } from "./version.mjs";
import { discardUpdate, installedUpdate } from "./update.mjs";
import { closeOlderCopy } from "./takeover.mjs";

function runUpdate() {
  // (an update is this same file: the flag stops it looking for another update)
  if (!PACKAGED || globalThis.__liveQuizStarted) return false;
  globalThis.__liveQuizStarted = true;
  const up = installedUpdate(VERSION);
  if (!up) return false;
  try {
    const m = new Module(up.file);
    m.filename = up.file;
    m.paths = [path.dirname(up.file)];
    m._compile(up.code, up.file);
    return true;
  } catch (e) {
    console.error("The update didn't start, using the built-in version:", e.message);
    discardUpdate();
    return false;
  }
}

if (!runUpdate()) {
  // (after an update the old copy is already closing by itself)
  const ready = process.env.QUIZ_RESTART ? Promise.resolve() : closeOlderCopy(Number(process.env.QUIZ_PORT || 4848), VERSION).catch(() => undefined);
  void ready.then(() => import("./server.mjs"));
}
