// The host page for Catchphrase and Survey Says, plus teams and options for every game.
// Uses the helpers in host.html ($, esc, api, toast, S, V, now, H).
const GAMES = {
  quiz: { name: "Quiz", icon: "❓", content: "Questions" },
  catchphrase: { name: "Catchphrase", icon: "🧩", content: "Rounds" },
  survey: { name: "Survey Says", icon: "📋", content: "Surveys" },
};
const GH = (() => {
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const s1 = (n, w, many) => `${n} ${n === 1 ? w : many || w + "s"}`;
  const cfg = () => S.cfg;
  const saveCfg = (part) => api("gameSettings", { game: S.game, cfg: part });
  const play = (what, more) => api("play", { do: what, ...more });
  let openRound = null, edit = null, bulk = false; // what's being edited: { round, index, p } or { index, s }

  /** Redraw a form only when its content changes, and never while someone is typing in it. */
  function pane(id, html) {
    const el = $(id);
    if (el.dataset.key === html) return;
    if (el.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== "checkbox") return;
    el.dataset.key = html;
    el.innerHTML = html;
  }
  document.addEventListener("focusout", () => setTimeout(() => S && renderPanes(), 50));

  const field = (label, input, hint = "") => `<div><label>${label}</label>${input}${hint ? `<p class="hint">${hint}</p>` : ""}</div>`;
  const num = (v, lo, hi, on) => `<input type="number" min="${lo}" max="${hi}" value="${esc(v)}" onchange="${on}">`;
  const pick = (v, opts, on) => `<select onchange="${on}">${opts.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${t}</option>`).join("")}</select>`;
  const sw = (on, text, fn) => `<label class="switch"><input type="checkbox" ${on ? "checked" : ""} onchange="${fn}"><span class="tr"></span><span>${text}</span></label>`;

  /* ---------------- picking the game ---------------- */
  function renderPicker() {
    H("games", Object.entries(GAMES).map(([k, g]) => `<button class="game ${S.game === k ? "on" : ""}" onclick="GH.choose('${k}')"><span>${g.icon}</span>${g.name}</button>`).join(""));
    $("contentTab").textContent = GAMES[S.game].content;
    $("lowQuiz").hidden = S.game !== "quiz";
    $("lowGame").hidden = S.game === "quiz";
    $("quizOpts").hidden = S.game !== "quiz";
  }
  function choose(g) {
    if (g === S.game) return;
    edit = null; openRound = null; bulk = false;
    api("game", { game: g });
  }

  /* ---------------- running a game ---------------- */
  const AIR = { hidden: ["", "Nothing on stream"], intro: ["ok", "On stream: How to play"], teams: ["ok", "On stream: join a team"], round: ["ok", "On stream: the round's name"], ready: ["warn", "On stream: get ready"], play: ["bad", "On stream: playing"], checking: ["bad", "On stream: time's up"], locked: ["warn", "On stream: no more answers"], reveal: ["ok", "On stream: the answer"], final: ["ok", "On stream: final results"] };
  const left = (t) => Math.ceil(Math.max(0, t - now()) / 1000);

  function lobbyBox(l) {
    const cap = l.size ? l.size * l.list.length : 0;
    return `<div class="qtext">${l.joined} joined${cap ? ` <span class="muted small">of ${cap} places</span>` : ""}</div>
      <div class="chips">${l.list.map((t) => `<span class="chipt"><i style="background:${esc(t.color)}"></i>${esc(t.name)} <b>${t.players}${l.size ? `/${l.size}` : ""}</b></span>`).join("")}</div>
      <div class="status blue">👥 <span>Viewers type <b>${l.join === "pick" ? "a team name or number" : "JOIN"}</b> in chat. People can still join after you start.</span></div>`;
  }

  function renderNow() {
    const st = S.play, h = st.host, p = st.play, ph = st.phase;
    if (st.tie) return tieNow(st);
    const [cls, txt] = AIR[ph];
    H("onair", `<span class="dot ${cls}"></span>${txt}${st.double ? ' <span class="badge2x">2× POINTS</span>' : ""}`);
    const b = $("bMain"), k = st.next.kind;
    const wait = st.open && k !== "square";
    H("bMain", wait ? (ph === "checking" && !(p && p.closing) ? `Catching late answers… <span class="small">(<span id="tlate">${left(st.acceptUntil)}</span>s)</span>` : p?.paused ? "Paused" : "Playing…") : `${esc(st.next.label)}${k === "none" ? "" : " <kbd>Space</kbd>"}`);
    b.disabled = wait || k === "none";
    b.className = "main-btn " + (["reveal", "check", "flipNext", "finish"].includes(k) ? "dark" : "green");
    $("bStop").style.display = st.open ? "" : "none";
    $("bPrev").disabled = st.prev.kind === "none";
    $("prevLbl").textContent = st.prev.kind === "none" ? "Back" : st.prev.label;
    document.querySelectorAll("[data-ph]").forEach((x) => x.classList.toggle("dark", x.dataset.ph === ph));
    $("dbl").checked = st.doubleOn;
    $("board").checked = st.boardVisible;
    H("gtools", tieButton(st) + (p?.game === "catchphrase" && !h.revealed
      ? `${ph === "play" && !p.closing ? `<button class="sm" onclick="GH.play('pause',{on:${!p.paused}})">${p.paused ? "▶ Carry on" : "⏸ Pause"}</button>${h.left && !h.byHand ? `<button class="sm" onclick="GH.play('square')">Uncover one now</button>` : ""}` : ""}${p.blanks ? `<button class="sm" onclick="GH.play('hint')">💡 Give a letter</button>` : ""}` : ""));

    if (!p) {
      const msg = ph === "teams" && st.lobby ? lobbyBox(st.lobby) : `<div class="qtext empty">${ph === "round" ? `Viewers can see <b>${esc(st.round?.name)}</b>.` : ph === "intro" ? "Viewers are reading <b>How to play</b>." : ph === "final" ? "The final results are on stream. 🏆" : k === "none" ? esc(st.next.label) : "Press the green button to start."}</div>`;
      H("now", msg);
      $("feed").style.display = "none";
      H("guesses", "");
      return;
    }
    H("now", p.game === "catchphrase" ? catchNow(st, p, h) : surveyNow(st, p, h));
    $("feed").style.display = "none";
    const showFeed = ph !== "ready" && (h.feed.length || h.wrong.length);
    H("guesses", !showFeed ? "" : `<div class="two">
      <div><h3>${p.game === "catchphrase" ? "Got it" : h.mode === "turns" ? "Votes" : "On the board"} <span class="muted">${h.mode === "turns" ? p.count : h.feed.length >= 40 ? "40+" : h.feed.length}</span></h3><div class="feed">${h.mode === "turns" ? h.votes.map((v) => `<div><span>${esc(v.text)}</span><b>${v.n}</b></div>`).join("") : h.feed.map((x) => `<div><span class="cut">${esc(x.name)}${x.team ? ` <span class="muted">${esc(x.team)}</span>` : ""}</span><span class="nw">${x.label ? esc(x.label) + " " : ""}<b>+${x.points}</b></span></div>`).join("")}</div></div>
      <div><h3>Other guesses <span class="muted">should one count?</span></h3><div class="feed">${h.wrong.map((w) => `<div><span class="cut">${esc(w.text)}${w.n > 1 ? ` <b>×${w.n}</b>` : ""}</span>${p.game === "catchphrase" ? `<button class="sm" data-k="${esc(w.key)}" onclick="GH.accept(this)">Accept</button>` : `<select class="mini" data-k="${esc(w.key)}" onchange="GH.accept(this,this.value)"><option value="">Counts as…</option>${h.q.answers.map((a, k) => `<option value="${k}">${esc(a.text)}</option>`).join("")}</select>`}</div>`).join("") || `<div class="muted">None yet</div>`}</div></div></div>`);
  }
  /* ---------------- the tie-breaker (every game) ---------------- */
  const tieButton = (st) => S.hostSettings.tieBreak && st.level?.length && ["reveal", "final", "locked", "hidden"].includes(st.phase) && st.next.kind !== "tie" && !(st.phase === "locked" && st.next.kind === "reveal")
    ? `<button class="sm" onclick="api('tie')" title="${esc(st.level[0].names.slice(0, 6).join(", "))}">🎲 Tie-breaker now</button>` : "";
  function tieNow(st) {
    const t = st.tie, wait = st.next.kind === "tieWait", open = t.stage === "open";
    H("onair", `<span class="dot ${open ? "bad" : t.stage === "result" ? "ok" : "warn"}"></span>On stream: tie-breaker for ${t.place}`);
    H("bMain", wait ? (t.stage === "checking" ? `Catching late numbers… <span class="small">(<span id="tlate">${left(t.acceptUntil)}</span>s)</span>` : open ? "Picking numbers…" : "Spinning…") : `${esc(st.next.label)} <kbd>Space</kbd>`);
    $("bMain").disabled = wait;
    $("bMain").className = "main-btn " + (st.next.kind === "tieRoll" ? "dark" : "green");
    $("bStop").style.display = open || t.stage === "checking" ? "" : "none";
    $("bPrev").disabled = false;
    $("prevLbl").textContent = st.prev.label;
    document.querySelectorAll("[data-ph]").forEach((x) => x.classList.remove("dark"));
    $("dbl").checked = !!(st.doubleOn ?? st.double);
    $("board").checked = st.boardVisible;
    H("gtools", "");
    H("guesses", "");
    $("feed").style.display = "none";
    const edit = !t.teams && ["open", "checking", "locked"].includes(t.stage);
    const say = t.stage === "ready" ? ["blue", `📣 <span><b>Tell them they're level.</b> Only they can play: everyone else's comments are ignored.</span>`]
      : open ? ["red", `<span class="big" id="tleft">${left(t.endsAt)}</span><span>${t.teams ? `<b>${s1(t.count, "number")}</b> in. Anyone in these teams can guess` : `<b>${t.count} of ${t.total}</b> have picked`}</span>`]
      : t.stage === "checking" ? ["gold", `⏰ <span><b>Time's up.</b> Catching numbers sent before viewers' clocks hit zero</span>`]
      : t.stage === "locked" ? ["gold", `🔒 <span>${t.count ? "<b>Numbers are in.</b> Anyone without one finishes last of these. You can still type theirs in." : "<b>Nobody picked a number.</b>"}</span>`]
      : t.stage === "result" ? ["green", `🎲 <span>The number was <b>${t.number}</b></span>`] : ["", "🎲 <span>Spinning…</span>"];
    H("now", `<div class="qtext">Level for ${t.place}: closest to a random number from ${t.low} to ${t.high}</div>
      <div class="feed" style="max-height:260px">${t.list.map((p) => `<div><span class="cut">${p.color ? `<i class="tieDot" style="background:${esc(p.color)}"></i>` : ""}${p.place ? `<b>${p.place}</b> ` : ""}${esc(p.name)}${p.taken ? ` <span class="muted">typed ${p.taken}, already taken</span>` : ""}</span><span class="nw">${t.teams && t.stage !== "result" ? s1(p.count, "number") : p.n === null ? '<span class="muted">no number</span>' : `<b>${p.n}</b>${p.dist === null ? "" : ` <span class="muted">${p.dist} away${p.by ? ` (${esc(p.by)})` : ""}</span>`}`}${edit ? ` <button class="sm" data-k="${esc(p.k)}" data-n="${p.n ?? ""}" onclick="GH.tieSet(this)">${p.n === null ? "Type it in" : "Change"}</button>` : ""}</span></div>`).join("")}</div>
      <div class="status ${say[0]}">${say[1]}</div>`);
  }
  function tieSet(el) {
    const n = prompt("Their number, from 1 to 1000 (leave it empty to let them pick again):", el.dataset.n);
    el.blur();
    if (n !== null) api("tieNumber", { id: el.dataset.k, n: n.trim() });
  }
  function accept(el, answer) {
    if (answer === "") return;
    el.blur();
    play("accept", { key: el.dataset.k, i: Number(answer ?? 0) }).then(() => toast(`“${el.dataset.k}” counts now, and next time too`));
  }

  function clock(st, extra) {
    const p = st.play;
    if (st.phase === "ready") return `<div class="status blue">📣 <span>${extra}</span></div>`;
    if (st.phase === "play" && p.paused) return `<div class="status gold">⏸ <span><b>Paused.</b> Guesses still count.</span></div>`;
    if (st.phase === "play") return `<div class="status red">${st.endsAt ? `<span class="big" id="tleft">${left(st.endsAt)}</span>` : "✋"}<span>${extra}</span></div>`;
    if (p.cleared) return `<div class="status green">🎉 <span><b>Every answer found.</b> ${extra}</span></div>`;
    if (st.phase === "checking") return `<div class="status gold">⏰ <span><b>Time's up.</b> Catching answers sent before viewers' clocks hit zero · ${extra}</span></div>`;
    if (st.phase === "locked") return `<div class="status gold">🔒 <span>${extra}</span></div>`;
    return `<div class="status green">✅ <span>${extra}</span></div>`;
  }
  function catchNow(st, p, h) {
    const q = h.q, got = `<b>${s1(p.right, "person", "people")}</b> got it`;
    const thumb = q.kind === "picture" ? `<img class="thumb" src="/pictures/${esc(q.image)}" alt="">` : `<span class="emo">${esc(q.emoji)}</span>`;
    const sq = h.total ? ` · ${h.total - h.left} of ${h.total} squares off` : "";
    return `<div class="cpnow">${thumb}<div><div class="muted small">${esc(q.round.name)} · ${q.no} of ${q.of} · only you see the answer</div><div class="qtext" style="margin:0">${esc(q.answer)}</div>${q.alts.length ? `<div class="muted small cut2">Also: ${esc(q.alts.join(", "))}</div>` : ""}</div></div>` +
      clock(st, st.phase === "ready" ? "Ready when you are. It's covered up until you start." : st.phase === "play" ? `${p.closing ? "Last chance to lock in" : `worth <b>${p.worth}</b>${sq}`} · ${got}` : st.phase === "locked" ? `<b>No more guesses</b> · ${got}` : got);
  }
  function surveyNow(st, p, h) {
    const q = h.q, t = p.turn;
    const n = `<b>${s1(p.count, h.mode === "turns" ? "vote" : "person", h.mode === "turns" ? "votes" : "people")}</b>${h.mode === "turns" ? "" : " on the board"}`;
    const turn = t && st.phase !== "reveal" ? `<div class="chips"><span class="chipt on"><i style="background:${esc(t.color)}"></i><b>${esc(t.name)}</b>'s turn</span>${h.strikes.map((x) => `<span class="chipt"><i style="background:${esc(x.color)}"></i>${"✕".repeat(x.n) || "no strikes"}</span>`).join("")}</div>` : "";
    const text = st.phase === "ready" ? "<b>Read the question out</b>, then start." : st.phase === "play" ? `seconds left · ${n}` : st.phase === "reveal" ? `All the answers are up · ${n}`
      : t?.result ? (t.result.ok ? `<b>${esc(t.result.text)}</b> is on the board (${s1(t.result.n, "vote")})` : `<b>${esc(t.result.text)}</b> isn't there: that's a strike`) : t ? `The votes are in: <b>${esc(h.votes[0]?.text ?? "nobody answered")}</b>` : n;
    return `<div class="qtext">${esc(q.text)}</div>${turn}<div class="opts sv">${q.answers.map((a, i) => `<button class="opt ${h.up[i] ? "right" : ""}" ${h.up[i] || st.phase === "ready" ? "disabled" : ""} onclick="GH.play('flip',{i:${i}})" title="${h.up[i] ? "Showing" : "Show this answer"}"><span class="l">${i + 1}</span><span class="cut">${esc(a.text)}</span><span class="n">${h.said[i] ? `${h.said[i]} said · ` : ""}${a.points}</span></button>`).join("")}</div>` + clock(st, text);
  }

  /* ---------------- Catchphrase rounds ---------------- */
  const roundsCopy = () => copy(cfg().rounds);
  const saveRounds = (rounds) => saveCfg({ rounds });
  function setRound(id, key, v) {
    const r = roundsCopy();
    r.find((x) => x.id === id)[key] = v;
    saveRounds(r);
  }
  function addRound() {
    const r = roundsCopy();
    r.push({ name: `Round ${r.length + 1}`, items: [] });
    saveRounds(r).then(() => setTimeout(() => { openRound = S.cfg.rounds.at(-1)?.id; renderPanes(); }, 200));
  }
  function moveRound(i, d) { const r = roundsCopy(); if (r[i + d]) { [r[i], r[i + d]] = [r[i + d], r[i]]; saveRounds(r); } }
  function delRound(i) { const r = roundsCopy(); if (confirm(`Delete “${r[i].name}” and its ${s1(r[i].items.length, "puzzle")}?`)) { r.splice(i, 1); saveRounds(r); } }
  const roundOf = (list, id) => list.find((x) => x.id === id);
  function moveItem(id, i, d) { const r = roundsCopy(), a = roundOf(r, id).items; if (a[i + d]) { [a[i], a[i + d]] = [a[i + d], a[i]]; saveRounds(r); } }
  function delItem(id, i) { if (!confirm("Delete this puzzle?")) return; const r = roundsCopy(); roundOf(r, id).items.splice(i, 1); saveRounds(r); }
  function newItem(id) { edit = { round: id, index: -1, p: { kind: "emoji", emoji: "", answer: "", alts: [], clue: "" } }; bulk = false; renderPanes(true); $("pEmoji")?.focus(); }
  function editItem(id, i) { edit = { round: id, index: i, p: copy(roundOf(cfg().rounds, id).items[i]) }; bulk = false; renderPanes(true); $("pAnswer")?.focus(); }
  function cancel() { edit = null; bulk = false; renderPanes(true); }
  function saveItem() {
    const p = edit.p;
    p.answer = $("pAnswer").value.trim();
    p.alts = $("pAlts").value.split(",");
    p.clue = $("pClue").value;
    if (p.kind === "emoji") p.emoji = $("pEmoji").value.trim();
    if (!p.answer) return toast("Type the answer first.", true);
    if (p.kind === "emoji" && !p.emoji) return toast("Add some emojis first.", true);
    const r = roundsCopy(), a = roundOf(r, edit.round).items;
    if (edit.index < 0) a.push(p); else a[edit.index] = p;
    edit = null;
    document.activeElement?.blur();
    saveRounds(r).then(() => toast("Saved"));
  }
  function saveBulk(id) {
    const r = roundsCopy(), lines = $("bulkText").value.split("\n").map((l) => l.trim()).filter(Boolean);
    let bad = 0;
    for (const l of lines) {
      const at = l.indexOf("=");
      const emoji = l.slice(0, at).trim(), [answer, ...alts] = l.slice(at + 1).split("|").map((x) => x.trim());
      if (at < 1 || !emoji || !answer) { bad++; continue; }
      roundOf(r, id).items.push({ kind: "emoji", emoji, answer, alts });
    }
    if (bad) return toast(`${s1(bad, "line")} couldn't be read. Each needs emojis, then = and the answer.`, true);
    if (!lines.length) return;
    bulk = false;
    document.activeElement?.blur();
    saveRounds(r).then(() => toast(`${s1(lines.length, "puzzle")} added`));
  }

  /** Shrinks a picture to stream size (GIFs are kept as they are, so they still move) and saves it. */
  async function upload(file) {
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error(`“${file.name}” couldn't be opened. Save it as a JPG or PNG and try again.`);
    let blob = file, w = bmp.width, h = bmp.height;
    if (file.type !== "image/gif") {
      const k = Math.min(1, 1600 / Math.max(w, h));
      const c = Object.assign(document.createElement("canvas"), { width: (w = Math.max(1, Math.round(w * k))), height: (h = Math.max(1, Math.round(h * k))) });
      c.getContext("2d").drawImage(bmp, 0, 0, w, h);
      blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.9));
    }
    const res = await fetch("/api/picture", { method: "POST", body: blob }), j = await res.json();
    if (!res.ok) throw new Error(j.error);
    return { image: j.result, w, h };
  }
  const fromName = (n) => {
    const s = n.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s*\(\d+\)$/, "").trim();
    return /^(img|dsc|pxl|image|images|photo|screenshot|screen shot|download|unnamed|whatsapp|untitled)\b/i.test(s) || !/\p{L}{2}/u.test(s) ? "" : s;
  };
  async function addPictures(id, files) {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|gif|webp|heic)$/i.test(f.name));
    if (!list.length) return;
    toast(`Adding ${s1(list.length, "picture")}…`);
    const made = [];
    for (const f of list) {
      try { made.push({ kind: "picture", answer: fromName(f.name), alts: [], ...(await upload(f)) }); } catch (e) { toast(e.message, true); }
    }
    if (!made.length) return;
    const r = roundsCopy(), a = roundOf(r, id);
    if (!a) return;
    a.items.push(...made);
    const at = a.items.length - 1;
    await saveRounds(r);
    const blank = made.filter((m) => !m.answer).length;
    toast(blank ? `Added. ${s1(blank, "picture still needs", "pictures still need")} an answer.` : "Added. The answers came from the file names, so check them.");
    if (made.length === 1) setTimeout(() => editItem(id, at), 250);
  }
  async function changePicture(files) {
    if (!files[0]) return;
    try { edit.p.answer = $("pAnswer").value; edit.p.clue = $("pClue").value; edit.p.alts = $("pAlts").value.split(",").map((x) => x.trim()).filter(Boolean); Object.assign(edit.p, await upload(files[0])); renderPanes(true); } catch (e) { toast(e.message, true); }
  }
  document.addEventListener("paste", (e) => {
    if (S?.game !== "catchphrase" || !openRound || !e.clipboardData?.files.length) return;
    e.preventDefault();
    addPictures(openRound, e.clipboardData.files);
  });
  for (const ev of ["dragover", "drop"]) document.addEventListener(ev, (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault(); // (never let a dropped file replace this page: that would close LIVE Quiz)
    const box = e.target.closest?.("[data-drop]");
    if (ev === "drop" && box) addPictures(box.dataset.drop, e.dataTransfer.files);
  });

  function itemEditor() {
    const p = edit.p;
    return `<div class="editor">${p.kind === "picture"
      ? `<div class="row" style="margin-top:14px">${p.image ? `<img class="thumb big" src="/pictures/${esc(p.image)}" alt="">` : ""}<label class="btn sm">Change picture<input type="file" accept="image/*" hidden onchange="GH.changePicture(this.files)"></label></div>`
      : `<label for="pEmoji">Emojis</label><input id="pEmoji" value="${esc(p.emoji)}" placeholder="🦁👑" style="font-size:24px"><p class="hint">Open the emoji keyboard with <kbd>Win</kbd> + <kbd>.</kbd> on Windows, or <kbd>Ctrl</kbd> + <kbd>Cmd</kbd> + <kbd>Space</kbd> on a Mac.</p>`}
      <label for="pAnswer">Answer</label><input id="pAnswer" value="${esc(p.answer)}">
      <div class="grid2">${field("Also accept <span class='muted'>(commas between)</span>", `<input id="pAlts" value="${esc(p.alts.join(", "))}" placeholder="other ways people might say it">`)}${field("Clue on stream <span class='muted'>(optional)</span>", `<input id="pClue" value="${esc(p.clue)}" placeholder="e.g. 90s film">`)}</div>
      <div class="row" style="margin-top:16px"><button class="green" onclick="GH.saveItem()">Save puzzle</button><button class="plain" onclick="GH.cancel()">Cancel</button></div></div>`;
  }
  function roundsPane() {
    const rounds = cfg().rounds, asked = new Set(S.play.asked), cur = S.play.cur;
    return `<h2>Rounds <span class="sub">${s1(rounds.length, "round")}</span><span class="spacer"></span><button class="sm" onclick="GH.addRound()">+ New round</button></h2>
      ${rounds.map((r, i) => {
        const on = openRound === r.id, done = r.items.filter((p) => asked.has(p.id)).length, f = `GH.setRound('${r.id}',`;
        return `<div class="rnd ${on ? "open" : ""}" ${on ? `data-drop="${r.id}"` : ""}>
          <div class="rh"><button class="plain rt" onclick="GH.toggle('${r.id}')" aria-expanded="${on}"><span class="ar">${on ? "▾" : "▸"}</span><span class="cut"><b>${esc(r.name)}</b></span><span class="muted small nw">${s1(r.items.length, "puzzle")}${done ? ` · ${done} played` : ""}</span></button>
            <button class="sm" ${r.items.length ? "" : "disabled"} onclick="GH.play('goRound',{id:'${r.id}'})" title="Put this round's name on stream">Play</button></div>
          ${!on ? "" : `<div class="rb">
            <div class="grid2">${field("Round name", `<input value="${esc(r.name)}" onchange="${f}'name',this.value)">`)}${field("Squares", pick(r.grid, [2, 3, 4, 5, 6, 7, 8].map((n) => [n, `${n * n} (${n} × ${n})`]), `${f}'grid',+this.value)`))}
              ${field("One comes off every", pick(r.every, [[0, "I'll do it by hand"], ...[1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30].map((n) => [n, s1(n, "second")])], `${f}'every',+this.value)`))}${field("Seconds left once it's uncovered", num(r.extra, 5, 120, `${f}'extra',+this.value)`))}
              ${field("Most points for one puzzle", num(r.points, 1, 1000, `${f}'points',+this.value)`))}
              <div style="align-self:end;padding-bottom:8px">${sw(r.cover, "Hide emojis behind squares too", `${f}'cover',this.checked)`)}</div></div>
            <div class="row" style="margin:16px 0 10px"><button class="sm" onclick="GH.newItem('${r.id}')">+ Emoji puzzle</button><label class="btn sm">+ Pictures<input type="file" accept="image/*" multiple hidden onchange="GH.addPictures('${r.id}',this.files);this.value=''"></label><button class="sm" onclick="GH.setBulk()">+ Lots of emojis at once</button></div>
            ${bulk ? `<div class="editor"><label for="bulkText">One puzzle per line: emojis = answer</label><textarea id="bulkText" rows="6" placeholder="🦁👑 = The Lion King&#10;🐀👨‍🍳 = Ratatouille | the rat film"></textarea><p class="hint">Add other answers to accept after a | sign.</p><div class="row" style="margin-top:12px"><button class="green" onclick="GH.saveBulk('${r.id}')">Add them</button><button class="plain" onclick="GH.cancel()">Cancel</button></div></div>` : ""}
            ${edit?.round === r.id ? itemEditor() : ""}
            <div class="qlist">${r.items.map((p, k) => `<div class="qi ${asked.has(p.id) ? "asked" : ""} ${cur === p.id ? "current" : ""}"><div class="num">${p.kind === "picture" ? `<img src="/pictures/${esc(p.image)}" alt="">` : asked.has(p.id) ? "✓" : k + 1}</div>
              <div style="min-width:0"><div class="txt">${p.answer ? esc(p.answer) : `<span style="color:var(--red)">Needs an answer</span>`}</div><div class="meta">${p.kind === "picture" ? (asked.has(p.id) ? "Picture · played" : "Picture") : esc(p.emoji)}</div></div>
              <div class="row nwr"><button class="sm" onclick="GH.showItem('${p.id}')">Show</button><button class="sm plain" onclick="GH.editItem('${r.id}',${k})">Edit</button><button class="sm plain" onclick="GH.moveItem('${r.id}',${k},-1)" title="Move up">↑</button><button class="sm plain" onclick="GH.moveItem('${r.id}',${k},1)" title="Move down">↓</button><button class="sm plain" onclick="GH.delItem('${r.id}',${k})" title="Delete">✕</button></div></div>`).join("") || `<p class="muted small">No puzzles yet. Add emojis or pictures with the buttons above, or drop pictures here. A picture's file name becomes its answer.</p>`}</div>
            <div class="row" style="margin-top:12px"><button class="sm plain" onclick="GH.moveRound(${i},-1)">↑ Round up</button><button class="sm plain" onclick="GH.moveRound(${i},1)">↓ Round down</button><span class="spacer"></span><button class="sm plain danger" onclick="GH.delRound(${i})">Delete round</button></div>
          </div>`}</div>`;
      }).join("")}`;
  }
  function showItem(id) {
    if (S.play.asked.includes(id) && !confirm("This has already been played. Playing it again clears the points people got for it. Play it again?")) return;
    if (S.play.open && !confirm("Something is being played right now. Stop it and show this instead?")) return;
    play("ask", { id });
  }

  /* ---------------- surveys ---------------- */
  const saveSurveys = (surveys) => saveCfg({ surveys });
  function newSurvey() { edit = { index: -1, s: { text: "", answers: Array.from({ length: 6 }, () => ({ text: "", points: "", alts: [] })) } }; renderPanes(true); $("sText")?.focus(); }
  function editSurvey(i) { edit = { index: i, s: copy(cfg().surveys[i]) }; renderPanes(true); $("sText")?.focus(); }
  function readSurvey() {
    edit.s.text = $("sText").value.trim();
    edit.s.answers = edit.s.answers.map((_, i) => ({ text: $("sa" + i).value.trim(), points: $("sp" + i).value, alts: $("sx" + i).value.split(",").map((x) => x.trim()).filter(Boolean) }));
  }
  function moreAnswers() { readSurvey(); edit.s.answers.push({ text: "", points: "", alts: [] }); renderPanes(true); $("sa" + (edit.s.answers.length - 1)).focus(); }
  function saveSurvey() {
    readSurvey();
    const s = edit.s;
    s.answers = s.answers.filter((a) => a.text);
    if (!s.text) { renderPanes(true); return toast("Type the question first.", true); }
    if (s.answers.length < 2) { while (s.answers.length < 6) s.answers.push({ text: "", points: "", alts: [] }); renderPanes(true); return toast("Add at least 2 answers.", true); }
    // Points left empty: share them out, most popular first.
    s.answers.forEach((a, i) => { if (!(Number(a.points) > 0)) a.points = Math.max(1, Math.round(35 * 0.68 ** i)); });
    const list = copy(cfg().surveys);
    if (edit.index < 0) list.push(s); else list[edit.index] = s;
    edit = null;
    document.activeElement?.blur();
    saveSurveys(list).then(() => toast("Saved"));
  }
  function moveSurvey(i, d) { const l = copy(cfg().surveys); if (l[i + d]) { [l[i], l[i + d]] = [l[i + d], l[i]]; saveSurveys(l); } }
  function delSurvey(i) { if (!confirm("Delete this survey?")) return; const l = copy(cfg().surveys); l.splice(i, 1); saveSurveys(l); }
  function surveysPane() {
    const list = cfg().surveys, asked = new Set(S.play.asked), e = edit?.s;
    return `<h2>Surveys <span class="sub">${list.length} · ${list.filter((s) => asked.has(s.id)).length} played</span><span class="spacer"></span><button class="sm" onclick="GH.newSurvey()">+ New survey</button></h2>
      ${e ? `<div class="editor"><label for="sText">Question</label><input id="sText" value="${esc(e.text)}" placeholder="Name something you'd find in a fridge">
        <div class="srow head"><span>Answer</span><span>Points</span><span>Also accept <span class="muted">(commas between)</span></span></div>
        ${e.answers.map((a, i) => `<div class="srow"><input id="sa${i}" value="${esc(a.text)}" aria-label="Answer ${i + 1}"><input id="sp${i}" type="number" min="1" max="1000" value="${esc(a.points)}" aria-label="Points for answer ${i + 1}"><input id="sx${i}" value="${esc(a.alts.join(", "))}" aria-label="Also accept for answer ${i + 1}"></div>`).join("")}
        <p class="hint">Up to 10 answers; the most points goes to number 1. Leave points empty and they're filled in for you, in the order you typed them.</p>
        <div class="row" style="margin-top:14px"><button class="green" onclick="GH.saveSurvey()">Save survey</button>${e.answers.length < 10 ? `<button onclick="GH.moreAnswers()">+ Another answer</button>` : ""}<button class="plain" onclick="GH.cancel()">Cancel</button></div></div>` : ""}
      <div class="qlist">${list.map((s, i) => `<div class="qi ${asked.has(s.id) ? "asked" : ""} ${S.play.cur === s.id ? "current" : ""}"><div class="num">${asked.has(s.id) ? "✓" : i + 1}</div><div style="min-width:0"><div class="txt">${esc(s.text)}</div><div class="meta">${s.answers.map((a) => esc(a.text)).join(" · ")}</div></div>
        <div class="row nwr"><button class="sm" onclick="GH.showItem('${s.id}')">Show</button><button class="sm plain" onclick="GH.editSurvey(${i})">Edit</button><button class="sm plain" onclick="GH.moveSurvey(${i},-1)" title="Move up">↑</button><button class="sm plain" onclick="GH.moveSurvey(${i},1)" title="Move down">↓</button><button class="sm plain" onclick="GH.delSurvey(${i})" title="Delete">✕</button></div></div>`).join("") || `<p class="muted">No surveys yet.</p>`}</div>`;
  }

  /* ---------------- teams (every game) ---------------- */
  const setTeams = (t) => saveCfg({ teams: t });
  function teamCount(n) {
    n = Math.max(2, Math.min(50, Math.round(n) || 2));
    const list = copy(cfg().teams.list), gone = new Set(list.slice(n).map((t) => t.id)), lost = V().members.filter((m) => gone.has(m.team)).length;
    if (lost && !confirm(`${s1(lost, "person is", "people are")} in the teams you'd remove. They'll be out of a team until they answer or join again. Carry on?`)) return $("teamsPane").dataset.key = "", renderPanes(true);
    while (list.length < n) list.push({});
    setTeams({ list: list.slice(0, n) });
  }
  function setTeam(i, key, v) { const list = copy(cfg().teams.list); list[i][key] = v; setTeams({ list }); }
  const team = (what, more) => api("team", { do: what, ...more });
  function teamsPane() {
    const t = cfg().teams, st = V(), by = new Map((st.teamTable || []).map((x) => [x.id, x])), cap = t.size * t.list.length;
    return `<h2>Teams <span class="sub">for ${GAMES[S.game].name}</span><span class="spacer"></span>${sw(t.on, "Play in teams", "GH.setTeams({on:this.checked})")}</h2>
      ${!t.on ? `<p class="muted small" style="margin:0">Off: everyone plays for themselves. Each game has its own team setting.</p>` : `
      <div class="grid2">${field("How many teams", num(t.list.length, 2, 50, "GH.teamCount(+this.value)"))}${field("Most people in each team", num(t.size || "", 0, 1000, "GH.setTeams({size:+this.value||0})").replace("<input", '<input placeholder="No limit"'))}
        ${field("How people get a team", pick(t.join, [["auto", "Shared out evenly (type JOIN)"], ["pick", "They choose (type the team's name)"]], "GH.setTeams({join:this.value})"))}${field("Team score", pick(t.score, [["total", "Everyone's points added up"], ["average", "Average per person (fair if teams are uneven)"]], "GH.setTeams({score:this.value})"))}</div>
      <p class="hint">${t.size ? `Room for <b>${cap}</b> people. Once the teams are full, anyone else plays for themselves.` : "No limit on how many can play."} Latecomers go into the smallest team when they answer.</p>
      <div class="tlist">${t.list.map((x, i) => `<div class="trow"><input type="color" value="${esc(x.color)}" onchange="GH.setTeam(${i},'color',this.value)" aria-label="Colour of ${esc(x.name)}"><input value="${esc(x.name)}" maxlength="24" onchange="GH.setTeam(${i},'name',this.value)" aria-label="Name of team ${i + 1}"><span class="muted small nw">${by.get(x.id)?.players ?? 0}${t.size ? `/${t.size}` : ""} in</span><b class="nw">${by.get(x.id)?.points ?? 0} pts</b><span class="nw"><button class="sm plain" onclick="GH.team('points',{id:'${x.id}',delta:-1})" title="Take a point off">−</button><button class="sm plain" onclick="GH.team('points',{id:'${x.id}',delta:1})" title="Give a point">+</button></span></div>`).join("")}</div>
      <div class="row" style="margin-top:14px"><button class="sm" onclick="show('teams')">Show “Join a team” on stream</button><button class="sm" onclick="GH.team('shuffle')" ${st.members.length ? "" : "disabled"}>Shuffle everyone</button><button class="sm plain danger" onclick="confirm('Take everyone out of their team? Points are kept.')&&GH.team('clear')" ${st.members.length ? "" : "disabled"}>Empty the teams</button></div>
      ${st.members.length ? `<details ontoggle="GH.showMembers(this.open)" ${membersOpen ? "open" : ""}><summary>Who's in which team (${st.members.length})</summary>${!membersOpen ? "" : `<div class="mem">${st.members.map((m) => `<div><span class="cut">${esc(m.name)}</span><select class="mini" data-m="${esc(m.id)}" onchange="GH.moveMember(this)">${t.list.map((x) => `<option value="${x.id}" ${x.id === m.team ? "selected" : ""}>${esc(x.name)}</option>`).join("")}<option value="">No team</option></select></div>`).join("")}</div>`}</details>` : ""}`}`;
  }
  let membersOpen = false;
  function showMembers(on) { if (on !== membersOpen) { membersOpen = on; renderPanes(true); } }
  function moveMember(el) { const t = el.value; el.blur(); team("move", { id: el.dataset.m, team: t }); }

  /* ---------------- options ---------------- */
  function optionsPane() {
    const c = cfg(), f = (k, v) => `GH.saveCfg({${k}:${v}})`;
    if (S.game === "catchphrase") return `<div class="grid2">${field("Title on stream", `<input value="${esc(c.title)}" maxlength="40" onchange="${f("title", "this.value")}">`)}
      ${field("Who scores", pick(c.who, [["window", "The first, then anyone quick after"], ["all", "Everyone who gets it in time"], ["first", "Only the first few people"]], f("who", "this.value")))}
      ${c.who === "window" ? field("Seconds to lock in after the first", num(c.window, 3, 60, f("window", "+this.value"))) : c.who === "first" ? field("How many people score", num(c.firstN, 1, 100, f("firstN", "+this.value"))) : ""}</div>
      <p class="hint">${c.who === "window" ? "Everyone can read chat, so a short countdown starts once someone gets it. People who already knew still score; copying barely helps." : c.who === "all" ? "Right answers show up in chat, so people can copy them. Turn on fewer points as squares come off to make up for it." : "Viewers with less stream delay have an edge here."}</p>
      <div class="sws">${sw(c.autoStart, "Start the timer as soon as a puzzle is shown", f("autoStart", "this.checked"))}${sw(c.early, "Fewer points as squares come off", f("early", "this.checked"))}${sw(c.blanks, "Show a dash for each letter", f("blanks", "this.checked"))}${sw(c.spelling, "Allow small spelling mistakes", f("spelling", "this.checked"))}</div>`;
    if (S.game === "survey") return `<div class="grid2">${field("Title on stream", `<input value="${esc(c.title)}" maxlength="40" onchange="${f("title", "this.value")}">`)}
      ${field("How to play", pick(c.mode, [["live", "Shout-outs: answers flip as people get them"], ["lockin", "Everyone answers, then you flip the board"], ["turns", "Team turns, with strikes"]], f("mode", "this.value")))}
      ${c.mode === "turns" ? field("Seconds for each turn", num(c.turnSeconds, 5, 120, f("turnSeconds", "+this.value"))) + field("Wrong answers before a team is out", num(c.strikes, 1, 10, f("strikes", "+this.value"))) : field("Seconds to answer", num(c.seconds, 5, 300, f("seconds", "+this.value"))) + field("Answers each person can score", pick(c.perPlayer, [[0, "As many as they like"], ...[1, 2, 3, 4, 5].map((n) => [n, n])], f("perPlayer", "+this.value")))}</div>
      <p class="hint">${c.mode === "turns" ? "The team's most typed answer is its guess, so it works with any number of people. The points go to the team." : c.mode === "lockin" ? "Nobody sees who's right until you flip the board, so it's the calmest one with a big crowd." : "Fast and loud. Anyone who typed an answer before they could see it flip scores it too."}${c.mode === "turns" && !c.teams.on ? ` <b style="color:var(--red)">Turn teams on in the Teams tab first.</b>` : ""}</p>
      <div class="sws">${sw(c.spelling, "Allow small spelling mistakes", f("spelling", "this.checked"))}</div>`;
    return "";
  }

  function renderPanes(force) {
    if (force) for (const id of ["gamePane", "teamsPane", "optsPane"]) { $(id).dataset.key = ""; if ($(id).contains(document.activeElement)) document.activeElement.blur(); }
    // While something is being edited, the list under it stays as it is.
    if (S.game !== "quiz" && !((edit || bulk) && $("gamePane").dataset.key && !force)) pane("gamePane", S.game === "catchphrase" ? roundsPane() : surveysPane());
    pane("teamsPane", teamsPane());
    pane("optsPane", optionsPane());
  }
  const toggle = (id) => { openRound = openRound === id ? null : id; edit = null; bulk = false; renderPanes(true); };
  const setBulk = () => { bulk = true; edit = null; renderPanes(true); $("bulkText").focus(); };

  return { tieNow, tieButton, tieSet, lobbyBox, renderPicker, renderNow, renderPanes, choose, play, accept, saveCfg, setRound, addRound, moveRound, delRound, moveItem, delItem, newItem, editItem, saveItem, saveBulk, setBulk, addPictures, changePicture, cancel, toggle, showItem, newSurvey, editSurvey, moreAnswers, saveSurvey, moveSurvey, delSurvey, setTeams, teamCount, setTeam, team, showMembers, moveMember };
})();
