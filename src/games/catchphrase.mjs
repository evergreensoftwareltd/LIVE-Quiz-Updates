// Catchphrase: a picture or some emojis hide behind squares that come off one at a time, and
// chat types what it is. Rounds (movies, songs, memes…) each have their own puzzles and speed.
//
// Fairness: viewers see the stream a few seconds late, so a guess is worth what the puzzle was
// worth on THEIR screen when they sent it. And everyone can read chat, so by default the first
// right answer starts a short countdown: others who already had it still score, copying barely pays.
import { Game } from "./game.mjs";
import { blanks, letterCount, matchAny } from "./text.mjs";

export class Catchphrase extends Game {
  one = "puzzle";
  noun = "a puzzle";

  get items() {
    return this.cfg.rounds.flatMap((r) => r.items.map((it, i) => ({ ...it, round: { id: r.id, name: r.name, grid: r.grid, every: r.every, extra: r.extra, cover: r.cover, points: r.points }, no: i + 1, of: r.items.length })));
  }
  problem(it) {
    if (!String(it.answer).trim()) return "This puzzle has no answer yet.";
    if (it.kind === "picture" ? !it.image : !String(it.emoji).trim()) return `This puzzle has no ${it.kind === "picture" ? "picture" : "emojis"} yet.`;
    return null;
  }
  resetAll() {
    super.resetAll();
    this.roundId = null;
    this.paused = false;
  }

  fresh(it) {
    const covered = it.kind === "picture" || it.round.cover;
    const n = covered ? it.round.grid ** 2 : 0;
    const squares = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [squares[i], squares[j]] = [squares[j], squares[i]];
    }
    return { squares, openAt: [], right: new Map(), hints: [], closing: 0 };
  }
  packRecord(r) {
    return { right: [...r.right] };
  }
  unpackRecord(r) {
    return { right: new Map(r.right) };
  }
  ask(id) {
    super.ask(id);
    this.paused = false;
    this.left = 0;
    this.roundId = this.rec.q.round.id;
    if (this.cfg.autoStart) this.start();
  }

  /* ---------- the squares and the clock ---------- */
  start() {
    const rec = this.rec;
    if (!rec || this.phase !== "ready") throw new Error("Show a puzzle first.");
    rec.started = true;
    this.phase = "play";
    this.openedAt = Date.now();
    this.acceptUntil = Infinity;
    if (rec.squares.length) rec.openAt.push(Date.now()); // the first square comes off straight away
    this.run();
    this.changed();
  }
  run() {
    const rec = this.rec, r = rec.q.round;
    this.stopTimers();
    this.acceptUntil = Infinity;
    const todo = rec.squares.length - rec.openAt.length;
    if (this.paused || (todo > 0 && !r.every)) {
      this.endsAt = 0; // no clock while paused, or while the host takes the squares off by hand
      return;
    }
    if (todo > 0) {
      this.endsAt = Date.now() + (todo * r.every + r.extra) * 1000;
      this.after(r.every * 1000, () => {
        rec.openAt.push(Date.now());
        this.run();
        this.changed();
      });
    } else this.countdown(this.left || r.extra * 1000);
    this.left = 0;
  }
  square() {
    const rec = this.rec;
    if (!rec || this.phase !== "play" || rec.closing || rec.openAt.length >= rec.squares.length) return;
    rec.openAt.push(Date.now());
    this.run();
    this.changed();
  }
  pause(on) {
    const rec = this.rec;
    if (!rec || this.phase !== "play" || rec.closing || this.paused === !!on) return;
    if (on && rec.openAt.length >= rec.squares.length) this.left = Math.max(1000, this.endsAt - Date.now());
    this.paused = !!on;
    this.run();
    this.changed();
  }
  hint() {
    const rec = this.rec;
    if (!rec || rec.revealed) return;
    const letters = [];
    let i = -1;
    for (const c of rec.q.answer.trim().replace(/\s+/g, "")) if (i++, /[\p{L}\p{N}]/u.test(c) && !rec.hints.includes(i)) letters.push(i);
    if (letters.length <= 1) throw new Error("That's all the letters you can give.");
    rec.hints.push(letters[Math.floor(Math.random() * letters.length)]);
    this.changed();
  }

  /* ---------- guesses ---------- */
  worthAt(rec, at) {
    const p = rec.q.round.points, n = rec.squares.length;
    if (!n || !this.cfg.early) return p;
    const seen = rec.openAt.filter((t) => t <= at).length;
    // Full points while only the first square is off, a fifth of them once it's all uncovered.
    return Math.max(1, Math.round(p * (1 - 0.8 * (Math.max(0, seen - 1) / Math.max(1, n - 1)))));
  }
  guess(m, now) {
    const rec = this.rec;
    if (rec.right.has(m.id)) return { kind: "repeat", name: m.name };
    if (!matchAny(m.text, [rec.q.answer, ...rec.q.alts], { spelling: this.cfg.spelling })) {
      this.wrong(rec, m, {});
      return { kind: "wrong", name: m.name };
    }
    this.give(rec, m, now);
    return { kind: "answer", name: m.name, label: rec.q.answer };
  }
  give(rec, m, at) {
    if (rec.right.has(m.id)) return;
    this.player(m);
    this.teams.place(m);
    rec.right.set(m.id, { at, worth: this.worthAt(rec, at - this.delay) });
    const t = this.teams.of(m.id);
    this.pop(m.name, "got it!", t?.color ?? null);
    if (!this.open) return;
    if (this.cfg.who === "first" && rec.right.size >= this.cfg.firstN) return this.lock();
    if (this.cfg.who === "window" && !rec.closing) {
      this.stopTimers();
      this.paused = false;
      const last = this.phase === "checking" ? this.acceptUntil : Infinity;
      rec.closing = Math.min(Date.now() + this.cfg.window * 1000, last);
      this.phase = "play";
      this.openedAt = Date.now();
      this.endsAt = this.acceptUntil = rec.closing;
      this.after(rec.closing - Date.now(), () => this.lock());
    }
  }
  /** The host says a "wrong" guess was right after all: everyone who typed it scores. */
  accept({ key }) {
    const rec = this.rec, w = rec?.wrong.get(key);
    if (!w) throw new Error("That guess isn't there any more.");
    rec.wrong.delete(key);
    rec.q.alts.push(w.text);
    for (const r of this.cfg.rounds) for (const it of r.items) if (it.id === rec.q.id) it.alts = [...it.alts, w.text].slice(0, 30);
    for (const [id, x] of w.who) this.give(rec, { id, name: x.name, avatar: x.avatar }, x.at);
    this.changed();
  }
  earned(rec) {
    return rec.revealed ? [...rec.right].map(([id, x]) => [id, x.worth * this.mult(rec)]) : [];
  }

  reveal() {
    const rec = this.rec;
    if (!rec) throw new Error("Show a puzzle first.");
    this.lock();
    this.stopTimers();
    rec.revealed = true;
    this.phase = "reveal";
    this.changed();
  }

  /* ---------- rounds and steps ---------- */
  goRound(id) {
    const r = this.cfg.rounds.find((x) => x.id === id);
    if (!r) throw new Error("That round isn't there any more.");
    if (!r.items.some((x) => !this.problem(x))) throw new Error("Add some puzzles to this round first.");
    this.lock();
    this.tie.leave();
    this.roundId = id;
    this.phase = "round";
    this.changed();
  }
  playStep(rec) {
    if (this.phase === "ready") return { kind: "start", label: rec.squares.length ? "Start uncovering" : "Start the timer" };
    if (this.phase === "play" && !rec.closing && !this.paused && !rec.q.round.every && rec.openAt.length < rec.squares.length) return { kind: "square", label: `Uncover a square (${rec.squares.length - rec.openAt.length} left)` };
    if (this.open || this.phase === "locked") return { kind: "reveal", label: "Reveal the answer" };
    return null;
  }
  step(s) {
    if (s.kind === "round") this.goRound(s.id);
    else this[s.kind]();
  }
  nextUp() {
    const items = this.items.filter((x) => !this.records.has(x.id) && !this.problem(x));
    const here = items.filter((x) => x.round.id === this.roundId);
    // Carry on after the puzzle on screen, then pick up any that were skipped.
    const cur = this.items.find((x) => x.id === this.cur);
    const x = (cur?.round.id === this.roundId && here.find((y) => y.no > cur.no)) || here[0];
    if (x) return { kind: "ask", label: `Show puzzle ${x.no} of ${x.of}`, id: x.id };
    const at = this.cfg.rounds.findIndex((r) => r.id === this.roundId);
    const rounds = [...this.cfg.rounds.slice(at + 1), ...this.cfg.rounds.slice(0, at + 1)];
    const r = rounds.find((q) => items.some((y) => y.round.id === q.id));
    return r ? { kind: "round", label: `Start the ${r.name}`, id: r.id } : null;
  }

  publicState() {
    const s = super.publicState();
    if (this.phase === "round") {
      const rounds = this.cfg.rounds.filter((r) => r.items.length);
      const i = rounds.findIndex((r) => r.id === this.roundId);
      s.round = { name: rounds[i]?.name ?? "", no: i + 1, of: rounds.length, items: rounds[i]?.items.length ?? 0 };
    }
    return s;
  }
  rules() {
    const c = this.cfg;
    return [
      "Work out the <b>answer</b> from the picture or emojis",
      "Type your guess in chat. <b>Guess as often</b> as you like",
      c.early ? "The <b>fewer squares</b> uncovered, the more points you get" : "A right answer scores points",
      c.who === "window" ? `Once someone gets it, you have <b>${c.window} seconds</b> to lock in yours` : c.who === "first" ? (c.firstN === 1 ? "Only the <b>first</b> right answer scores" : `The <b>first ${c.firstN}</b> to get it score`) : "<b>Everyone</b> who gets it in time scores",
    ];
  }
  playState(rec) {
    const q = rec.q, rev = this.phase === "reveal", n = rec.squares.length;
    return {
      game: "catchphrase", id: q.id, round: q.round.name, no: q.no, of: q.of,
      kind: q.kind, emoji: q.kind === "emoji" ? q.emoji : "", image: q.kind === "picture" ? q.image : "", w: q.w || 4, h: q.h || 3,
      grid: n ? q.round.grid : 0, squares: rev ? rec.squares : rec.squares.slice(0, rec.openAt.length),
      blanks: rev || !this.cfg.blanks ? null : blanks(q.answer, new Set(rec.hints)),
      letters: letterCount(q.answer),
      clue: q.clue,
      worth: this.worthAt(rec, Date.now()) * this.mult(rec),
      paused: this.paused && this.phase === "play",
      closing: !!rec.closing && this.phase === "play",
      right: rec.right.size,
      names: [...rec.right.keys()].slice(0, 6).map((id) => this.players.get(id)?.name ?? ""),
      answer: rev ? q.answer : null,
    };
  }
  hostPlay(rec) {
    return {
      q: rec.q, left: rec.squares.length - rec.openAt.length, total: rec.squares.length, revealed: rec.revealed, byHand: !rec.q.round.every && rec.squares.length > 0,
      feed: [...rec.right].reverse().slice(0, 40).map(([id, x]) => ({ id, name: this.players.get(id)?.name ?? "", points: x.worth * this.mult(rec), team: this.teams.of(id)?.name ?? "" })),
    };
  }
}
