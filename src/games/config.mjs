// Settings and content for the games: starter rounds, and tidying whatever the host page sends.
import { cleanTeams, defaultTeams } from "./teams.mjs";

const int = (v, lo, hi, d) => {
  const n = v === "" || v === null || v === undefined ? NaN : Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const str = (v, n) => String(v ?? "").trim().slice(0, n);
let seq = 0;
const newId = (p) => p + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);
/** Keeps ids unique, so two copies of something never share answers. */
const idMaker = (p) => {
  const used = new Set();
  return (v) => {
    let id = String(v ?? "").replace(/[^\w-]/g, "").slice(0, 40);
    if (!id || used.has(id)) id = newId(p);
    used.add(id);
    return id;
  };
};
const list = (v) => (Array.isArray(v) ? v : []);
const alts = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? "").split(",")).map((x) => str(x, 80)).filter(Boolean))].slice(0, 30);

export const IMAGE = /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/;
const ROUND = { grid: 4, every: 3, extra: 15, cover: false, points: 10 };

export function cleanRounds(v) {
  const rid = idMaker("r"), pid = idMaker("p");
  return list(v).slice(0, 50).map((r, i) => ({
    id: rid(r?.id),
    name: str(r?.name, 40) || `Round ${i + 1}`,
    grid: int(r?.grid, 2, 8, ROUND.grid), // 4 = 4 × 4 squares
    every: int(r?.every, 0, 30, ROUND.every), // seconds per square; 0 = the host does it by hand
    extra: int(r?.extra, 5, 120, ROUND.extra), // seconds once it's all uncovered
    cover: !!(r?.cover ?? ROUND.cover), // emojis behind squares too
    points: int(r?.points, 1, 1000, ROUND.points),
    items: list(r?.items).slice(0, 200).map((p) => {
      const kind = p?.kind === "picture" ? "picture" : "emoji";
      return {
        id: pid(p?.id), kind, answer: str(p?.answer, 100), alts: alts(p?.alts), clue: str(p?.clue, 60),
        emoji: kind === "emoji" ? str(p?.emoji, 60) : "",
        image: kind === "picture" && IMAGE.test(p?.image) ? p.image : "",
        w: int(p?.w, 1, 10000, 4), h: int(p?.h, 1, 10000, 3),
      };
    }),
  }));
}
export function cleanSurveys(v) {
  const sid = idMaker("s");
  return list(v).slice(0, 200).map((s) => ({
    id: sid(s?.id),
    text: str(s?.text, 200),
    answers: list(s?.answers).map((a) => ({ text: str(a?.text, 40), points: int(a?.points, 1, 1000, 10), alts: alts(a?.alts) })).filter((a) => a.text).sort((a, b) => b.points - a.points).slice(0, 10),
  }));
}

export const CLEAN = {
  quiz: (v = {}, old = {}) => ({ teams: cleanTeams(v.teams, old.teams ?? defaultTeams()) }),
  catchphrase(v = {}, old = {}) {
    const c = { title: "Catchphrase", who: "window", window: 10, firstN: 3, early: true, spelling: true, blanks: true, autoStart: false, ...old, ...v };
    return {
      title: str(c.title, 40) || "Catchphrase",
      who: ["window", "first", "all"].includes(c.who) ? c.who : "window",
      window: int(c.window, 3, 60, 10),
      firstN: int(c.firstN, 1, 100, 3),
      early: !!c.early, spelling: !!c.spelling, blanks: !!c.blanks,
      autoStart: !!c.autoStart, // the clock starts as soon as a puzzle is shown
      teams: cleanTeams(v.teams, old.teams ?? defaultTeams()),
      rounds: v.rounds ? cleanRounds(v.rounds) : old.rounds ?? cleanRounds(STARTER_ROUNDS),
    };
  },
  survey(v = {}, old = {}) {
    const c = { title: "Survey Says", mode: "live", seconds: 45, turnSeconds: 20, strikes: 3, perPlayer: 3, spelling: true, ...old, ...v };
    return {
      title: str(c.title, 40) || "Survey Says",
      mode: ["live", "lockin", "turns"].includes(c.mode) ? c.mode : "live",
      seconds: int(c.seconds, 5, 300, 45),
      turnSeconds: int(c.turnSeconds, 5, 120, 20),
      strikes: int(c.strikes, 1, 10, 3),
      perPlayer: int(c.perPlayer, 0, 10, 3), // 0 = as many as they like
      spelling: !!c.spelling,
      teams: cleanTeams(v.teams, old.teams ?? defaultTeams()),
      surveys: v.surveys ? cleanSurveys(v.surveys) : old.surveys ?? cleanSurveys(STARTER_SURVEYS),
    };
  },
};

const e = (emoji, answer, ...also) => ({ kind: "emoji", emoji, answer, alts: also });
const STARTER_ROUNDS = [
  { name: "Movie round", items: [e("🦁👑", "The Lion King"), e("🚢🧊💔", "Titanic"), e("🔍🐠", "Finding Nemo"), e("🦖🏞️", "Jurassic Park"), e("👻🚫🔫", "Ghostbusters"), e("🏠😱👦🎄", "Home Alone"), e("🧙‍♂️⚡👓", "Harry Potter"), e("🎈🏠👴", "Up")] },
  { name: "Song round", items: [e("👶🦈", "Baby Shark"), e("💃👑", "Dancing Queen"), e("🌧️☂️👩", "Umbrella"), e("🔥👧", "Girl on Fire"), e("🟡🚤🌊", "Yellow Submarine"), e("👁️🐯", "Eye of the Tiger"), e("🌈☁️", "Over the Rainbow", "Somewhere Over the Rainbow")] },
  { name: "Sayings round", cover: true, items: [e("🌧️🐱🐶", "Raining cats and dogs", "It's raining cats and dogs"), e("🐘🚪", "Elephant in the room", "The elephant in the room"), e("🍰🚶", "Piece of cake", "A piece of cake"), e("🔪🔙", "Stab in the back", "Stabbed in the back", "Backstabber"), e("🐦🐦🪨", "Two birds one stone", "Kill two birds with one stone", "Killing two birds with one stone"), e("⏰💸", "Time is money")] },
  { name: "Meme round", items: [] },
];
const s = (text, ...answers) => ({ text, answers: answers.map(([t, points, ...a]) => ({ text: t, points, alts: a })) });
const STARTER_SURVEYS = [
  s("Name something you'd find in a car's glovebox", ["Tissues", 28, "wipes", "hankies"], ["Gloves", 21], ["Sweets", 17, "mints", "chewing gum", "gum"], ["Manual", 13, "handbook", "log book", "service book"], ["Sunglasses", 9, "glasses", "shades"], ["Pen", 6, "pens"], ["Torch", 4, "flashlight"], ["Charger", 2, "phone charger", "cable"]),
  s("Name something people do as soon as they wake up", ["Check their phone", 38, "phone", "look at phone", "tiktok", "scroll"], ["Go to the toilet", 24, "toilet", "wee", "pee", "loo", "bathroom"], ["Make a brew", 14, "coffee", "tea", "cup of tea", "kettle"], ["Yawn or stretch", 10, "yawn", "stretch"], ["Snooze the alarm", 7, "snooze", "alarm", "back to sleep"], ["Brush their teeth", 5, "teeth", "brush teeth"], ["Shower", 2, "have a shower", "wash"]),
  s("Name a reason someone might be late for work", ["Traffic", 34, "stuck in traffic"], ["Overslept", 30, "slept in", "alarm", "didnt wake up", "sleep"], ["Late train or bus", 13, "train", "bus", "public transport"], ["Car trouble", 10, "car broke down", "flat tyre", "breakdown", "car"], ["The kids", 7, "kids", "children", "school run"], ["Hungover", 4, "hangover", "drunk"], ["Lost their keys", 2, "keys", "lost keys"]),
  s("Name something you always forget to pack for a holiday", ["Phone charger", 31, "charger", "plug", "adapter"], ["Toothbrush", 26, "toothpaste"], ["Underwear", 15, "pants", "socks", "knickers", "boxers"], ["Sun cream", 12, "suncream", "sunscreen", "sun lotion"], ["Passport", 8], ["Swimwear", 5, "swimming trunks", "bikini", "trunks", "swimsuit"], ["Medicine", 3, "tablets", "paracetamol", "medication"]),
  s("Name a food people eat with their hands", ["Pizza", 33], ["Burger", 22, "hamburger", "cheeseburger"], ["Chips", 16, "fries"], ["Sandwich", 11, "sarnie", "butty", "toastie"], ["Chicken wings", 9, "wings", "chicken"], ["Crisps", 5], ["Hot dog", 3], ["Tacos", 1, "taco", "wrap", "burrito"]),
  s("Name something people argue about at Christmas", ["Board games", 27, "monopoly", "games"], ["What's on TV", 23, "tv", "telly", "remote", "television"], ["Politics", 17], ["Who does the washing up", 14, "washing up", "dishes", "cleaning"], ["Money", 9], ["Presents", 7, "gifts"], ["The cooking", 3, "cooking", "dinner", "food", "turkey"]),
];
