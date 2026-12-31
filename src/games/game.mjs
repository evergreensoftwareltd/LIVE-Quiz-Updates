// What Catchphrase and Survey Says have in common: players, teams, rounds, the timer, scores.
// Scores are always worked out from what people typed, never added up as we go, so going back,
// playing something again or accepting an answer late can't count anything twice.
import { Teams } from "./teams.mjs";
import { norm } from "./text.mjs";
import { TieBreaker } from "./tiebreak.mjs";

export class Game {
  constructor({ onChange, cfg, settings }) {
    this.onChange = onChange;
    this.cfg = cfg;
    this.settings = settings;
    this.teams = new Teams(cfg.teams);
    this.tie = new TieBreaker(this);
    this.timers = new Set();
    this.boardVisible = true;
    this.double = false;
    this.seq = 0;
    this.resetAll();
  }

  resetAll() {
    this.stopTimers();
    this.players = new Map(); // id -> { id, name, avatar, bonus }
    this.records = new Map(); // item id -> what happened
    this.order = [];
    this.cur = null;
    this.phase = "hidden"; // hidden | intro | teams | round | ready | play | checking | locked | reveal | tie | final
    this.openedAt = this.endsAt = this.acceptUntil = 0;
    this.recent = [];
    this.teams.bonus = {};
    this.tie.reset();
  }

  setCfg(cfg) {
    this.cfg = cfg;
    this.teams.setCfg(cfg.teams);
  }
  changed() {
    this.onChange?.();
  }
  get rec() {
    return this.cur ? this.records.get(this.cur) ?? null : null;
  }
  get open() {
    return this.phase === "play" || this.phase === "checking";
  }
  get delay() {
    return Math.max(0, Math.min(30, Number(this.settings.delaySeconds) || 0)) * 1000;
  }
  get onScreen() {
    return ["ready", "play", "checking", "locked", "reveal"].includes(this.phase) && !!this.rec;
  }

  /* ---------- timers ---------- */
  after(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, Math.max(0, ms));
    this.timers.add(t);
  }
  stopTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
  /** Countdown → a few more seconds for the stream delay → closed. */
  countdown(ms) {
    this.stopTimers();
    this.endsAt = Date.now() + ms;
    this.acceptUntil = this.endsAt + this.delay;
    this.after(ms, () => {
      this.phase = "checking";
      this.changed();
      this.after(this.delay, () => this.lock());
    });
  }

  /* ---------- people ---------- */
  player({ id, name, avatar }) {
    let p = this.players.get(id);
    if (!p) this.players.set(id, (p = { id, name, avatar: avatar ?? null, bonus: 0 }));
    else {
      if (name) p.name = name;
      if (avatar) p.avatar = avatar;
    }
    return p;
  }
  pop(name, text, color = null) {
    this.recent.unshift({ k: `g${++this.seq}`, name, text, color });
    this.recent.length = Math.min(this.recent.length, 6);
  }

  chat(m) {
    if (!m.id) return null;
    if (this.phase === "tie") return this.tie.chat(m);
    let r = null;
    if (this.phase === "teams") r = this.teams.chat(m, true);
    else if (this.teams.on) r = this.teams.chat(m, false);
    if (!r && this.open && Date.now() <= this.acceptUntil && this.rec) r = this.guess(m, Date.now());
    if (r) this.changed();
    return r;
  }

  /** Remember guesses that didn't match, so the host can accept one that should have. */
  wrong(rec, m, extra) {
    const key = norm(m.text).slice(0, 80) || String(m.text).trim().slice(0, 80);
    if (!key) return;
    let w = rec.wrong.get(key);
    if (!w) {
      if (rec.wrong.size >= 2000) return;
      rec.wrong.set(key, (w = { text: String(m.text).trim().slice(0, 80), at: 0, who: new Map() }));
    }
    w.at = Date.now();
    if (!w.who.has(m.id) && w.who.size < 500) w.who.set(m.id, { name: m.name, avatar: m.avatar ?? null, at: Date.now(), ...extra });
  }
  wrongList(rec) {
    return [...rec.wrong.entries()].map(([key, w]) => ({ key, text: w.text, n: w.who.size, at: w.at, name: [...w.who.values()][0]?.name ?? "" })).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 40);
  }

  /* ---------- scores ---------- */
  mult(rec) {
    return rec.mult || 1;
  }
  totals() {
    const t = new Map();
    for (const p of this.players.values()) t.set(p.id, { id: p.id, name: p.name, avatar: p.avatar, points: p.bonus || 0, correct: 0, answered: 0 });
    for (const rec of this.records.values())
      for (const [id, points] of this.earned(rec)) {
        const x = t.get(id);
        if (x) { x.points += points; x.correct++; x.answered++; }
      }
    return t;
  }
  leaderboard(totals = this.totals()) {
    const list = [...totals.values()].filter((p) => p.points !== 0 || p.correct > 0);
    return this.tie.rank(list.sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name)), "player");
  }
  /** Points won by whole teams (only Survey Says' team turns). */
  teamWins() {
    return {};
  }
  teamBoard(totals = this.totals()) {
    return this.teams.on ? this.tie.rank(this.teams.scores(totals, this.teamWins()), "team") : null;
  }
  tieRows() {
    const teams = this.teamBoard();
    return teams ? { kind: "team", rows: teams } : { kind: "player", rows: this.leaderboard() };
  }
  adjustPoints(id, delta) {
    const p = this.players.get(id);
    if (!p) throw new Error("Player not found.");
    p.bonus = (p.bonus || 0) + delta;
    this.changed();
  }
  adjustTeam(id, delta) {
    if (!this.teams.find(id)) throw new Error("Team not found.");
    this.teams.bonus[id] = (this.teams.bonus[id] || 0) + delta;
    this.changed();
  }

  /* ---------- what the host does ---------- */
  lock() {
    if (this.phase === "tie") return this.tie.lock();
    if (!this.open) return;
    this.stopTimers();
    this.endsAt = Math.min(this.endsAt || Infinity, Date.now());
    this.acceptUntil = 0;
    this.phase = "locked";
    this.changed();
  }
  show(phase) {
    if (!["hidden", "intro", "teams", "final"].includes(phase)) throw new Error("Unknown screen.");
    if (phase === "teams" && !this.teams.on) throw new Error("Turn teams on first.");
    this.lock();
    this.tie.leave();
    this.phase = phase;
    this.recent = [];
    this.teams.events = [];
    this.changed();
  }
  ask(id) {
    const item = this.items.find((x) => x.id === id);
    if (!item) throw new Error("That's not there any more.");
    const problem = this.problem(item);
    if (problem) throw new Error(problem);
    this.lock();
    this.tie.leave();
    this.stopTimers();
    if (this.records.has(id)) this.discard(id);
    this.records.set(id, { q: JSON.parse(JSON.stringify(item)), revealed: false, mult: this.double ? 2 : 1, wrong: new Map(), ...this.fresh(item) });
    this.order.push(id);
    this.cur = id;
    this.recent = [];
    this.openedAt = this.endsAt = this.acceptUntil = 0;
    this.phase = "ready";
    this.changed();
  }
  discard(id) {
    this.records.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (this.cur === id) this.cur = null;
  }
  setDouble(on) {
    this.double = !!on;
    if (this.rec && !this.rec.revealed) this.rec.mult = this.double ? 2 : 1;
    this.changed();
  }
  setBoard(v) {
    this.boardVisible = !!v;
    this.changed();
  }
  view(id) {
    const rec = this.records.get(id);
    if (!rec) return;
    this.lock();
    this.tie.leave();
    this.stopTimers();
    this.cur = id;
    this.recent = [];
    this.phase = rec.revealed ? "reveal" : rec.started ? "locked" : "ready";
    this.changed();
  }

  /** The unplayed item after the one on screen. */
  nextItem() {
    const list = this.items, at = list.findIndex((x) => x.id === this.cur);
    for (let k = 1; k <= list.length; k++) {
      const x = list[(at + k + list.length) % list.length];
      if (!this.records.has(x.id) && !this.problem(x)) return x;
    }
    return null;
  }
  nextStep() {
    if (this.phase === "tie") return this.tie.nextStep();
    const rec = this.rec;
    if (this.onScreen) {
      const s = this.playStep(rec);
      if (s) return s;
      const at = this.order.indexOf(this.cur);
      if (at < this.order.length - 1) return { kind: "view", label: "Forward again", id: this.order[at + 1] };
    }
    if (this.phase === "hidden" && !this.order.length) return { kind: "intro", label: "Show “How to play”" };
    if (this.teams.on && ["hidden", "intro"].includes(this.phase) && !this.order.length) return { kind: "teams", label: "Let people join the teams" };
    // Hidden or closed in the middle of one: carry on where it was.
    if (rec && !rec.revealed && !this.onScreen && this.phase !== "final" && this.phase !== "round") return { kind: "view", label: "Carry on where you were", id: this.cur };
    const x = this.nextUp();
    if (x) return x;
    const tie = this.order.length ? this.tie.offer() : null;
    if (tie) return tie;
    if (this.phase !== "final") return this.order.length ? { kind: "final", label: "Show final results 🏆" } : { kind: "none", label: `Add ${this.noun} below first` };
    return { kind: "none", label: "That's the end of the game" };
  }
  nextUp() {
    const x = this.nextItem();
    return x ? { kind: "ask", label: `Show the next ${this.one}`, id: x.id } : null;
  }
  next() {
    const s = this.nextStep();
    if (s.kind.startsWith("tie")) return this.tie.step(s.kind);
    if (["intro", "teams", "final"].includes(s.kind)) this.show(s.kind);
    else if (s.kind === "ask") this.ask(s.id);
    else if (s.kind === "view") this.view(s.id);
    else if (s.kind === "none") throw new Error(s.label);
    else this.step(s);
  }
  prevStep() {
    if (this.phase === "tie") return { kind: "cancelTie", label: "Cancel the tie-breaker" };
    const at = this.order.indexOf(this.cur);
    if (this.onScreen && this.phase !== "reveal") return { kind: "cancel", label: `Cancel this ${this.one}` };
    if (this.phase === "reveal" && at > 0) return { kind: "view", label: "Back to the one before", id: this.order[at - 1] };
    if (this.phase === "final" && this.order.length) return { kind: "view", label: "Back to the last answer", id: this.order.at(-1) };
    if (this.phase === "teams") return { kind: "intro", label: "Back to “How to play”" };
    if (this.phase === "intro") return { kind: "hidden", label: "Hide the game" };
    return { kind: "none", label: "Nothing before this" };
  }
  prev() {
    const s = this.prevStep();
    if (s.kind === "cancelTie") {
      this.tie.cancel();
      this.view(this.order.at(-1));
    } else if (s.kind === "cancel") {
      this.stopTimers();
      const before = this.order[this.order.indexOf(this.cur) - 1];
      this.phase = "hidden"; // (closed, so nothing arriving now counts)
      this.discard(this.cur);
      if (before) this.view(before);
      else this.show("intro");
    } else if (s.kind === "view") this.view(s.id);
    else if (s.kind !== "none") this.show(s.kind);
  }

  /* ---------- what the screens show ---------- */
  publicState() {
    const rec = this.onScreen ? this.rec : null;
    const totals = this.totals();
    const slim = ({ id, rank, name, avatar, points, color }) => ({ k: id, rank, name, avatar, points, color });
    const people = this.leaderboard(totals).filter((p) => p.points > 0);
    const teams = this.teamBoard(totals);
    const rows = teams ?? people;
    const onAir = !["hidden", "final"].includes(this.phase);
    return {
      phase: this.phase,
      title: this.cfg.title,
      endsAt: this.phase === "play" ? this.endsAt : 0,
      seconds: Math.max(1, Math.round((this.endsAt - this.openedAt) / 1000)),
      double: rec ? this.mult(rec) > 1 : false,
      recent: (this.phase === "teams" ? this.teams.events : onAir ? this.recent : []).slice(0, 3),
      isTeams: !!teams,
      board: this.boardVisible && onAir ? rows.slice(0, 5).map(slim) : null,
      more: Math.max(0, (teams?.length ?? 0) - 5),
      final: this.phase === "final" ? rows.slice(0, 5).map(slim) : null,
      mvp: this.phase === "final" && teams && people.length ? { name: people[0].name, points: people[0].points } : null,
      lobby: this.phase === "teams" ? this.teams.lobby() : null,
      play: rec ? this.playState(rec) : null,
      tie: this.tie.publicState(),
      intro: this.phase === "intro" ? this.rules() : null,
    };
  }
  hostState() {
    const totals = this.totals();
    const table = this.leaderboard(totals).map((p) => ({ ...p, team: this.teams.of(p.id)?.id ?? "" }));
    return {
      ...this.publicState(),
      boardVisible: this.boardVisible,
      doubleOn: this.double,
      open: this.open,
      acceptUntil: this.acceptUntil,
      asked: this.order,
      level: this.tie.pending().map((g) => ({ rank: g.rank, names: g.list.map((p) => p.name) })),
      cur: this.cur,
      host: this.onScreen ? { ...this.hostPlay(this.rec), wrong: this.wrongList(this.rec) } : null,
      table,
      teamTable: this.teamBoard(totals),
      members: this.teams.on ? [...this.teams.members.entries()].map(([id, m]) => ({ id, name: m.name, team: m.team })) : [],
      players: Math.max(this.players.size, this.teams.on ? this.teams.members.size : 0),
      next: this.nextStep(),
      prev: this.prevStep(),
    };
  }

  /* ---------- saving ---------- */
  toJSON() {
    return {
      players: [...this.players.values()],
      records: this.order.map((id) => {
        const r = this.records.get(id);
        return { ...r, ...this.packRecord(r), wrong: id === this.cur ? [...r.wrong].slice(-300).map(([k, w]) => [k, { ...w, who: [...w.who] }]) : [] };
      }),
      cur: this.cur,
      teams: this.teams.toJSON(),
      ties: this.tie.toJSON(),
      boardVisible: this.boardVisible,
    };
  }
  restore(s) {
    if (!s || !Array.isArray(s.records)) return;
    for (const p of s.players ?? []) this.players.set(p.id, { id: p.id, name: p.name, avatar: p.avatar ?? null, bonus: p.bonus || 0 });
    for (const r of s.records) {
      this.records.set(r.q.id, { ...r, ...this.unpackRecord(r), wrong: new Map((r.wrong ?? []).map(([k, w]) => [k, { ...w, who: new Map(w.who) }])) });
      this.order.push(r.q.id);
    }
    this.cur = s.cur && this.records.has(s.cur) ? s.cur : null;
    this.boardVisible = s.boardVisible !== false;
    this.teams.restore(s.teams);
    this.tie.restore(s.ties);
  }
}
