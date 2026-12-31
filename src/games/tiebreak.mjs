// The tie-breaker, the same for every game. When people (or teams) in the top 3 have the same
// points, only they are listened to: each types a number from 1 to 1000, then a random number is
// spun on screen and the closest takes the place. Points never change; the result only decides the
// order of people who are level, so if scores change afterwards it simply stops applying.
import crypto from "node:crypto";

export const LOW = 1, HIGH = 1000;
const SPIN = 4000, LAND = 2200; // ms: spinning, then the digits stopping one by one
const TOP = 3;
export const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

/** The number in a short message ("437", "i'll go 437!", "1,000"), or null. */
export function readNumber(text) {
  const t = String(text ?? "").trim();
  if (t.split(/\s+/).length > 5) return null; // chatting, not guessing
  const all = t.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/g);
  if (all?.length !== 1 || !/^\d{1,6}$/.test(all[0])) return null;
  const n = Number(all[0]);
  return n >= LOW && n <= HIGH ? n : null;
}

export class TieBreaker {
  constructor(owner) {
    this.owner = owner;
    this.done = []; // { kind, points, ids, dist: { id: how far off } }
    this.cur = null;
    this.timer = null;
  }
  get on() {
    return !!this.owner.settings?.tieBreak;
  }
  /** Something is happening that shouldn't be interrupted. */
  get live() {
    return this.owner.phase === "tie" && ["open", "checking", "roll", "land"].includes(this.cur?.stage);
  }
  reset() {
    this.leave();
    this.done = [];
  }

  /* ---------- places ---------- */
  /** Gives ranks to a list already sorted by points, using finished tie-breakers for equal points. */
  rank(rows, kind) {
    const out = [];
    for (let i = 0; i < rows.length; ) {
      let j = i;
      while (j < rows.length && rows[j].points === rows[i].points) j++;
      const group = rows.slice(i, j);
      for (const b of group.length > 1 ? this.split(group, kind, 0) : [group]) {
        const rank = out.length + 1;
        for (const p of b) out.push({ ...p, rank });
      }
      i = j;
    }
    return out;
  }
  fits(d, group, kind) {
    return d.kind === kind && d.points === group[0].points && group.every((p) => d.ids.includes(p.id));
  }
  split(group, kind, from) {
    for (let k = from; k < this.done.length; k++) {
      const d = this.done[k];
      if (!this.fits(d, group, kind)) continue;
      const by = new Map();
      for (const p of group) {
        const x = d.dist[p.id] ?? Infinity;
        by.set(x, [...(by.get(x) ?? []), p]);
      }
      if (by.size > 1) return [...by.keys()].sort((a, b) => a - b).flatMap((x) => (by.get(x).length > 1 ? this.split(by.get(x), kind, k + 1) : [by.get(x)]));
    }
    return [group];
  }
  /** Places in the top 3 that are still level, the lowest place first (so 1st is decided last). */
  pending() {
    const { kind, rows } = this.owner.tieRows();
    const by = new Map();
    for (const p of rows) if (p.points > 0 && p.rank <= TOP) by.set(p.rank, [...(by.get(p.rank) ?? []), p]);
    return [...by.values()]
      // (people who all skipped a tie-breaker share the place, rather than being asked for ever)
      .filter((g) => g.length > 1 && !this.done.some((d) => this.fits(d, g, kind) && g.every((p) => d.dist[p.id] === undefined)))
      .sort((a, b) => b[0].rank - a[0].rank)
      .map((list) => ({ kind, rank: list[0].rank, points: list[0].points, list }));
  }
  /** The step before the final results, or null when nobody's level (or it's switched off). */
  offer() {
    if (!this.on) return null;
    const g = this.pending()[0];
    return g ? { kind: "tie", label: `Tie-breaker for ${ordinal(g.rank)} (${g.list.length} ${g.kind === "team" ? "teams" : "people"} level)` } : null;
  }

  /* ---------- playing it ---------- */
  after(ms, fn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(fn, Math.max(0, ms));
  }
  begin() {
    const g = this.pending()[0];
    if (!g) throw new Error("Nobody in the top 3 is level.");
    this.owner.lock();
    this.leave();
    this.cur = { stage: "ready", ...g, list: g.list.map(({ id, name, avatar, color }) => ({ id, name, avatar, color })), guesses: new Map(), taken: {}, number: null, openedAt: 0, endsAt: 0, acceptUntil: 0 };
    this.owner.phase = "tie";
    this.owner.changed();
  }
  open() {
    const c = this.cur;
    if (!c || !["ready", "locked"].includes(c.stage)) return;
    const s = this.owner.settings, ms = Math.max(5, Math.min(120, Number(s.tieSeconds) || 30)) * 1000;
    const delay = Math.max(0, Math.min(30, Number(s.delaySeconds) || 0)) * 1000;
    c.stage = "open";
    c.openedAt = Date.now();
    c.endsAt = c.openedAt + ms;
    c.acceptUntil = c.endsAt + delay;
    this.after(ms, () => {
      c.stage = "checking";
      this.after(delay, () => this.lock());
      this.owner.changed();
    });
    this.owner.changed();
  }
  lock() {
    const c = this.cur;
    if (!c || !["open", "checking"].includes(c.stage)) return;
    clearTimeout(this.timer);
    c.stage = "locked";
    this.owner.changed();
  }
  who(id) {
    const c = this.cur;
    const key = c.kind === "team" ? this.owner.teams.of(id)?.id : id;
    return c.list.find((p) => p.id === key) ?? null;
  }
  chat(m) {
    const c = this.cur;
    if (!c || !["open", "checking"].includes(c.stage) || Date.now() > c.acceptUntil) return null;
    const p = this.who(m.id);
    if (!p) return null; // only the people who are level are listened to
    const n = readNumber(m.text);
    if (n === null) return null;
    if (c.guesses.has(m.id)) return { kind: "repeat", name: m.name };
    if (c.kind === "player") {
      // One person per number, or they'd still be level afterwards.
      if ([...c.guesses.values()].some((g) => g.n === n)) {
        c.taken[p.id] = n;
        this.owner.changed();
        return { kind: "taken", name: m.name, label: String(n) };
      }
      delete c.taken[p.id];
    }
    c.guesses.set(m.id, { n, by: p.id, name: m.name });
    this.owner.changed();
    if (c.kind === "player" && c.guesses.size === c.list.length) this.lock();
    return { kind: "answer", name: m.name, label: String(n) };
  }
  /** The host types someone's number in for them, or clears it so they can guess again. */
  set(id, value) {
    const c = this.cur, p = c?.list.find((x) => x.id === id);
    if (!p || !["open", "checking", "locked"].includes(c.stage)) throw new Error("Numbers can't be changed right now.");
    const n = value === "" || value === null || value === undefined ? null : readNumber(value);
    if (n === null && value) throw new Error(`Type a whole number from ${LOW} to ${HIGH}.`);
    if (n !== null && c.kind === "player" && [...c.guesses].some(([k, g]) => g.n === n && k !== id)) throw new Error("Someone else has that number.");
    for (const [k, g] of c.guesses) if (g.by === id) c.guesses.delete(k);
    delete c.taken[id];
    if (n !== null) c.guesses.set(id, { n, by: id, name: p.name });
    this.owner.changed();
  }
  roll() {
    const c = this.cur;
    if (!c || c.stage !== "locked") return;
    if (!c.guesses.size) throw new Error("Nobody has picked a number yet.");
    c.stage = "roll"; // (the number is only picked now, once guessing has closed)
    c.number = crypto.randomInt(LOW, HIGH + 1);
    this.after(SPIN, () => {
      c.stage = "land";
      this.after(LAND, () => {
        this.commit();
        this.owner.changed();
      });
      this.owner.changed();
    });
    this.owner.changed();
  }
  /** Each person's number, or a team's closest one. */
  best(c, id) {
    let b = null;
    for (const g of c.guesses.values()) if (g.by === id) {
      const dist = c.number === null ? null : Math.abs(g.n - c.number);
      if (!b || (dist !== null && dist < b.dist)) b = { n: g.n, name: g.name, dist };
    }
    return b;
  }
  commit() {
    const c = this.cur;
    if (!c || c.stage !== "land") return;
    const dist = {};
    for (const p of c.list) {
      const b = this.best(c, p.id);
      if (b) dist[p.id] = b.dist;
    }
    this.done.push({ kind: c.kind, points: c.points, ids: c.list.map((p) => p.id), dist });
    c.stage = "result";
  }
  /** Something else is going on screen. */
  leave() {
    clearTimeout(this.timer);
    this.commit(); // (if the number was already showing, it counts)
    this.cur = null;
  }
  /** Throw this tie-breaker away, including its result. */
  cancel() {
    if (this.cur?.stage === "result") this.done.pop();
    clearTimeout(this.timer);
    this.cur = null;
  }

  nextStep() {
    const c = this.cur;
    if (c?.stage === "ready") return { kind: "tieOpen", label: "Start guessing" };
    if (c?.stage === "locked") return c.guesses.size ? { kind: "tieRoll", label: "Spin the number 🎲" } : { kind: "tieOpen", label: "Nobody guessed. Try again" };
    if (this.live) return { kind: "tieWait", label: "Tie-breaker…" };
    return this.offer() ?? { kind: "final", label: "Show final results 🏆" };
  }
  step(kind) {
    if (kind === "tie") this.begin();
    else if (kind === "tieOpen") this.open();
    else if (kind === "tieRoll") this.roll();
  }

  /* ---------- screens and saving ---------- */
  publicState() {
    const c = this.cur;
    if (!c || this.owner.phase !== "tie") return null;
    const known = ["land", "result"].includes(c.stage), result = c.stage === "result";
    const list = c.list.map((p) => {
      const b = this.best(c, p.id), shown = c.kind === "player" || result;
      return { k: p.id, name: p.name, avatar: p.avatar, color: p.color, n: shown ? b?.n ?? null : null, by: result && c.kind === "team" ? b?.name ?? null : null, dist: result ? b?.dist ?? null : null, count: [...c.guesses.values()].filter((g) => g.by === p.id).length, taken: c.taken[p.id] ?? null };
    });
    if (result) {
      list.sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity));
      let place = c.rank;
      list.forEach((p, i) => {
        if (i && p.dist !== list[i - 1].dist) place = c.rank + i;
        p.place = ordinal(place);
      });
    }
    return {
      phase: c.stage === "open" ? "play" : c.stage, // ("play" = the clock is running, as in the games)
      stage: c.stage, place: ordinal(c.rank), teams: c.kind === "team", total: c.list.length, list,
      endsAt: c.stage === "open" ? c.endsAt : 0, seconds: Math.max(1, Math.round((c.endsAt - c.openedAt) / 1000)), acceptUntil: c.acceptUntil,
      count: c.guesses.size, number: known ? c.number : null, low: LOW, high: HIGH,
    };
  }
  toJSON() {
    return this.done;
  }
  restore(v) {
    this.done = (Array.isArray(v) ? v : []).filter((d) => d && Array.isArray(d.ids) && d.dist && typeof d.dist === "object").slice(-50);
  }
}
