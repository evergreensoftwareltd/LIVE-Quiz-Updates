// Survey Says: a question, and a board of hidden answers worth what the survey says.
//   live:   shout-outs. An answer flips over as soon as someone types it. Everyone who typed it
//           before they could have seen it flip scores it too.
//   lockin: everyone answers in secret, then the host flips the board one at a time.
//   turns:  teams take turns. A team's most popular answer is its guess; too many wrong and it's out.
// Points always count from the moment an answer is face up.
import { Game } from "./game.mjs";
import { matchAny, norm } from "./text.mjs";

const FLIP_GAP = 2500; // ms between flips, so a rush of answers can still be read

export class Survey extends Game {
  one = "survey";
  noun = "a survey";

  get items() {
    return this.cfg.surveys.map((s, i) => ({ ...s, no: i + 1, of: this.cfg.surveys.length }));
  }
  problem(s) {
    if (!String(s.text).trim()) return "This survey has no question yet.";
    if (s.answers.filter((a) => a.text.trim()).length < 2) return "This survey needs at least 2 answers.";
    return null;
  }
  fresh(s) {
    if (this.cfg.mode === "turns") {
      if (!this.teams.on) throw new Error("Team turns needs teams: turn them on in the Teams tab, or pick another way to play in Options.");
      if (!this.teams.members.size) throw new Error("Nobody has joined a team yet. Press “Join the teams” first.");
    }
    return { mode: this.cfg.mode, shown: s.answers.map(() => 0), last: -1, guesses: new Map(), strikes: {}, won: {}, turn: null, turnNo: 0 };
  }
  packRecord(r) {
    return { guesses: [...r.guesses], turn: r.turn ? { ...r.turn, votes: [...r.turn.votes] } : null };
  }
  unpackRecord(r) {
    return { guesses: new Map(r.guesses), turn: r.turn ? { ...r.turn, votes: new Map(r.turn.votes) } : null };
  }
  faceUp(rec, i) {
    return rec.shown[i] > 0 && rec.shown[i] <= Date.now();
  }
  allShown(rec) {
    return rec.shown.every((t) => t > 0);
  }

  /* ---------- playing ---------- */
  start() {
    const rec = this.rec;
    if (!rec || this.phase !== "ready") throw new Error("Show a survey first.");
    rec.started = true;
    if (rec.mode === "turns") return this.nextTurn();
    this.begin(this.cfg.seconds);
  }
  begin(seconds) {
    this.phase = "play";
    this.openedAt = Date.now();
    this.countdown(seconds * 1000);
    this.changed();
  }
  find(rec, text) {
    let best = -1, score = 0;
    rec.q.answers.forEach((a, i) => {
      const s = matchAny(text, [a.text, ...a.alts], { spelling: this.cfg.spelling, short: true });
      if (s > score) { score = s; best = i; }
    });
    return best;
  }

  guess(m, now) {
    const rec = this.rec;
    if (rec.mode === "turns") return this.vote(rec, m, now);
    const whole = this.find(rec, m.text);
    // "keys, gloves, tissues" is three answers.
    const parts = whole >= 0 && !/[,;\n]/.test(m.text) ? [whole] : String(m.text).split(/[,;/\n]+/).slice(0, 10).map((p) => this.find(rec, p));
    const hits = [...new Set(parts.filter((i) => i >= 0))];
    if (!hits.length) {
      this.wrong(rec, m, {});
      return { kind: "wrong", name: m.name };
    }
    let r = null;
    for (const i of hits) {
      const x = this.hit(rec, m, i, now);
      if (!r || x.kind === "answer") r = x;
    }
    return r;
  }
  hit(rec, m, i, at) {
    const label = rec.q.answers[i].text;
    const g = rec.guesses.get(m.id) ?? { hits: [] };
    if (g.hits.some((h) => h.i === i)) return { kind: "repeat", name: m.name, label };
    if (this.cfg.perPlayer && g.hits.length >= this.cfg.perPlayer) return { kind: "max", name: m.name };
    // Too late once the flip has reached viewers' screens.
    if (rec.mode === "live" && rec.shown[i] && at > rec.shown[i] + this.delay) return { kind: "late", name: m.name, label };
    g.hits.push({ i, at });
    rec.guesses.set(m.id, g);
    this.player(m);
    this.teams.place(m);
    const color = this.teams.of(m.id)?.color ?? null;
    if (rec.mode === "lockin") this.pop(m.name, "answered", color);
    else if (!rec.shown[i]) {
      if (this.open) this.flipLive(rec, i);
      this.pop(m.name, "got one!", color); // (not which: it may not have flipped yet)
    }
    return { kind: "answer", name: m.name, label };
  }
  flipLive(rec, i) {
    const now = Date.now();
    rec.shown[i] = Math.max(now, Math.max(0, ...rec.shown) + FLIP_GAP);
    rec.last = i;
    if (rec.shown[i] > now) this.after(rec.shown[i] - now, () => this.changed());
    if (this.allShown(rec)) {
      // The whole board is up: leave just long enough for viewers a few seconds behind.
      const end = Math.max(...rec.shown) + this.delay;
      this.stopTimers();
      this.phase = "checking";
      this.endsAt = end;
      this.acceptUntil = end;
      for (const t of rec.shown) if (t > now) this.after(t - now, () => this.changed());
      this.after(end - now, () => this.lock());
    }
  }
  lock() {
    const rec = this.rec, was = this.open;
    // A flip still waiting its turn happens now.
    if (was && rec) rec.shown = rec.shown.map((t) => (t > Date.now() ? Date.now() : t));
    super.lock();
    if (was && rec?.mode === "live" && this.allShown(rec)) this.finish();
  }

  /** The host turns an answer over (any time). */
  flip(i) {
    const rec = this.rec;
    if (!rec || !(i in rec.shown)) return;
    if (this.phase === "ready") throw new Error("Start the round first.");
    if (rec.shown[i]) return;
    if (rec.mode === "lockin" && this.open) throw new Error("Wait until the time is up (or stop the timer) before flipping answers.");
    rec.shown[i] = Date.now();
    rec.last = i;
    if (this.allShown(rec)) {
      if (!this.open) this.finish();
      else if (rec.mode === "live") return this.lock();
    }
    this.changed();
  }
  flipNext() {
    // The smallest answer first, so the top one comes last.
    const rec = this.rec;
    const i = rec.q.answers.map((a, k) => [a.points, k]).filter(([, k]) => !rec.shown[k]).sort((a, b) => a[0] - b[0] || b[1] - a[1])[0]?.[1];
    if (i !== undefined) this.flip(i);
  }
  finish() {
    const rec = this.rec;
    this.stopTimers();
    rec.shown = rec.shown.map((t) => t || Date.now());
    rec.revealed = true;
    this.phase = "reveal";
    this.changed();
  }
  reveal() {
    if (!this.rec) throw new Error("Show a survey first.");
    this.lock();
    this.finish();
  }

  /* ---------- team turns ---------- */
  alive(rec) {
    const c = this.teams.counts();
    return this.teams.cfg.list.filter((t) => c.get(t.id) > 0 && (rec.strikes[t.id] || 0) < this.cfg.strikes);
  }
  nextTurn() {
    const rec = this.rec;
    const alive = this.alive(rec);
    if (!alive.length || this.allShown(rec)) return this.finish();
    const list = this.teams.cfg.list;
    // A different team goes first in each survey.
    let from = rec.turn ? list.findIndex((t) => t.id === rec.turn.team) : (this.order.length - 2 + list.length) % list.length;
    let team = null;
    for (let k = 1; k <= list.length && !team; k++) {
      const t = list[(from + k) % list.length];
      if (alive.includes(t)) team = t;
    }
    rec.turn = { team: team.id, votes: new Map(), result: null };
    rec.turnNo++;
    rec.wrong.clear();
    this.recent = [];
    this.begin(this.cfg.turnSeconds);
  }
  vote(rec, m, at) {
    const t = rec.turn;
    const i = this.find(rec, m.text);
    if (i < 0 && norm(m.text).split(" ").length > 4) return null; // just chatting
    if (!this.teams.of(m.id)) this.teams.place(m);
    if (this.teams.of(m.id)?.id !== t.team) return { kind: "notyou", name: m.name };
    if (t.votes.has(m.id)) return { kind: "repeat", name: m.name };
    if (i >= 0 && rec.shown[i]) return { kind: "late", name: m.name, label: rec.q.answers[i].text };
    const key = i >= 0 ? `#${i}` : norm(m.text);
    if (!key) return null;
    this.player(m);
    t.votes.set(m.id, { i, key, text: i >= 0 ? rec.q.answers[i].text : String(m.text).trim().slice(0, 40), at });
    if (i < 0) this.wrong(rec, m, {});
    this.pop(m.name, "answered", this.teams.of(m.id)?.color ?? null);
    return { kind: "answer", name: m.name, label: t.votes.get(m.id).text };
  }
  tally(turn) {
    const by = new Map();
    for (const v of turn.votes.values()) {
      const x = by.get(v.key) ?? { i: v.i, key: v.key, text: v.text, n: 0, at: v.at };
      x.n++;
      by.set(v.key, x);
    }
    return [...by.values()].sort((a, b) => b.n - a.n || (b.i >= 0) - (a.i >= 0) || a.at - b.at);
  }
  /** "Survey says…": is the team's most popular answer on the board? */
  check() {
    const rec = this.rec, t = rec?.turn;
    if (!t || t.result) return;
    this.lock();
    const top = this.tally(t)[0];
    const ok = !!top && top.i >= 0;
    t.result = { ok, i: ok ? top.i : -1, text: top?.text ?? "No answer", n: top?.n ?? 0 };
    if (ok) {
      rec.shown[top.i] = Date.now();
      rec.last = top.i;
      rec.won[top.i] = t.team;
    } else rec.strikes[t.team] = (rec.strikes[t.team] || 0) + 1;
    this.changed();
  }

  /** The host counts a "wrong" answer as one that's on the board. */
  accept({ key, i }) {
    const rec = this.rec, w = rec?.wrong.get(key);
    if (!w) throw new Error("That guess isn't there any more.");
    const a = rec.q.answers[i];
    if (!a) throw new Error("Pick which answer it counts as.");
    rec.wrong.delete(key);
    a.alts.push(w.text);
    const saved = this.cfg.surveys.find((s) => s.id === rec.q.id)?.answers[i];
    if (saved && saved.text === a.text) saved.alts = [...saved.alts, w.text].slice(0, 30);
    if (rec.mode === "turns") {
      for (const v of rec.turn?.votes.values() ?? []) if (v.key === key && !rec.shown[i]) Object.assign(v, { i, key: `#${i}`, text: a.text });
      const res = rec.turn?.result;
      if (res && !res.ok) {
        // Take the strike back and look again.
        rec.strikes[rec.turn.team]--;
        rec.turn.result = null;
        this.check();
      }
    } else for (const [id, x] of w.who) this.hit(rec, { id, name: x.name, avatar: x.avatar }, i, x.at);
    this.changed();
  }

  /* ---------- scores ---------- */
  earned(rec) {
    const out = new Map();
    for (const [id, g] of rec.guesses) {
      let p = 0;
      for (const h of g.hits) if (this.faceUp(rec, h.i)) p += rec.q.answers[h.i].points;
      if (p) out.set(id, p * this.mult(rec));
    }
    return [...out];
  }
  teamWins() {
    const w = {};
    for (const rec of this.records.values()) for (const [i, team] of Object.entries(rec.won)) w[team] = (w[team] ?? 0) + rec.q.answers[i].points * this.mult(rec);
    return w;
  }

  /* ---------- steps and screens ---------- */
  playStep(rec) {
    if (this.phase === "ready") return { kind: "start", label: rec.mode === "turns" ? "Start the first team's turn" : "Start the timer" };
    if (this.phase === "reveal") return null;
    if (rec.mode === "turns") {
      if (!rec.turn) return { kind: "nextTurn", label: "Start the first team's turn" };
      if (!rec.turn.result) return { kind: "check", label: "Survey says…!" };
      if (this.allShown(rec) || !this.alive(rec).length) return { kind: "finish", label: "Show the full board" };
      return { kind: "nextTurn", label: "Next team's turn" };
    }
    const left = rec.shown.filter((t) => !t).length;
    if (rec.mode === "lockin" && left) return { kind: "flipNext", label: `Flip an answer (${left} left)` };
    return { kind: "finish", label: left ? `Show the ${left} nobody got` : "Finish this survey" };
  }
  step(s) {
    this[s.kind]();
  }
  nextUp() {
    const x = this.nextItem();
    return x ? { kind: "ask", label: `Show survey ${x.no} of ${x.of}`, id: x.id } : null;
  }
  rules() {
    const c = this.cfg, most = c.perPlayer ? `You can score up to <b>${c.perPlayer}</b> answer${c.perPlayer === 1 ? "" : "s"} each` : "Get as many answers as you can";
    const first = "We asked a question. Guess the <b>most popular answers</b>";
    if (c.mode === "turns") return [first, "Teams take <b>turns</b>. Type your answer when it's yours", "Your team's <b>most typed</b> answer is its guess", `<b>${c.strikes}</b> wrong and your team is out`];
    if (c.mode === "lockin") return [first, "Type your answers in chat <b>before time runs out</b>", most, "Then we flip the board and see who's right"];
    return [first, "Type an answer. If it's on the board, it <b>flips over</b>", "Get in <b>before it flips</b> and you score it too", most];
  }
  playState(rec) {
    const said = rec.q.answers.map(() => 0);
    for (const g of rec.guesses.values()) for (const h of g.hits) said[h.i]++;
    const t = rec.turn, team = t && this.teams.find(t.team);
    const last = rec.shown.reduce((b, x, i) => (this.faceUp(rec, i) && (b < 0 || x >= rec.shown[b]) ? i : b), -1);
    return {
      game: "survey", id: rec.q.id, no: rec.q.no, of: rec.q.of, text: rec.q.text, mode: rec.mode, last: this.phase === "reveal" ? -1 : last,
      answers: rec.q.answers.map((a, i) => (this.faceUp(rec, i) ? { text: a.text, points: a.points * this.mult(rec), said: rec.mode === "turns" ? null : said[i], by: this.teams.find(rec.won[i])?.color ?? null } : null)),
      left: rec.shown.filter((_, i) => !this.faceUp(rec, i)).length,
      cleared: rec.mode === "live" && this.phase === "checking" && this.allShown(rec),
      count: rec.mode === "turns" ? (t?.votes.size ?? 0) : rec.guesses.size,
      turn: team ? { name: team.name, color: team.color, no: rec.turnNo, strikes: rec.strikes[t.team] || 0, max: this.cfg.strikes, result: t.result } : null,
    };
  }
  hostPlay(rec) {
    const said = rec.q.answers.map(() => 0);
    for (const g of rec.guesses.values()) for (const h of g.hits) said[h.i]++;
    return {
      q: rec.q, revealed: rec.revealed, said, up: rec.shown.map((t) => t > 0), mode: rec.mode,
      votes: rec.turn ? this.tally(rec.turn).slice(0, 6) : [],
      strikes: rec.mode === "turns" ? this.teams.cfg.list.map((t) => ({ name: t.name, color: t.color, n: rec.strikes[t.id] || 0 })) : [],
      feed: [...rec.guesses].flatMap(([id, g]) => g.hits.map((h) => ({ id, at: h.at, name: this.players.get(id)?.name ?? "", label: rec.q.answers[h.i].text, points: rec.q.answers[h.i].points * this.mult(rec), team: this.teams.of(id)?.name ?? "" }))).sort((a, b) => b.at - a.at).slice(0, 40),
    };
  }
}
