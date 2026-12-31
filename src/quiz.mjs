// The quiz itself: questions, the answer window, reading answers from chat, and scoring.
//
// Fairness rules (shown to viewers on the "How to play" screen):
//  * Everyone who answers correctly gets the point — it is never a race. Viewers see the stream
//    a few seconds late (and by different amounts), so speed would favour fast connections.
//  * Only a viewer's FIRST answer to each question counts; changing it later is ignored, so
//    typing every letter in turn only ever counts the first one.
//  * A question is shown on its own first ("ready"), so the host can read it out; the answers
//    appear and the timer starts only when the host presses Start. Nothing typed before then counts.
//  * Answers keep being accepted for a few seconds after the timer ends ("stream delay
//    allowance"), because viewers see the countdown reach zero later than the host does.
//  * The answer counts are hidden until the reveal, so nobody just copies the crowd.
//  * Double points: while the host has it on, every question asked is worth twice its points.

import { Teams, defaultTeams } from "./games/teams.mjs";
import { TieBreaker } from "./games/tiebreak.mjs";

export const LETTERS = ["A", "B", "C", "D"];

/** Read an answer out of a chat message, or null if it isn't one. */
export function parseAnswer(text, q) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (q.type === "number") {
    // "42", "about 42", "42!", "1,250" — the first number in the message.
    const m = t.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : null;
  }
  // Choice: the message is just the letter, maybe with punctuation / an emoji: "b", "B!", "(c)", "a 🎄".
  // The whole message must be the letter: "a lot of fun" is chat, not an answer.
  const m = t.match(/^[\s("'*[]*([a-d])[^\p{L}\p{N}]*$/iu);
  if (!m) return null;
  const i = LETTERS.indexOf(m[1].toUpperCase());
  return i >= 0 && i < q.answers.length ? i : null;
}

export class Quiz {
  constructor({ onChange, teams = defaultTeams() }) {
    this.teams = new Teams(teams);
    this.tie = new TieBreaker(this);
    this.onChange = onChange;
    this.questions = [];
    this.settings = { seconds: 20, delaySeconds: 6 };
    this.resetAll();
  }

  resetAll() {
    clearTimeout(this.timer);
    /** Viewers seen answering. Points are NOT stored here: they're worked out from the answers
     *  (see totals()), so going back, re-asking or fixing an answer can never double-count. */
    this.teams.bonus = {};
    this.tie.reset();
    this.players = new Map(); // id -> { id, name, avatar, bonus }
    /** One record per asked question, in the order asked. */
    this.records = new Map(); // qid -> { q, answers: Map(id -> {value, at, late}), revealed }
    this.order = [];
    this.cur = null; // qid on screen (or last shown)
    this.phase = "hidden"; // hidden | intro | ready | question | checking | locked | reveal | tie | final
    this.openedAt = this.endsAt = this.acceptUntil = 0;
    this.recent = []; // latest answerers' names, for the overlay's pop-ups
    this.boardVisible = true;
    this.double = false; // double points round: questions asked while it's on score ×2
  }

  changed() {
    this.onChange?.();
  }

  get rec() {
    return this.cur ? this.records.get(this.cur) : null;
  }
  get open() {
    return this.phase === "question" || this.phase === "checking";
  }

  player(id, name, avatar) {
    let p = this.players.get(id);
    if (!p) this.players.set(id, (p = { id, name, avatar: avatar ?? null, bonus: 0 }));
    else {
      if (name) p.name = name;
      if (avatar) p.avatar = avatar;
    }
    return p;
  }

  /* ---------------- scoring (always worked out from the answers) ---------------- */

  winners(rec) {
    const q = rec.q;
    const list = [...rec.answers.entries()];
    if (q.type === "number") {
      const target = Number(q.correct);
      let best = Infinity;
      for (const [, a] of list) best = Math.min(best, Math.abs(a.value - target));
      return { ids: list.filter(([, a]) => Math.abs(a.value - target) === best).map(([id]) => id), distance: best };
    }
    return { ids: list.filter(([, a]) => a.value === Number(q.correct)).map(([id]) => id) };
  }

  result(rec) {
    const q = rec.q;
    const w = this.winners(rec);
    const counts = q.type === "number" ? [] : q.answers.map(() => 0);
    if (q.type !== "number") for (const a of rec.answers.values()) counts[a.value]++;
    return {
      total: rec.answers.size,
      correctCount: w.ids.length,
      counts,
      closest: q.type === "number" && w.ids.length ? { distance: w.distance, exact: w.distance === 0 } : null,
      winners: w.ids.map((id) => this.players.get(id)?.name ?? id),
      points: this.pointsFor(rec),
    };
  }

  /** What a right answer to this asked question is worth (its points, doubled in a double round). */
  pointsFor(rec) {
    return Math.max(1, Number(rec.q.points) || 1) * (rec.mult || 1);
  }

  totals() {
    const t = new Map();
    for (const p of this.players.values()) t.set(p.id, { id: p.id, name: p.name, avatar: p.avatar, points: p.bonus || 0, correct: 0, answered: 0 });
    for (const rec of this.records.values()) {
      if (!rec.revealed) continue;
      for (const id of rec.answers.keys()) t.get(id) && t.get(id).answered++;
      const pts = this.pointsFor(rec);
      for (const id of this.winners(rec).ids) {
        const x = t.get(id);
        if (x) {
          x.points += pts;
          x.correct++;
        }
      }
    }
    return t;
  }

  leaderboard(limit = 10) {
    const list = [...this.totals().values()].filter((p) => p.answered > 0 || p.points !== 0);
    list.sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name));
    return this.tie.rank(list, "player").slice(0, limit);
  }
  teamBoard() {
    return this.teams.on ? this.tie.rank(this.teams.scores(this.totals()), "team") : null;
  }
  tieRows() {
    const teams = this.teamBoard();
    return teams ? { kind: "team", rows: teams } : { kind: "player", rows: this.leaderboard(Infinity) };
  }

  /* ---------------- host actions ---------------- */

  stopTimer() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  /** Close answering on the question that's open (keeps its answers). */
  lock() {
    if (this.phase === "tie") return this.tie.lock();
    if (!this.open) return;
    this.stopTimer();
    const now = Date.now();
    this.acceptUntil = Math.min(this.acceptUntil, now);
    this.endsAt = Math.min(this.endsAt, now);
    this.phase = "locked";
    this.changed();
  }

  /** Put question `index` on screen on its own (no answers yet, answering closed), so the host
   *  can read it out. start() then shows the answers and starts the timer. Asking a question
   *  again starts it afresh. */
  ask(index) {
    const q = this.questions[index];
    if (!q) throw new Error("There's no question there.");
    this.lock();
    this.tie.leave();
    this.stopTimer();
    if (this.records.has(q.id)) this.discard(q.id);
    this.records.set(q.id, { q: JSON.parse(JSON.stringify(q)), answers: new Map(), revealed: false, mult: this.double ? 2 : 1 });
    this.order.push(q.id);
    this.cur = q.id;
    this.recent = [];
    this.openedAt = this.endsAt = this.acceptUntil = 0;
    this.phase = "ready";
    this.changed();
  }

  /** Show the answers and open answering with the countdown. */
  start() {
    const rec = this.rec;
    if (!rec || this.phase !== "ready") throw new Error("Ask a question first.");
    const q = rec.q;
    const seconds = Math.max(5, Math.min(120, Number(q.seconds) || this.settings.seconds || 20));
    const delay = Math.max(0, Math.min(30, Number(this.settings.delaySeconds) || 0));
    this.openedAt = Date.now();
    this.endsAt = this.openedAt + seconds * 1000;
    this.acceptUntil = this.endsAt + delay * 1000;
    this.phase = "question";
    // Countdown ends → "checking" (still taking late answers for the stream delay) → locked.
    this.timer = setTimeout(() => {
      this.phase = "checking";
      this.changed();
      this.timer = setTimeout(() => this.lock(), delay * 1000);
    }, seconds * 1000);
    this.changed();
  }

  discard(qid) {
    this.records.delete(qid);
    this.order = this.order.filter((x) => x !== qid);
    if (this.cur === qid) this.cur = null;
  }

  /** Show the right answer; everyone who got it gets the points. */
  reveal() {
    const rec = this.rec;
    if (!rec) throw new Error("Ask a question first.");
    this.lock();
    rec.revealed = true;
    this.phase = "reveal";
    this.changed();
  }

  show(phase) {
    if (!["hidden", "intro", "teams", "final"].includes(phase)) throw new Error("Unknown screen.");
    if (phase === "teams" && !this.teams.on) throw new Error("Turn teams on first.");
    this.lock();
    this.tie.leave();
    this.phase = phase;
    this.teams.events = [];
    this.changed();
  }

  /** Turn the double points round on or off. It applies to the question on screen too, as long as
   *  its answer hasn't been revealed yet. */
  setDouble(on) {
    this.double = !!on;
    const rec = this.rec;
    if (rec && !rec.revealed) rec.mult = this.double ? 2 : 1;
    this.changed();
  }

  setBoard(visible) {
    this.boardVisible = !!visible;
    this.changed();
  }

  /** The next question in the list (after the one on screen) that hasn't been asked yet. */
  nextUnasked() {
    const n = this.questions.length;
    const start = this.cur ? this.questions.findIndex((q) => q.id === this.cur) : -1;
    for (let k = 1; k <= n; k++) {
      const i = (((start + k) % n) + n) % n;
      if (!this.records.has(this.questions[i].id)) return i;
    }
    return -1;
  }

  /** What "Next" will do, in words (for the host page button). */
  nextStep() {
    if (this.phase === "tie") return this.tie.nextStep();
    const rec = this.rec;
    if (rec && this.phase === "ready") return { kind: "start", label: "Start timer" };
    if (rec && (this.open || this.phase === "locked")) return { kind: "reveal", label: "Reveal answer" };
    if (rec && this.phase === "reveal") {
      const at = this.order.indexOf(this.cur);
      if (at >= 0 && at < this.order.length - 1) return { kind: "view", label: "Show the next question again", qid: this.order[at + 1] };
    }
    if (this.phase === "hidden" && this.order.length === 0) return { kind: "intro", label: "Show “How to play”" };
    if (this.teams.on && this.phase === "intro" && this.order.length === 0) return { kind: "teams", label: "Let people join the teams" };
    const i = this.nextUnasked();
    if (i >= 0) return { kind: "ask", label: this.order.length ? `Next question (${i + 1})` : `Show question ${i + 1}`, index: i };
    const tie = this.order.length ? this.tie.offer() : null;
    if (tie) return tie;
    if (this.phase !== "final") return { kind: "final", label: "Show final results 🏆" };
    return { kind: "none", label: "That's the end of the quiz" };
  }

  prevStep() {
    if (this.phase === "tie") return { kind: "cancelTie", label: "Cancel the tie-breaker" };
    const rec = this.rec;
    const at = this.order.indexOf(this.cur);
    if (rec && (this.open || this.phase === "ready")) return { kind: "cancel", label: "Cancel this question" };
    if (rec && this.phase === "reveal") return { kind: "unreveal", label: "Back to the question" };
    if (this.phase === "final" && this.order.length) return { kind: "view-answer", label: "Back to the last answer", qid: this.order[this.order.length - 1] };
    if (rec && this.phase === "locked" && at > 0) return { kind: "view-answer", label: "Back to the previous answer", qid: this.order[at - 1] };
    if (this.phase === "teams") return { kind: "intro", label: "Back to “How to play”" };
    if (this.phase !== "hidden" && this.phase !== "intro" && this.order.length === 0) return { kind: "intro", label: "Back to “How to play”" };
    if (this.phase === "intro") return { kind: "hide", label: "Hide the quiz" };
    if (this.phase === "locked" && at === 0) return { kind: "intro", label: "Back to “How to play”" };
    return { kind: "none", label: "Nothing before this" };
  }

  next() {
    const s = this.nextStep();
    if (s.kind.startsWith("tie")) return this.tie.step(s.kind);
    if (s.kind === "start") this.start();
    else if (s.kind === "reveal") this.reveal();
    else if (s.kind === "view") this.view(s.qid, "locked");
    else if (s.kind === "intro" || s.kind === "teams") this.show(s.kind);
    else if (s.kind === "ask") this.ask(s.index);
    else if (s.kind === "final") this.show("final");
  }

  prev() {
    const s = this.prevStep();
    if (s.kind === "cancelTie") {
      this.tie.cancel();
      this.view(this.order.at(-1), "reveal");
    } else if (s.kind === "cancel") {
      // Throw away this question's answers, as if it was never asked.
      this.stopTimer();
      const qid = this.cur;
      const before = this.order[this.order.indexOf(qid) - 1];
      this.discard(qid);
      if (before) this.view(before, "reveal");
      else this.show("intro");
    } else if (s.kind === "unreveal") this.view(this.cur, "locked");
    else if (s.kind === "view-answer") this.view(s.qid, "reveal");
    else if (s.kind === "intro") this.show("intro");
    else if (s.kind === "hide") this.show("hidden");
  }

  /** Show an already-asked question again (answering stays closed). */
  view(qid, phase) {
    const rec = this.records.get(qid);
    if (!rec) return;
    this.lock();
    this.tie.leave();
    this.stopTimer();
    this.cur = qid;
    this.recent = [];
    if (phase === "reveal") rec.revealed = true;
    this.phase = phase;
    this.changed();
  }

  /** Fix the right answer of the question on screen (scores follow automatically). */
  rescore(correct) {
    const rec = this.rec;
    if (!rec) return;
    rec.q.correct = rec.q.type === "number" ? Number(correct) : Number(correct);
    this.changed();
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

  /* ---------------- chat ---------------- */

  chat({ id, name, avatar, text }) {
    if (id && this.phase === "tie") return this.tie.chat({ id, name, avatar, text });
    if (id && this.teams.on) {
      const joined = this.teams.chat({ id, name, avatar, text }, this.phase === "teams");
      if (joined) {
        this.changed();
        return joined;
      }
    }
    const rec = this.rec;
    if (!id || !rec || !this.open) return null;
    const now = Date.now();
    if (now > this.acceptUntil) return null;
    const value = parseAnswer(text, rec.q);
    if (value === null) return null;
    if (rec.answers.has(id)) return { kind: "repeat", name }; // only the first answer counts
    this.player(id, name, avatar);
    this.teams.place({ id, name, avatar });
    rec.answers.set(id, { value, at: now, late: now > this.endsAt });
    this.recent.unshift(name);
    if (this.recent.length > 6) this.recent.length = 6;
    this.changed();
    return { kind: "answer", name, label: rec.q.type === "number" ? String(value) : LETTERS[value] };
  }

  /* ---------------- views ---------------- */

  /** What the overlay (so every viewer) sees. Never includes the right answer before the reveal. */
  publicState() {
    const rec = this.rec;
    const q = rec?.q;
    const onQ = ["ready", "question", "checking", "locked", "reveal"].includes(this.phase) && q;
    const ready = this.phase === "ready"; // the answers stay hidden until the timer starts
    const people = this.leaderboard(10).filter((p) => p.points > 0);
    const teams = this.teamBoard();
    const board = teams ?? people;
    const slim = ({ id, rank, name, avatar, points, color }) => ({ k: id, rank, name, avatar, points, color });
    return {
      isTeams: !!teams,
      tie: this.tie.publicState(),
      more: Math.max(0, (teams?.length ?? 0) - 5),
      lobby: this.phase === "teams" ? this.teams.lobby() : null,
      teamEvents: this.phase === "teams" ? this.teams.events.slice(0, 3) : [],
      mvp: this.phase === "final" && teams && people.length ? { name: people[0].name, points: people[0].points } : null,
      phase: this.phase,
      number: q ? this.questions.findIndex((x) => x.id === q.id) + 1 || this.order.indexOf(q.id) + 1 : 0,
      count: this.questions.length,
      question: onQ ? { id: q.id, type: q.type, text: q.text, answers: q.type === "number" || ready ? [] : q.answers, unit: q.unit || "", points: this.pointsFor(rec), double: (rec.mult || 1) > 1 } : null,
      endsAt: this.open ? this.endsAt : 0,
      seconds: Math.round((this.endsAt - this.openedAt) / 1000),
      answerCount: rec ? rec.answers.size : 0,
      recent: this.open ? this.recent.slice(0, 3) : [],
      reveal: this.phase === "reveal" && rec ? { correct: q.correct, ...this.result(rec), winners: this.result(rec).winners.slice(0, 6) } : null,
      board: this.boardVisible && this.phase !== "hidden" && this.phase !== "final" ? board.slice(0, 5).map(slim) : null,
      final: this.phase === "final" ? board.slice(0, 10).map(slim) : null,
    };
  }

  hostState() {
    const rec = this.rec;
    const answers = rec ? [...rec.answers.entries()] : [];
    return {
      ...this.publicState(),
      boardVisible: this.boardVisible,
      double: this.double,
      acceptUntil: this.acceptUntil,
      endsAtHost: this.endsAt,
      current: rec ? rec.q : null,
      revealed: !!rec?.revealed,
      qIndex: rec ? this.questions.findIndex((x) => x.id === rec.q.id) : -1,
      liveCounts: rec && rec.q.type !== "number" ? rec.q.answers.map((_, i) => answers.filter(([, a]) => a.value === i).length) : null,
      feed: answers
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, 30)
        .map(([id, a]) => ({ name: this.players.get(id)?.name ?? id, label: rec.q.type === "number" ? String(a.value) : LETTERS[a.value], late: a.late })),
      result: rec ? this.result(rec) : null,
      asked: [...this.records.keys()],
      table: this.leaderboard(100000).map((p) => ({ ...p, team: this.teams.of(p.id)?.id ?? "" })),
      teamTable: this.teamBoard(),
      level: this.tie.pending().map((g) => ({ rank: g.rank, names: g.list.map((p) => p.name) })),
      members: this.teams.on ? [...this.teams.members.entries()].map(([id, m]) => ({ id, name: m.name, team: m.team })) : [],
      players: Math.max(this.players.size, this.teams.on ? this.teams.members.size : 0),
      next: this.nextStep(),
      prev: this.prevStep(),
    };
  }

  toJSON() {
    return {
      players: [...this.players.values()],
      records: this.order.map((qid) => {
        const r = this.records.get(qid);
        return { q: r.q, revealed: r.revealed, mult: r.mult || 1, answers: [...r.answers.entries()] };
      }),
      cur: this.cur,
      teams: this.teams.toJSON(),
      ties: this.tie.toJSON(),
    };
  }

  restore(saved) {
    this.teams.restore(saved?.teams);
    this.tie.restore(saved?.ties);
    if (!saved || !Array.isArray(saved.records)) return; // (older save files are ignored)
    for (const p of saved.players ?? []) this.players.set(p.id, { id: p.id, name: p.name, avatar: p.avatar ?? null, bonus: p.bonus || 0 });
    for (const r of saved.records) {
      this.records.set(r.q.id, { q: r.q, revealed: !!r.revealed, mult: r.mult === 2 ? 2 : 1, answers: new Map(r.answers) });
      this.order.push(r.q.id);
    }
    this.cur = saved.cur && this.records.has(saved.cur) ? saved.cur : null;
  }
}
