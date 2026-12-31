// LIVE Quiz — a small local app for running a quiz on TikTok LIVE.
//
//   http://localhost:4848/          the host page (questions, controls, scores) — opens by itself
//   http://localtest.me:4848/overlay  the on-stream quiz: add it in TikTok LIVE Studio as a "Link" source
//                                    (LIVE Studio refuses "localhost"; localtest.me always points back to this computer)
//
// Everything stays on this computer. Questions, settings and scores are saved in
// Documents/LIVE Quiz so nothing is lost if the app is closed mid-quiz.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Quiz, LETTERS } from "./quiz.mjs";
import { TikTokChat } from "./tiktok.mjs";
import { STARTER_QUESTIONS } from "./starter.mjs";
import { Catchphrase } from "./games/catchphrase.mjs";
import { Survey } from "./games/survey.mjs";
import { CLEAN, IMAGE } from "./games/config.mjs";
import { VERSION, PACKAGED } from "./version.mjs";
import { Updater, relaunch, startedOk } from "./update.mjs";

const PORT = Number(process.env.QUIZ_PORT || 4848);
const RESTARTED = !!process.env.QUIZ_RESTART; // started by the updater: the host page is already open

/* ---------------- files ---------------- */

function clampInt(v, lo, hi, d) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
}

const DATA_DIR = path.join(os.homedir(), "Documents", "LIVE Quiz");
fs.mkdirSync(DATA_DIR, { recursive: true });
const DATA_FILE = path.join(DATA_DIR, "quiz.json");
const SCORES_FILE = path.join(DATA_DIR, "scores.json");
// Catchphrase, Survey Says and everyone's teams. (Separate, so the quiz's files stay as they were.)
const GAMES_FILE = path.join(DATA_DIR, "games.json");
const GAME_SCORES_FILE = path.join(DATA_DIR, "games-scores.json");
const PICTURES = path.join(DATA_DIR, "pictures");

const readJson = (f, fallback) => {
  // (the .bak copy is the save before last, in case the computer went off half-way through one)
  for (const x of [f, f + ".bak"]) {
    try {
      return JSON.parse(fs.readFileSync(x, "utf8"));
    } catch {
      /* try the next */
    }
  }
  return fallback;
};
const written = new Map();
function writeJson(f, value) {
  const text = JSON.stringify(value, null, 2);
  if (written.get(f) === text) return;
  fs.writeFileSync(f + ".part", text);
  try {
    if (fs.existsSync(f)) fs.copyFileSync(f, f + ".bak");
    fs.renameSync(f + ".part", f);
  } catch {
    fs.writeFileSync(f, text); // (Windows can refuse a rename while a virus scanner has the file open)
  }
  written.set(f, text);
}

// Where each widget sits on the 1080 × 1920 portrait screen. x/y are the top-left corner,
// except the question box, whose y is measured up from the BOTTOM (its height changes with the
// question). w is the width; everything inside scales with it.
const DEFAULT_LAYOUT = {
  board: { x: 28, y: 230, w: 430 },
  question: { x: 36, y: 300, w: 1008 },
  final: { x: 90, y: 440, w: 900 },
  game: { x: 36, y: 300, w: 1008 }, // Catchphrase and Survey Says (also measured up from the bottom)
};
const cleanLayout = (l) => {
  const out = {};
  for (const [k, d] of Object.entries(DEFAULT_LAYOUT)) {
    const v = l?.[k] ?? {};
    out[k] = { x: clampInt(v.x, -400, 1080, d.x), y: clampInt(v.y, -400, 1920, d.y), w: clampInt(v.w, 150, 1400, d.w) };
  }
  return out;
};

const defaults = {
  settings: { username: "", signKey: "", seconds: 20, delaySeconds: 6, title: "LIVE Quiz", layout: DEFAULT_LAYOUT, nameLength: 12, look: "plain", tieBreak: false, tieSeconds: 30 },
  questions: STARTER_QUESTIONS,
};
const saved = readJson(DATA_FILE, null);
const data = {
  settings: { ...defaults.settings, ...(saved?.settings ?? {}) },
  questions: Array.isArray(saved?.questions) ? saved.questions : defaults.questions,
};

// 1.6: the quiz went monthly, so everyone moves from the Christmas look to the purple one, once.
// (Christmas stays in the settings to switch back on.)
if (saved && !saved.settings?.lookV2) {
  data.settings.look = "itsr17";
  if (data.settings.title === "Christmas Quiz") data.settings.title = "LIVE Quiz";
}
// 1.7: Plain is the everyday look now, so Purple moves to it, once. (Purple and Christmas stay to pick.)
if (saved && !saved.settings?.lookV3 && data.settings.look !== "christmas") data.settings.look = "plain";
data.settings.lookV2 = data.settings.lookV3 = true;

data.settings.layout = cleanLayout(data.settings.layout);

const savedGames = readJson(GAMES_FILE, {});
const cfg = {}; // game -> its settings and content
for (const g of Object.keys(CLEAN)) cfg[g] = CLEAN[g](savedGames?.[g]);
let active = CLEAN[savedGames?.active] ? savedGames.active : "quiz";
for (const old of ["boardSide", "boardTop", "questionBottom", "position", "theme"]) delete data.settings[old];

let saveTimer;
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    writeJson(DATA_FILE, data);
    writeJson(SCORES_FILE, quiz.toJSON());
    writeJson(GAMES_FILE, { active, ...cfg });
    writeJson(GAME_SCORES_FILE, { catchphrase: games.catchphrase.toJSON(), survey: games.survey.toJSON() });
  } catch (e) {
    console.error("Couldn't save:", e.message);
  }
}
let saveBy = 0;
function save() {
  // Soon after things go quiet, and at least every 3 seconds when a busy chat never does.
  const now = Date.now();
  if (!saveTimer) saveBy = now + 3000;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, Math.max(0, Math.min(400, saveBy - now)));
}

/* ---------------- closing ---------------- */

// The host page IS the app's window, so closing it closes the app. (Before 1.6 the app carried on
// in the background with nothing on screen to close it with.)
//   * tab or browser closed: the page says goodbye → close after 5 s, unless it was just a refresh.
//   * page vanished without a goodbye (Chrome was force-closed or crashed): close after 10 s.
//   * Chrome put the tab to sleep to save memory (the page warns us first): stay open for as long
//     as the quiz is in TikTok LIVE Studio, so it can't disappear from a LIVE by itself.
const GRACE = { bye: 5000, lost: 10_000, neverOpened: 180_000 };
let asleep = false;
let closeTimer = null;
let byeAt = 0;
let hostSeen = false;
const count = (role) => [...clients].filter((c) => c.role === role).length;

function shutdown(why) {
  if (listening) saveNow();
  console.log(`LIVE Quiz closed (${why}).`);
  process.exit(0);
}
function closeUnlessHost() {
  clearTimeout(closeTimer);
  if (process.env.QUIZ_KEEP_RUNNING || count("host") || (asleep && count("overlay"))) return;
  const ms = !hostSeen ? GRACE.neverOpened : Date.now() - byeAt < 5000 ? GRACE.bye : GRACE.lost;
  closeTimer = setTimeout(() => shutdown("the host page was closed"), ms);
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => shutdown(sig));

/* ---------------- pages (embedded in the packaged app, read from disk when developing) ---------------- */

// The build replaces __LIVE_QUIZ_PAGES__ with the pages' contents; from source they're read from disk.
/* global __LIVE_QUIZ_PAGES__ */
const embedded = typeof __LIVE_QUIZ_PAGES__ !== "undefined" ? __LIVE_QUIZ_PAGES__ : null;
const page = (name) => embedded?.[name] ?? fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "public", name), "utf8");

/* ---------------- quiz + chat ---------------- */

const quiz = new Quiz({ onChange: () => broadcast(), teams: cfg.quiz.teams });
quiz.questions = data.questions;
quiz.settings = data.settings;
const onChange = () => broadcast();
const games = {
  quiz,
  catchphrase: new Catchphrase({ onChange, cfg: cfg.catchphrase, settings: data.settings }),
  survey: new Survey({ onChange, cfg: cfg.survey, settings: data.settings }),
};
const G = () => games[active];
{
  const s = readJson(GAME_SCORES_FILE, {});
  for (const [g, from] of [["quiz", readJson(SCORES_FILE, null)], ["catchphrase", s?.catchphrase], ["survey", s?.survey]]) {
    try {
      games[g].restore(from);
    } catch (e) {
      console.error(`Couldn't read the saved ${g} scores: ${e.message}`);
      games[g].resetAll();
    }
  }
}
const chatIn = (m) => {
  try {
    return G().chat(m);
  } catch (e) {
    console.error("Skipped a chat message:", e); // one odd message must never stop a game
    return null;
  }
};

const chat = new TikTokChat({
  onChat: chatIn,
  onStatus: () => broadcast(),
});

const updater = new Updater({ version: VERSION, enabled: PACKAGED, onChange: () => broadcast() });

/* ---------------- live updates (server-sent events) ---------------- */

const clients = new Set(); // { res, role, id, size, v }

function snapshot(role) {
  const base = { t: "state", now: Date.now(), version: VERSION, game: active, settings: publicSettings(), quiz: role === "host" ? quiz.hostState() : quiz.publicState() };
  // ("quiz" is always there, and hidden unless it's the game on now; the other games use "play")
  if (active !== "quiz") base.play = role === "host" ? G().hostState() : G().publicState();
  // (the host page's live preview uses role "preview": the overlay's view, not counted as open in LIVE Studio)
  if (role !== "host") return base;
  const old = [...clients].some((c) => c.role === "overlay" && !c.v);
  return { ...base, cfg: cfg[active], oldOverlay: old, chat: chat.status, questions: data.questions, hostSettings: data.settings, dataDir: DATA_DIR, version: VERSION, overlays: [...clients].filter((c) => c.role === "overlay").map((c) => c.size), update: updater.status };
}
function publicSettings() {
  const s = data.settings;
  return { title: s.title, delaySeconds: s.delaySeconds, layout: s.layout, nameLength: s.nameLength, look: s.look };
}

let pending = false;
let lastSent = 0;
function broadcast() {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    const msgs = { host: null, overlay: null };
    for (const c of clients) {
      msgs[c.role] ??= `data: ${JSON.stringify(snapshot(c.role))}\n\n`;
      c.res.write(msgs[c.role]);
    }
    lastSent = Date.now();
  }, Math.max(30, lastSent + 100 - Date.now())); // at most 10 a second, however busy chat is
  save();
}
function busy() {
  if (G().open || G().tie.live) throw new Error("Finish what's on screen first (or press Back to cancel it).");
}

setInterval(() => {
  for (const c of clients) c.res.write(`: ping\n\n`);
}, 15000);

/* ---------------- actions from the host page ---------------- */


function cleanQuestion(q, i) {
  const type = q?.type === "number" ? "number" : "choice";
  const out = {
    id: String(q?.id || `q${Date.now().toString(36)}${i}`),
    type,
    text: String(q?.text ?? "").slice(0, 300),
    seconds: q?.seconds ? clampInt(q.seconds, 5, 120, 20) : null,
    points: clampInt(q?.points ?? 1, 1, 10, 1),
  };
  if (type === "number") {
    out.correct = Number(q?.correct) || 0;
    out.unit = String(q?.unit ?? "").slice(0, 20);
    out.answers = [];
  } else {
    out.answers = (Array.isArray(q?.answers) ? q.answers : []).map((a) => String(a ?? "").slice(0, 80)).slice(0, 4);
    while (out.answers.length < 2) out.answers.push("");
    out.correct = clampInt(q?.correct, 0, out.answers.length - 1, 0);
  }
  return out;
}

const cleanSize = (v) => ({ w: clampInt(v.w, 0, 20000, 0), h: clampInt(v.h, 0, 20000, 0), widget: ["board", "question", "final"].includes(v.widget) ? v.widget : "" });

let fakeId = 0;
const FAKE_NAMES = ["Holly", "Noel", "Jingle", "Snowy", "Rudy", "Ivy", "Carol", "Nick", "Gingerbread", "Frosty", "Tinsel", "Pudding", "Sprout", "Robin", "Star", "Bauble", "Elfie", "Comet", "Blitzen", "Jolly"];

const actions = {
  settings(b) {
    const s = data.settings;
    if (b.username !== undefined) s.username = String(b.username).replace(/^@/, "").trim().slice(0, 60);
    if (b.signKey !== undefined) s.signKey = String(b.signKey).trim().slice(0, 200);
    if (b.seconds !== undefined) s.seconds = clampInt(b.seconds, 5, 120, 20);
    if (b.delaySeconds !== undefined) s.delaySeconds = clampInt(b.delaySeconds, 0, 30, 6);
    if (b.layout !== undefined) s.layout = cleanLayout(b.layout === "reset" ? DEFAULT_LAYOUT : { ...s.layout, ...b.layout });
    if (b.tieBreak !== undefined) s.tieBreak = !!b.tieBreak;
    if (b.tieSeconds !== undefined) s.tieSeconds = clampInt(b.tieSeconds, 5, 120, 30);
    if (b.nameLength !== undefined) s.nameLength = clampInt(b.nameLength, 5, 30, 12);
    if (b.look !== undefined) s.look = ["plain", "christmas", "itsr17"].includes(b.look) ? b.look : "plain";
    if (b.title !== undefined) s.title = String(b.title).slice(0, 60);
  },
  connect() {
    chat.start(data.settings.username, data.settings.signKey);
  },
  disconnect() {
    chat.stop();
  },
  questions(b) {
    data.questions = (Array.isArray(b.questions) ? b.questions : []).slice(0, 200).map(cleanQuestion);
    quiz.questions = data.questions;
  },
  /** Choose the game. The one before is hidden and keeps its scores. */
  game(b) {
    if (!Object.hasOwn(games, b.game)) throw new Error("Unknown game.");
    if (b.game === active) return;
    busy();
    G().show("hidden");
    active = b.game;
    G().show("hidden");
  },
  /** Settings, rounds and surveys of the game that's on. */
  gameSettings(b) {
    if (b.game !== undefined && b.game !== active) throw new Error("The game was changed. Try again.");
    const next = CLEAN[active](b.cfg ?? {}, cfg[active]);
    cfg[active] = next;
    if (active === "quiz") quiz.teams.setCfg(next.teams);
    else G().setCfg(next);
    if (!next.teams.on && G().phase === "teams") G().show("intro");
  },
  team(b) {
    const t = G().teams;
    if (b.do === "move") t.move(String(b.id), b.team ? String(b.team) : null);
    else if (b.do === "shuffle") t.shuffle();
    else if (b.do === "clear") t.clear();
    else if (b.do === "points") G().adjustTeam(String(b.id), clampInt(b.delta, -1000, 1000, 0));
    else throw new Error("Unknown action");
  },
  /** Play the tie-breaker now, even if there are questions left. */
  tie() {
    if (G().open || G().tie.live) throw new Error("Finish what's on screen first.");
    G().tie.begin();
  },
  /** Someone's number in the tie-breaker, typed in (or cleared) by the host. */
  tieNumber(b) {
    G().tie.set(String(b.id), b.n);
  },
  /** Catchphrase and Survey Says' own buttons. */
  play(b) {
    const allowed = { catchphrase: ["ask", "square", "pause", "hint", "accept", "goRound"], survey: ["ask", "flip", "accept"] }[active] ?? [];
    if (!allowed.includes(b.do)) throw new Error("That button is for a different game.");
    G()[b.do](b.do === "accept" ? { key: String(b.key), i: Number(b.i) } : b.do === "flip" ? Number(b.i) : b.do === "pause" ? !!b.on : String(b.id ?? ""));
  },
  ask(b) {
    quiz.ask(clampInt(b.index, 0, data.questions.length - 1, 0));
  },
  start() {
    G().start();
  },
  lock() {
    G().lock();
  },
  reveal() {
    G().reveal();
  },
  show(b) {
    G().show(b.phase);
  },
  next(b) {
    // (the page says which step it's showing, so a double click can't skip one)
    if (b.kind && b.kind !== G().nextStep().kind) return;
    G().next();
  },
  prev() {
    G().prev();
  },
  board(b) {
    G().setBoard(b.visible);
  },
  double(b) {
    G().setDouble(b.on);
  },
  rescore(b) {
    quiz.rescore(b.correct);
  },
  adjust(b) {
    G().adjustPoints(String(b.id), clampInt(b.delta, -1000, 1000, 0));
  },
  resetScores() {
    G().resetAll();
  },
  simulate(b) {
    // Pretend chat for testing without being live.
    const name = String(b.name || "Test viewer").slice(0, 40);
    return chatIn({ id: `test:${name}`, name, avatar: null, text: String(b.text ?? "") });
  },
  simulateCrowd(b) {
    const n = clampInt(b.count, 1, 200, 20);
    if (["teams", "tie"].includes(G().phase) || active !== "quiz") return crowd(n);
    const q = quiz.rec?.q;
    if (!q || !quiz.open) throw new Error("Ask a question first (answers have to be open).");
    for (let i = 0; i < n; i++) {
      const name = `${FAKE_NAMES[fakeId % FAKE_NAMES.length]}${Math.floor(fakeId / FAKE_NAMES.length) || ""}`;
      fakeId++;
      const text =
        q.type === "number"
          ? String(Math.round(Number(q.correct) * (0.5 + Math.random())))
          : // Most of the crowd gets it right, the rest spread out.
            Math.random() < 0.55
            ? LETTERS[q.correct]
            : LETTERS[Math.floor(Math.random() * q.answers.length)].toLowerCase();
      setTimeout(() => quiz.chat({ id: `test:${name}`, name, avatar: null, text }), Math.random() * 4000);
    }
  },
  quit() {
    setTimeout(() => shutdown("Quit"), 300);
  },
  /** The host page is closing (or refreshing: then it's back before the time is up). */
  bye(b) {
    asleep = !!b.asleep;
    if (!asleep) byeAt = b.awake ? 0 : Date.now();
    closeUnlessHost();
  },
  /** The overlay says how big TikTok LIVE Studio has made it, so the host page can warn if it's blurry. */
  overlaySize(b) {
    for (const c of clients) if (c.role === "overlay" && c.id && c.id === String(b.id)) c.size = cleanSize(b);
  },
  checkUpdate() {
    void updater.check(false);
  },
  async installUpdate() {
    if (G().open || G().tie.live) throw new Error("Finish what's on screen first, then update.");
    if (!(await updater.install())) return;
    setTimeout(() => {
      relaunch();
      shutdown("updating");
    }, 400);
  },
};

/** A pretend crowd: joins the teams, or guesses at whatever is on screen (some right, some not). */
function crowd(n) {
  const g = G(), rec = g.rec;
  if (g.phase === "tie") {
    if (g.tie.cur?.stage !== "open") throw new Error("Press “Start guessing” first, then press this.");
    const t = g.tie.cur, ids = t.kind === "team" ? [...g.teams.members].filter(([id]) => g.tie.who(id)).map(([id, m]) => ({ id, name: m.name })) : t.list;
    for (const p of ids) setTimeout(() => chatIn({ id: p.id, name: p.name, avatar: null, text: String(1 + Math.floor(Math.random() * 1000)) }), 500 + Math.random() * 6000);
    return;
  }
  if (g.phase !== "teams" && !g.open) throw new Error("Start the timer first (or show the teams), then press this.");
  const send = (i, text, ms) => {
    const name = `${FAKE_NAMES[i % FAKE_NAMES.length]}${Math.floor(i / FAKE_NAMES.length) || ""}`;
    setTimeout(() => chatIn({ id: `test:${name}`, name, avatar: null, text }), ms);
  };
  const any = (a) => a[Math.floor(Math.random() * a.length)];
  for (let i = 0; i < n; i++) {
    if (g.phase === "teams") {
      const c = g.teams.cfg;
      send(i, c.join === "pick" ? any(c.list).name : "join", Math.random() * 4000);
    } else if (active === "catchphrase") {
      const others = g.items.map((x) => x.answer);
      for (let k = 0; k < 3; k++) send(i, Math.random() < 0.12 ? rec.q.answer : any(["is it a film?", "no idea", ...others.filter((x) => x !== rec.q.answer)]), 1000 + Math.random() * 25000);
    } else {
      for (let k = 0; k < 3; k++) {
        // Popular answers are typed more often.
        const a = rec.q.answers;
        let r = Math.random() * a.reduce((s, x) => s + x.points, 0), at = 0;
        while (at < a.length - 1 && (r -= a[at].points) > 0) at++;
        send(i, Math.random() < 0.6 ? a[at].text : any(["a banana", "my nan", "nothing", "cheese"]), 500 + Math.random() * (rec.mode === "turns" ? 8000 : 25000));
      }
    }
  }
}

function csv() {
  const g = G(), teams = g.teamBoard();
  const rows = [["Rank", "Name", "Points", "Correct answers", ...(active === "quiz" ? ["Questions answered"] : []), ...(teams ? ["Team"] : [])]];
  for (const p of active === "quiz" ? quiz.leaderboard(100000) : g.leaderboard()) rows.push([p.rank, p.name, p.points, p.correct, ...(active === "quiz" ? [p.answered] : []), ...(teams ? [g.teams.of(p.id)?.name ?? ""] : [])]);
  if (teams) {
    rows.push([], ["Rank", "Team", "Points", "Players"]);
    for (const t of teams) rows.push([t.rank, t.name, t.points, t.players]);
  }
  // (a name starting with = + - @ would run as a formula in Excel)
  const cell = (c) => (typeof c === "string" && /^[=+\-@\t]/.test(c) ? "'" + c : String(c)).replace(/"/g, '""');
  return rows.map((r) => r.map((c) => `"${cell(c)}"`).join(",")).join("\r\n");
}

/** Save an uploaded picture. The name is made from its contents, so the same one is only kept once. */
async function savePicture(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > 12_000_000) throw new Error("That picture is too big (12 MB is the most).");
    chunks.push(c);
  }
  const b = Buffer.concat(chunks);
  const has = (at, text) => b.subarray(at, at + text.length).toString("latin1") === text;
  const ext = has(0, "\x89PNG") ? "png" : has(0, "\xff\xd8\xff") ? "jpg" : has(0, "GIF8") ? "gif" : has(0, "RIFF") && has(8, "WEBP") ? "webp" : null;
  if (!ext) throw new Error("That isn't a picture LIVE Quiz can use. Try a JPG, PNG, WebP or GIF.");
  const name = `${crypto.createHash("sha256").update(b).digest("hex").slice(0, 32)}.${ext}`;
  fs.mkdirSync(PICTURES, { recursive: true });
  if (!fs.existsSync(path.join(PICTURES, name))) fs.writeFileSync(path.join(PICTURES, name), b);
  return name;
}

/* ---------------- http ---------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  // Only answer this computer (the overlay and host page are local pages).
  const send = (code, type, body) => {
    res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
  };
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/host")) return send(200, "text/html; charset=utf-8", page("host.html"));
    if (req.method === "GET" && url.pathname === "/overlay") return send(200, "text/html; charset=utf-8", page("overlay.html"));
    const font = req.method === "GET" && /^\/fonts\/([a-z0-9-]+\.woff2)$/.exec(url.pathname);
    if (font) {
      const name = "fonts/" + font[1];
      const body = embedded ? (embedded[name] ? Buffer.from(embedded[name], "base64") : null) : (() => { try { return fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "public", name)); } catch { return null; } })();
      if (!body) return send(404, "text/plain", "Not found");
      res.writeHead(200, { "Content-Type": "font/woff2", "Cache-Control": "max-age=86400" });
      return res.end(body);
    }
    const js = req.method === "GET" && /^\/((?:host|overlay)-games\.js)$/.exec(url.pathname);
    if (js) return send(200, "text/javascript; charset=utf-8", page(js[1]));
    if (req.method === "GET" && url.pathname.startsWith("/pictures/")) {
      const name = url.pathname.slice(10);
      if (!IMAGE.test(name) || !fs.existsSync(path.join(PICTURES, name))) return send(404, "text/plain", "Not found");
      res.writeHead(200, { "Content-Type": `image/${name.endsWith("jpg") ? "jpeg" : name.split(".")[1]}`, "Cache-Control": "max-age=86400", "X-Content-Type-Options": "nosniff" });
      return res.end(fs.readFileSync(path.join(PICTURES, name)));
    }
    if (req.method === "GET" && url.pathname === "/events") {
      const r = url.searchParams.get("role");
      const role = r === "host" ? "host" : r === "preview" ? "preview" : "overlay";
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(`retry: 1500\n\ndata: ${JSON.stringify(snapshot(role))}\n\n`);
      const size = cleanSize(Object.fromEntries(url.searchParams));
      const c = { res, role, id: url.searchParams.get("id"), size, v: url.searchParams.get("v") };
      clients.add(c);
      req.on("close", () => {
        clients.delete(c);
        if (role !== "preview") closeUnlessHost();
        broadcast();
      });
      if (role === "host") {
        hostSeen = true;
        asleep = false;
        clearTimeout(closeTimer);
      }
      if (role === "overlay") broadcast(); // host sees the overlay is connected
      return;
    }
    if (req.method === "GET" && url.pathname === "/scores.csv") {
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${active}-scores.csv"` });
      return res.end("﻿" + csv());
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/")) {
      // Other websites open in the browser mustn't be able to press the buttons.
      const from = req.headers.origin;
      if (from && !["localhost", "127.0.0.1", "localtest.me"].includes(URL.parse(from)?.hostname)) return send(403, "application/json", JSON.stringify({ error: "Not allowed" }));
      const name = url.pathname.slice(5);
      if (name === "picture") return send(200, "application/json", JSON.stringify({ ok: true, result: await savePicture(req) }));
      const fn = Object.hasOwn(actions, name) ? actions[name] : null;
      if (!fn) return send(404, "application/json", JSON.stringify({ error: "Unknown action" }));
      req.setEncoding("utf8"); // (so an emoji split across two chunks stays whole)
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4_000_000) throw new Error("Too much data.");
      }
      const result = await fn(body ? JSON.parse(body) : {});
      broadcast();
      return send(200, "application/json", JSON.stringify({ ok: true, result: result ?? null }));
    }
    send(404, "text/plain", "Not found");
  } catch (e) {
    send(400, "application/json", JSON.stringify({ error: e.message || String(e) }));
  }
});

function openBrowser(u) {
  const cmd = process.platform === "darwin" ? `open "${u}"` : process.platform === "win32" ? `start "" "${u}"` : `xdg-open "${u}"`;
  exec(cmd, () => undefined);
}

let listening = false;
let retries = RESTARTED ? 40 : 0;
server.on("error", (e) => {
  if (e.code === "EADDRINUSE" && retries-- > 0) {
    // Just updated: the old copy is still closing.
    setTimeout(() => server.listen(PORT, "127.0.0.1"), 250);
  } else if (e.code === "EADDRINUSE") {
    startedOk();
    // Already running: just show the host page again.
    console.log("LIVE Quiz is already running — opening it.");
    if (!process.env.QUIZ_NO_BROWSER) openBrowser(`http://localhost:${PORT}/`);
    setTimeout(() => process.exit(0), 500);
  } else {
    console.error(e);
    process.exit(1);
  }
});

server.on("listening", () => {
  listening = true;
  startedOk();
  console.log(`LIVE Quiz ${VERSION} is running.`);
  console.log(`  Host page:  http://localhost:${PORT}/`);
  console.log(`  Overlay:    http://localtest.me:${PORT}/overlay   (TikTok LIVE Studio → + Sources → Link)`);
  console.log(`  Saved in:   ${DATA_DIR}`);
  console.log("Keep the host page open while you're live. Closing it closes LIVE Quiz.");
  if (!process.env.QUIZ_NO_BROWSER && !RESTARTED) openBrowser(`http://localhost:${PORT}/`);
  // A surprise from the chat library mustn't take the game off a LIVE.
  process.on("uncaughtException", (e) => console.error("Unexpected problem (carrying on):", e));
  process.on("unhandledRejection", (e) => console.error("Unexpected problem (carrying on):", e));
  closeUnlessHost();
  void updater.check();
  setInterval(() => void updater.check(), 6 * 3600_000);
  if (data.settings.username) chat.start(data.settings.username, data.settings.signKey);
});
server.listen(PORT, "127.0.0.1");
