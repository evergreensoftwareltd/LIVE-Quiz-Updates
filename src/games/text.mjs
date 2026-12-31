// Reading guesses out of chat: "is it the LION king??" is The Lion King, and so is "lion kng".

const NUMBERS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
const FILLER = /^(?:is it|its|it is|is this|this is|i think|i thought|i said|i say|id say|my guess is|my answer is|the answer is|answer is|could it be|maybe|probably|um+|er+|oh|omg|got to be|has to be|gotta be)\s+(?=\S)/;
const TAIL = /\s+(?:lol|haha+|please|pls|maybe|surely|for sure|definitely|i think|innit)$/;

/** Lower case, no accents, punctuation or emojis, single spaces. */
export function norm(s) {
  return String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const word = (w) => {
  if (w in NUMBERS) return String(NUMBERS[w]);
  if (/\d/.test(w)) return w;
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1); // plurals
  return w.replace(/(\p{L})\1+/gu, "$1"); // piza = pizza
};
const wordsOf = (n) => n.split(" ").filter(Boolean).map(word);
const noArticle = (w) => (w.length > 1 && ["the", "a", "an"].includes(w[0]) ? w.slice(1) : w);

function compile(text) {
  const words = noArticle(wordsOf(norm(text)));
  const join = words.join("");
  return { words, join, digits: join.replace(/\D/g, "") };
}

/** Edits between two words (a swapped pair of letters counts as one), giving up above `max`. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      row.push(v);
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    p2 = p1;
    p1 = row;
  }
  return p1[b.length];
}
const allowed = (len) => (len >= 15 ? 3 : len >= 10 ? 2 : len >= 6 ? 1 : 0);

/**
 * How well a chat message matches one accepted answer: 0 = not at all, higher = surer.
 *   spelling: allow small typing mistakes    short: also find short answers inside short messages
 */
export function match(text, answer, { spelling = true, short = false } = {}) {
  let n = norm(text);
  if (!n || n.length > 200) return 0;
  const a = compile(answer);
  if (!a.join) {
    // An answer made only of symbols or emojis has to be typed exactly.
    return String(answer ?? "").trim() && String(text).trim() === String(answer).trim() ? 100 : 0;
  }
  const tries = [n];
  for (let i = 0; i < 3 && FILLER.test(n); i++) tries.push((n = n.replace(FILLER, "")));
  if (TAIL.test(n)) tries.push(n.replace(TAIL, ""));
  let best = 0;
  for (const t of tries) {
    const words = wordsOf(t), g = noArticle(words), join = g.join("");
    if (join === a.join || words.join("") === a.join) return 100;
    const extra = g.length - a.words.length;
    if (extra > 0 && extra <= 5 && (a.join.length >= 5 || (short && g.length <= 3 && a.join.length >= 3))) {
      for (let i = 0; i <= extra; i++) if (a.words.every((w, k) => g[i + k] === w)) best = Math.max(best, 50 + Math.min(40, a.join.length));
    }
    const max = spelling ? allowed(Math.min(a.join.length, join.length)) : 0;
    // "Toy Story 2" is never a spelling mistake for "Toy Story 3".
    if (max && join[0] === a.join[0] && join.replace(/\D/g, "") === a.digits) {
      const d = distance(join, a.join, max);
      if (d <= max) best = Math.max(best, 40 - d);
    }
  }
  return best;
}

/** The best match over an answer and its "also accept" list. */
export const matchAny = (text, answers, opts) => Math.max(0, ...answers.map((a) => match(text, a, opts)));

/** The answer as blanks: letters hidden ("_") unless their position is in `shown`. */
export function blanks(answer, shown = new Set()) {
  let i = -1;
  return String(answer).trim().split(/\s+/).map((w) => [...w].map((c) => { i++; return /[\p{L}\p{N}]/u.test(c) && !shown.has(i) ? "_" : c.toUpperCase(); }));
}
export const letterCount = (answer) => [...String(answer).trim().replace(/\s+/g, "")].length;
