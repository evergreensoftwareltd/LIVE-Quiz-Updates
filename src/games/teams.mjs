// Teams, the same for every game: any number of them, with or without a limit on people per team.
//  * "auto": viewers are shared out evenly, always into the smallest team.
//  * "pick": viewers choose by typing the team's name or number while the teams are on screen.
//  * Someone who joins late goes into the smallest team by themselves the first time they answer.
//  * When every team is full, extra people still play and score for themselves.
import { norm } from "./text.mjs";

export const MAX_TEAMS = 50;
const NAMES = ["Red", "Blue", "Green", "Yellow", "Purple", "Orange", "Pink", "Teal", "White", "Gold"];
const COLORS = ["#EF4444", "#3B82F6", "#22C55E", "#FACC15", "#A855F7", "#F97316", "#EC4899", "#14B8A6", "#E5E7EB", "#D4A017"];

/** A bright colour from around the colour wheel, for the 11th team onwards. */
const hue = (h) => "#" + [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.58 - 0.32 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }).join("");
export const newTeam = (i) => ({ id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, name: NAMES[i] ?? `Team ${i + 1}`, color: COLORS[i] ?? hue((i * 137.5) % 360) });
export const defaultTeams = () => ({ on: false, list: [newTeam(0), newTeam(1)], size: 0, join: "auto", score: "total" });

export function cleanTeams(v, old = defaultTeams()) {
  const src = { ...old, ...(v ?? {}) };
  const ids = new Set();
  let list = (Array.isArray(src.list) ? src.list : []).slice(0, MAX_TEAMS).map((t, i) => {
    let id = String(t?.id ?? "").slice(0, 40);
    if (!id || ids.has(id)) id = newTeam(i).id;
    ids.add(id);
    const color = String(t?.color ?? "");
    return { id, name: String(t?.name ?? newTeam(i).name).trim().slice(0, 24) || `Team ${i + 1}`, color: /^#[0-9a-f]{6}$/i.test(color) ? color : newTeam(i).color };
  });
  while (list.length < 2) list.push(newTeam(list.length));
  const size = Math.round(Number(src.size));
  return { on: !!src.on, list, size: Number.isFinite(size) ? Math.max(0, Math.min(1000, size)) : 0, join: src.join === "pick" ? "pick" : "auto", score: src.score === "average" ? "average" : "total" };
}

export class Teams {
  constructor(cfg) {
    this.cfg = cfg;
    this.members = new Map(); // viewer id -> { team, name, avatar }
    this.bonus = {}; // team id -> points given by hand
    this.events = []; // "Holly joined Red" pop-ups
    this.seq = 0;
  }
  get on() {
    return !!this.cfg.on;
  }
  setCfg(cfg) {
    this.cfg = cfg;
    const ids = new Set(cfg.list.map((t) => t.id));
    for (const [id, m] of this.members) if (!ids.has(m.team)) this.members.delete(id);
    for (const k of Object.keys(this.bonus)) if (!ids.has(k)) delete this.bonus[k];
  }
  counts() {
    const c = new Map(this.cfg.list.map((t) => [t.id, 0]));
    for (const m of this.members.values()) if (c.has(m.team)) c.set(m.team, c.get(m.team) + 1);
    return c;
  }
  find(id) {
    return this.cfg.list.find((t) => t.id === id) ?? null;
  }
  of(id) {
    const m = this.on ? this.members.get(id) : null;
    return m ? this.find(m.team) : null;
  }
  full(n) {
    return this.cfg.size > 0 && n >= this.cfg.size;
  }
  event(name, text, color) {
    this.events.unshift({ k: `t${++this.seq}`, name, text, color });
    this.events.length = Math.min(this.events.length, 6);
  }

  /** Put a viewer in a team (or, without one, the smallest). Returns their team, or null if full. */
  place({ id, name, avatar }, teamId = null) {
    if (!this.on) return null;
    const m = this.members.get(id);
    if (m && !teamId) return this.find(m.team);
    const c = this.counts();
    let t = null;
    if (teamId) t = this.full(c.get(teamId) ?? 0) ? null : this.find(teamId);
    else for (const x of this.cfg.list) if (!this.full(c.get(x.id)) && (!t || c.get(x.id) < c.get(t.id))) t = x;
    if (!t) return null;
    this.members.set(id, { team: t.id, name, avatar: avatar ?? null });
    this.event(name, `joined ${t.name}`, t.color);
    return t;
  }

  /** The team someone typed: its name ("red", "team red", "join red") or its number. */
  named(text) {
    const n = norm(text).replace(/^(?:i )?(?:join|joining|pick|choose) /, "");
    const bare = (s) => s.replace(/^team /, "").replace(/ team$/, "").trim();
    return this.cfg.list.find((t) => { const x = norm(t.name); return x && (n === x || bare(n) === bare(x)); }) ?? (/^(?:team )?\d{1,2}$/.test(n) ? this.cfg.list[Number(n.replace(/\D/g, "")) - 1] ?? null : null);
  }

  /** Joining by chat. In the middle of a game only "join …" does it, so a guess never moves anyone. */
  chat(m, lobby) {
    if (!this.on) return null;
    const n = norm(m.text);
    const asked = /^(?:i )?(?:want to )?(?:join|joining|play|playing|me|im in|in)\b/.test(n) && n.split(" ").length <= 5;
    if (!lobby && !/^join\b/.test(n)) return null;
    const t = this.named(m.text);
    if (!t && !asked) return null;
    const cur = this.members.get(m.id);
    if (cur) {
      // Changing your mind is fine until the game starts.
      if (!lobby || this.cfg.join !== "pick" || !t || t.id === cur.team) return { kind: "repeat", name: m.name };
    }
    const got = this.cfg.join === "pick" && t ? this.place(m, t.id) : cur ? null : this.place(m);
    if (!got) {
      this.event(m.name, t && this.cfg.join === "pick" ? `${t.name} is full, pick another` : "the teams are full", t?.color ?? null);
      return { kind: "full", name: m.name, label: t?.name ?? "" };
    }
    return { kind: "joined", name: m.name, label: got.name };
  }

  /** The host moves someone (or takes them out with an empty team). Ignores the size limit. */
  move(id, teamId) {
    const m = this.members.get(id);
    if (!teamId) return void this.members.delete(id);
    if (!this.find(teamId)) throw new Error("That team isn't there any more.");
    if (m) m.team = teamId;
  }
  shuffle() {
    const all = [...this.members.entries()];
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    this.members.clear();
    for (const [id, m] of all) this.place({ id, name: m.name, avatar: m.avatar });
    this.events = [];
  }
  clear() {
    this.members.clear();
    this.events = [];
  }

  /** Team scores from the players' points, plus points won by a team as a whole. */
  scores(totals, won = {}) {
    const c = this.counts(), sum = new Map(this.cfg.list.map((t) => [t.id, 0]));
    for (const [id, m] of this.members) sum.set(m.team, (sum.get(m.team) ?? 0) + (totals.get(id)?.points ?? 0));
    const rows = this.cfg.list.map((t, i) => {
      const n = c.get(t.id);
      let p = sum.get(t.id);
      if (this.cfg.score === "average") p = n ? Math.round((p / n) * 10) / 10 : 0;
      return { id: t.id, no: i + 1, name: t.name, color: t.color, players: n, points: Math.round((p + (won[t.id] ?? 0) + (this.bonus[t.id] ?? 0)) * 10) / 10 };
    });
    return ranked(rows.sort((a, b) => b.points - a.points || a.no - b.no));
  }
  lobby() {
    const c = this.counts();
    return { join: this.cfg.join, size: this.cfg.size, joined: this.members.size, list: this.cfg.list.map((t, i) => ({ id: t.id, no: i + 1, name: t.name, color: t.color, players: c.get(t.id), full: this.full(c.get(t.id)) })) };
  }
  toJSON() {
    return { members: [...this.members.entries()], bonus: this.bonus };
  }
  restore(s) {
    const ids = new Set(this.cfg.list.map((t) => t.id));
    for (const [id, m] of Array.isArray(s?.members) ? s.members : []) if (ids.has(m?.team)) this.members.set(String(id), { team: m.team, name: String(m.name ?? ""), avatar: m.avatar ?? null });
    for (const [k, v] of Object.entries(s?.bonus ?? {})) if (ids.has(k) && Number.isFinite(v)) this.bonus[k] = v;
  }
}

/** Adds ranks (equal points share a rank) to a sorted list. */
export function ranked(list) {
  let rank = 0, last = null;
  return list.map((p, i) => {
    if (p.points !== last) { rank = i + 1; last = p.points; }
    return { rank, ...p };
  });
}
