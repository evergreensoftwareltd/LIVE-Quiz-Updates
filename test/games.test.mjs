// npm test: matching, teams and scoring for Catchphrase and Survey Says.
import test, { mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { match } from "../src/games/text.mjs";
import { Catchphrase } from "../src/games/catchphrase.mjs";
import { Survey } from "../src/games/survey.mjs";
import { CLEAN } from "../src/games/config.mjs";
import { Quiz } from "../src/quiz.mjs";
import { readNumber } from "../src/games/tiebreak.mjs";

afterEach(() => mock.timers.reset());

// (in small steps: a timer set by another timer is otherwise late in the pretend clock)
const tick = (ms) => { for (let t = 0; t < ms; t += 50) mock.timers.tick(Math.min(50, ms - t)); };
const settings = { delaySeconds: 6, seconds: 20 };
const make = (Kind, g, cfg) => new Kind({ onChange() {}, cfg: CLEAN[g](cfg), settings });
const say = (g, id, text) => g.chat({ id, name: "N" + id, avatar: null, text });
const points = (g) => Object.fromEntries(g.leaderboard().map((p) => [p.id, p.points]));

test("reads guesses", () => {
  const yes = [["lion king", "The Lion King"], ["is it the LION KING??", "The Lion King"], ["lion kng", "The Lion King"], ["the loin king", "The Lion King"], ["piza", "Pizza"], ["oceans 11", "Ocean's Eleven"], ["i think its finding nemo lol", "Finding Nemo"], ["UP!!", "Up"], ["beyonce", "Beyoncé"], ["titanic 🚢", "Titanic"], ["OMG titanic", "Titanic"], ["it", "It"], ["fish & chips", "Fish and chips"]];
  const no = [["toy story 2", "Toy Story 3"], ["toy story", "Toy Story 3"], ["what's up everyone", "Up"], ["shut up", "Up"], ["house", "Horse"], ["hello ryan", "The Lion King"], ["king", "The Lion King"], ["", "Up"], ["😂😂", "Up"], ["a", "A Quiet Place"], ["money", "Honey"]];
  for (const [t, a] of yes) assert.ok(match(t, a) > 0, `${t} should be ${a}`);
  for (const [t, a] of no) assert.equal(match(t, a), 0, `${t} should not be ${a}`);
  assert.equal(match("lion kng", "The Lion King", { spelling: false }), 0);
});

const rounds = [{ id: "r1", name: "Films", grid: 2, every: 5, extra: 10, points: 10, cover: true, items: [{ id: "a", emoji: "🦁👑", answer: "The Lion King" }, { id: "b", emoji: "🎈", answer: "Up" }] }, { id: "r2", name: "Songs", items: [{ id: "c", emoji: "👶🦈", answer: "Baby Shark" }] }];

test("Catchphrase: squares, delay, closing window, rounds and saving", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Catchphrase, "catchphrase", { rounds });
  g.next(); assert.equal(g.phase, "intro");
  g.next(); assert.equal(g.phase, "round");
  g.next(); assert.equal(g.phase, "ready");
  assert.equal(say(g, "1", "lion king"), null, "nothing counts before it starts");
  g.next(); assert.equal(g.phase, "play");
  assert.equal(g.publicState().play.squares.length, 1);
  assert.equal(JSON.stringify(g.publicState()).includes("Lion"), false, "the answer never leaves early");
  tick(5000);
  assert.equal(g.publicState().play.squares.length, 2);
  assert.equal(say(g, "1", "lion king").kind, "answer"); // 6 s behind: still one square on their screen
  assert.equal(say(g, "1", "lion king").kind, "repeat");
  tick(9000);
  assert.equal(g.publicState().play.squares.length, 2, "squares stop once someone has it");
  say(g, "2", "the lion king!");
  tick(1100);
  assert.equal(g.phase, "locked");
  assert.equal(say(g, "3", "lion king"), null);
  assert.deepEqual(points(g), {}, "no points before the reveal");
  g.next(); assert.equal(g.phase, "reveal");
  assert.equal(points(g)["1"], 10);
  assert.ok(points(g)["2"] < 10);
  g.next(); g.next(); say(g, "9", "frozen"); say(g, "4", "balloon house");
  g.pause(true); tick(60000); assert.equal(g.phase, "play"); g.pause(false);
  tick(5000 * 3 + 10000 + 100); assert.equal(g.phase, "checking");
  tick(6000); assert.equal(g.phase, "locked");
  g.accept({ key: "balloon house" });
  g.next(); assert.ok(points(g)["4"] > 0);
  assert.ok(g.cfg.rounds[0].items[1].alts.includes("balloon house"));
  g.next(); assert.equal(g.phase, "round"); assert.equal(g.publicState().round.name, "Songs");
  g.next(); g.next();
  // Closed in the middle and opened again.
  const h = make(Catchphrase, "catchphrase", g.cfg);
  h.restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(points(h), points(g));
  assert.equal(h.phase, "hidden"); h.next(); assert.equal(h.phase, "locked");
  h.next(); h.next(); assert.equal(h.phase, "final");
  mock.timers.reset();
});

test("Catchphrase: first few only, and squares by hand", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Catchphrase, "catchphrase", { who: "first", firstN: 2, rounds: [{ ...rounds[0], every: 0 }] });
  g.ask("a"); g.start(); tick(60000);
  assert.equal(g.publicState().play.squares.length, 1); assert.equal(g.publicState().endsAt, 0);
  g.next(); g.next(); g.next(); assert.equal(g.publicState().play.squares.length, 4); assert.ok(g.publicState().endsAt > 0);
  say(g, "1", "lion king"); say(g, "2", "lion king"); assert.equal(g.phase, "locked"); assert.equal(say(g, "3", "lion king"), null);
  mock.timers.reset();
});

test("Catchphrase: the timer can start by itself, and wrong guesses don't stop you", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Catchphrase, "catchphrase", { autoStart: true, rounds: [{ ...rounds[0], cover: false }] });
  g.next(); g.next(); assert.equal(g.phase, "round");
  g.next(); assert.equal(g.phase, "play"); assert.equal(g.publicState().endsAt, Date.now() + 10000);
  for (const t of ["bambi", "shrek", "cats"]) assert.equal(say(g, "1", t).kind, "wrong");
  assert.equal(say(g, "1", "lion king").kind, "answer");
  g.lock(); g.next(); assert.equal(points(g)["1"], 10);
  g.next(); assert.equal(g.phase, "play", "the next one starts by itself too");
  g.prev(); assert.equal(g.phase, "reveal", "and can be cancelled");
  tick(30000); assert.equal(g.phase, "reveal");
  assert.equal(CLEAN.catchphrase({ title: "x" }, g.cfg).autoStart, true); assert.equal(CLEAN.catchphrase({}).autoStart, false);
});

const surveys = [{ id: "s", text: "Name a pet", answers: [{ text: "Dog", points: 50 }, { text: "Cat", points: 30, alts: ["kitten"] }, { text: "Goldfish", points: 5 }] }];

test("Survey Says: shout-outs", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Survey, "survey", { surveys, seconds: 30 });
  g.ask("s"); g.start();
  say(g, "1", "dog"); say(g, "2", "a cat");
  assert.equal(g.publicState().play.answers.filter(Boolean).length, 1, "flips come one at a time");
  assert.equal(JSON.stringify(g.publicState()).includes("Goldfish"), false);
  tick(2600);
  assert.deepEqual(points(g), { 1: 50, 2: 30 });
  assert.equal(say(g, "3", "DOG!").kind, "answer"); // hasn't seen it flip yet
  tick(7000);
  assert.equal(say(g, "4", "dog").kind, "late");
  assert.equal(say(g, "4", "hamster").kind, "wrong");
  tick(30000); assert.equal(g.phase, "locked");
  g.next(); assert.equal(g.phase, "reveal"); assert.equal(g.publicState().play.answers[2].text, "Goldfish");
  assert.deepEqual(points(g), { 1: 50, 3: 50, 2: 30 });
  g.ask("s"); assert.deepEqual(points(g), {}, "playing it again starts it afresh");
  g.start(); say(g, "1", "dog, cat, goldfish"); tick(20000);
  assert.equal(g.phase, "reveal", "a cleared board ends by itself"); assert.equal(points(g)["1"], 85);
  mock.timers.reset();
});

test("Survey Says: lock in", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Survey, "survey", { surveys, mode: "lockin", seconds: 20, perPlayer: 1 });
  g.ask("s"); g.start(); say(g, "1", "dog"); assert.equal(say(g, "1", "cat").kind, "max"); say(g, "2", "goldfish");
  assert.equal(g.publicState().play.answers.some(Boolean), false);
  assert.throws(() => g.flip(0));
  tick(27000); assert.deepEqual(points(g), {});
  g.next(); assert.deepEqual(points(g), { 2: 5 });
  g.next(); g.next(); assert.equal(g.phase, "reveal"); assert.deepEqual(points(g), { 1: 50, 2: 5 });
  mock.timers.reset();
});

const teams = (n, more) => ({ on: true, list: Array.from({ length: n }, (_, i) => ({ id: "t" + i, name: ["Red", "Blue", "Green"][i] ?? "Team " + (i + 1) })), ...more });

test("Survey Says: team turns", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = make(Survey, "survey", { surveys, mode: "turns", strikes: 1, turnSeconds: 10, teams: teams(2, { join: "pick" }) });
  assert.throws(() => g.ask("s"));
  g.show("teams"); for (const [i, t] of [["1", "red"], ["2", "team red"], ["3", "Red!"], ["4", "2"], ["5", "blue"]]) assert.equal(say(g, i, t).kind, "joined");
  g.ask("s"); g.start();
  assert.equal(g.publicState().play.turn.name, "Red");
  say(g, "1", "hamster"); say(g, "2", "dog"); say(g, "3", "dogs"); assert.equal(say(g, "4", "cat").kind, "notyou");
  tick(16100); g.next();
  assert.deepEqual(g.publicState().play.turn.result, { ok: true, i: 0, text: "Dog", n: 2 });
  g.next(); assert.equal(g.publicState().play.turn.name, "Blue"); say(g, "4", "rabbit"); g.lock(); g.next();
  assert.equal(g.publicState().play.turn.strikes, 1);
  const t = g.hostState().teamTable; assert.equal(t[0].name, "Red"); assert.equal(t[0].points, 50);
  g.next(); assert.equal(g.publicState().play.turn.name, "Red", "Blue is out"); g.lock(); g.next(); g.next(); assert.equal(g.phase, "reveal");
  mock.timers.reset();
});

test("teams: sizes, evening out, full teams, latecomers, averages", () => {
  const g = make(Catchphrase, "catchphrase", { who: "all", rounds: [{ ...rounds[0], every: 0 }], teams: teams(20, { size: 5 }) });
  g.show("teams"); for (let i = 0; i < 101; i++) say(g, "p" + i, "join");
  assert.deepEqual([...new Set(g.teams.counts().values())], [5]); assert.equal(g.teams.members.size, 100);
  g.ask("a"); g.start(); say(g, "p100", "lion king"); say(g, "p0", "lion king"); g.reveal();
  assert.equal(points(g).p100, 10, "no room in a team: still scores"); assert.equal(g.teamBoard().filter((t) => t.points).length, 1);
  g.setCfg({ ...g.cfg, teams: CLEAN.catchphrase({ teams: { list: g.cfg.teams.list.slice(0, 3), score: "average" } }, g.cfg).teams });
  assert.equal(g.teams.members.size, 15); assert.equal(g.teamBoard()[0].points, 2);
  g.stopTimers();
  const q = new Quiz({ onChange() {}, teams: teams(3) }); q.settings = settings; q.questions = [{ id: "q", type: "choice", text: "?", answers: ["x", "y"], correct: 0, points: 1 }];
  q.next(); q.next(); assert.equal(q.phase, "teams"); say(q, "1", "join"); q.next(); q.next(); say(q, "1", "A"); say(q, "2", "a"); q.reveal();
  assert.deepEqual(q.publicState().board.map((t) => [t.name, t.points]), [["Red", 1], ["Blue", 1], ["Green", 0]]);
});

test("odd settings and content are tidied", () => {
  const c = CLEAN.catchphrase({ rounds: [{ grid: 99, items: [{ kind: "picture", image: "../../x.png", answer: "a" }, null, { id: "z" }, { id: "z" }] }], teams: { list: "no" } });
  assert.equal(c.rounds[0].grid, 8); assert.equal(c.rounds[0].items[0].image, ""); assert.notEqual(c.rounds[0].items[2].id, c.rounds[0].items[3].id); assert.equal(c.teams.list.length, 2);
  assert.deepEqual(CLEAN.catchphrase(JSON.parse(JSON.stringify(c)), {}), c, "saving and loading changes nothing");
  const s = CLEAN.survey(); assert.deepEqual(CLEAN.survey(JSON.parse(JSON.stringify(s))), s);
});

/* ---------- tie-breaker ---------- */
const QS = [1, 2, 3].map((n) => ({ id: "q" + n, type: "choice", text: "Q" + n, answers: ["a", "b"], correct: 0, points: 1 }));
/** A quiz where each player gets the given number of questions right. */
const finished = (scores, more = {}, teams) => {
  const g = new Quiz({ teams, onChange() {} }); g.settings = { delaySeconds: 6, seconds: 20, tieBreak: true, tieSeconds: 30, ...more }; g.questions = QS;
  QS.forEach((_, i) => { g.ask(i); g.start(); for (const [id, n] of Object.entries(scores)) say(g, id, n > i ? "A" : "B"); g.reveal(); });
  return g;
};
const spin = (g) => { g.next(); tick(6300); };
const places = (g) => Object.fromEntries(g.leaderboard(99).map((p) => [p.id, p.rank]));

test("Tie-breaker: reads numbers", () => {
  for (const [t, n] of [["437", 437], [" 1 ", 1], ["1000", 1000], ["1,000", 1000], ["i'll go 437!", 437], ["#250", 250], ["007", 7]]) assert.equal(readNumber(t), n, t);
  for (const t of ["0", "1001", "-5", "4.5", "300 or 400", "hello", "", "good luck to the 3 of you guys", "99999999999"]) assert.equal(readNumber(t), null, t);
});

test("Tie-breaker: only the level people play, closest takes the place", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = finished({ a: 3, b: 2, c: 1, d: 1, e: 0 });
  assert.deepEqual(places(g), { a: 1, b: 2, c: 3, d: 3, e: 5 });
  assert.equal(g.nextStep().kind, "tie"); assert.match(g.nextStep().label, /3rd \(2 people/);
  g.next(); assert.equal(g.phase, "tie"); assert.equal(say(g, "c", "5"), null, "not open yet");
  g.next(); assert.equal(g.publicState().tie.phase, "play");
  assert.equal(say(g, "a", "500"), null); assert.equal(say(g, "zz", "500"), null, "strangers are ignored");
  assert.equal(say(g, "c", "go on!"), null);
  assert.equal(say(g, "c", "1").kind, "answer"); assert.equal(say(g, "c", "900").kind, "repeat", "first number counts");
  assert.equal(say(g, "d", "1").kind, "taken"); assert.equal(g.publicState().tie.list.find((p) => p.k === "d").taken, 1);
  assert.equal(g.publicState().tie.number, null);
  say(g, "d", "1000"); assert.equal(g.publicState().tie.stage, "locked", "everyone's in, so no waiting");
  g.next(); assert.equal(g.publicState().tie.number, null, "the number isn't sent until it lands");
  g.next(); assert.equal(g.publicState().tie.stage, "roll", "pressing again does nothing");
  tick(6300);
  const t = g.publicState().tie, win = t.number <= 500 ? "c" : "d";
  assert.equal(t.stage, "result"); assert.ok(t.number >= 1 && t.number <= 1000);
  assert.equal(t.list[0].k, win); assert.deepEqual(t.list.map((p) => p.place), ["3rd", "4th"]);
  assert.equal(places(g)[win], 3); assert.equal(points(g).c, points(g).d, "points don't change");
  assert.equal(g.nextStep().kind, "final"); g.next();
  assert.equal(g.publicState().final[2].k, win);
  // Saved and opened again; then the scores change and it stops applying.
  const h = new Quiz({ onChange() {} }); h.settings = g.settings; h.questions = QS;
  h.restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(places(h), places(g));
  g.adjustPoints(win === "c" ? "d" : "c", 1); assert.equal(places(g)[win], 4);
});

test("Tie-breaker: several ties, off, nobody guessing, cancelling, late numbers", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  assert.equal(finished({ a: 2, b: 2 }, { tieBreak: false }).nextStep().kind, "final");
  assert.equal(finished({ a: 3, b: 2, c: 1 }).nextStep().kind, "final", "nobody level");
  assert.equal(finished({ a: 3, b: 3, c: 3, d: 2, e: 2 }).tie.pending().length, 1, "4th doesn't matter");
  const g = finished({ a: 3, b: 3, c: 1, d: 1, e: 1 });
  g.next(); assert.equal(g.publicState().tie.place, "3rd", "lowest place first");
  g.next(); tick(30000); assert.equal(g.publicState().tie.stage, "checking");
  assert.equal(say(g, "c", "50").kind, "answer", "stream delay"); tick(6100); assert.equal(g.publicState().tie.stage, "locked");
  assert.equal(say(g, "d", "60"), null);
  g.tie.set("d", "999"); assert.throws(() => g.tie.set("e", "50")); assert.throws(() => g.tie.set("e", "5000"));
  spin(g); assert.equal(places(g).e, 5, "no number: last of them");
  g.prev(); assert.equal(g.phase, "reveal"); assert.deepEqual([places(g).c, places(g).e], [3, 3], "cancelled");
  g.next(); g.next(); say(g, "c", "1"); say(g, "d", "2"); say(g, "e", "3"); spin(g);
  assert.match(g.nextStep().label, /1st/); g.next(); g.next(); tick(37000);
  assert.equal(g.nextStep().kind, "tieOpen", "nobody guessed: try again"); g.next();
  say(g, "a", "10"); say(g, "b", "20"); spin(g);
  assert.deepEqual(Object.values(places(g)).sort(), [1, 2, 3, 4, 5]); assert.equal(g.nextStep().kind, "final");
  // The number exactly half way between two people: they go again.
  const h = finished({ a: 1, b: 1 });
  h.tie.done.push({ kind: "player", points: 1, ids: ["a", "b"], dist: { a: 5, b: 5 } });
  assert.equal(h.nextStep().kind, "tie"); h.next(); h.next(); say(h, "a", "1"); say(h, "b", "1000"); spin(h);
  assert.equal(h.nextStep().kind, "final");
});

test("Tie-breaker: teams, and the other games", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const g = finished({ a: 1, b: 1, c: 0 }, {}, { on: true, join: "auto", size: 0, list: [{ id: "r", name: "Red", color: "#f00" }, { id: "b", name: "Blue", color: "#00f" }] });
  assert.match(g.nextStep().label, /2 teams/); g.next(); g.next();
  assert.equal(say(g, "a", "1").kind, "answer"); assert.equal(say(g, "b", "1000").kind, "answer"); assert.equal(say(g, "c", "2").kind, "answer");
  assert.equal(g.publicState().tie.list[0].n, null, "teams' numbers stay hidden until the result");
  g.lock(); spin(g); assert.deepEqual(g.teamBoard().map((t) => t.rank), [1, 2]);
  const c = make(Catchphrase, "catchphrase", { who: "all", early: false, rounds: [{ ...rounds[1] }] }); c.settings = { ...settings, tieBreak: true };
  c.ask("c"); c.start(); say(c, "1", "baby shark"); say(c, "2", "baby shark"); c.lock(); c.reveal();
  while (c.nextStep().kind !== "tie") { assert.notEqual(c.nextStep().kind, "final"); c.next(); }
  c.next(); c.next(); say(c, "1", "3"); say(c, "2", "4"); spin(c);
  const r = make(Catchphrase, "catchphrase", c.cfg); r.restore(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(r.leaderboard().map((p) => [p.id, p.rank]), c.leaderboard().map((p) => [p.id, p.rank]));
  assert.deepEqual(c.leaderboard().map((p) => p.rank), [1, 2]);
  c.next(); assert.equal(c.phase, "final");
});
