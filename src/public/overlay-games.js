// The Catchphrase, Survey Says and team panels of the overlay. Uses the helpers in overlay.html.
const Games = (() => {
  const graphemes = (s) => { try { return [...new Intl.Segmenter().segment(s)].map((x) => x.segment); } catch { return Array.from(s); } };
  const plural = (n, w) => `<strong>${n}</strong> ${n === 1 ? w[0] : w[1]}`;
  const dot = (c) => `<span class="tdot" style="background:${esc(c)}"></span>`;
  const x = (card, k) => card.querySelector(`[data-x="${k}"]`);
  const set = (el, html) => { if (el && el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };
  const TRACK = `<div class="track" data-x="track"><div class="fill" data-x="fill"></div></div><div class="foot"><span data-x="status"></span><span class="cnt" data-x="cnt"></span></div>`;
  const top = (chip) => `<div class="top"><span class="chip sk sora ell">${chip}</span><span class="dbl sora" data-x="dbl">2× POINTS</span><span class="title ell sora" data-x="title"></span><span class="secs sk sora" data-x="secs">–</span></div>`;

  /* ---------- panels every game has ---------- */
  function lobby(l, title) {
    const cols = l.list.length <= 4 ? 2 : l.list.length <= 15 ? 3 : 4, show = l.list.slice(0, cols * 6);
    return { key: `teams:${l.join}:${l.size}:${l.list.map((t) => t.id + t.name + t.color).join()}`,
      html: `<div class="top"><span class="chip sk sora">JOIN A TEAM</span><span class="title ell sora">${esc(title)}</span></div>
        <div class="q sora jq">${l.join === "pick" ? `Type a <span class="pk">team name</span> or number in chat` : `Type <span class="pk">JOIN</span> in chat to get a team`}</div>
        <div class="teams c${cols}">${show.map((t) => `<div class="tm sk" data-t="${esc(t.id)}" style="--tc:${esc(t.color)}">${l.join === "pick" ? `<span class="no sora">${t.no}</span>` : dot(t.color)}<span class="n ell">${esc(t.name)}</span><span class="c sora"></span></div>`).join("")}</div>
        <div class="foot"><span>${l.list.length > show.length ? `+ ${l.list.length - show.length} more teams` : l.size ? `${l.size} people in each team` : "Late? You can still join while we play"}</span><span class="cnt" data-x="cnt"></span></div>`,
      update(card) {
        for (const t of show) {
          const el = card.querySelector(`[data-t="${CSS.escape(t.id)}"]`);
          if (!el) continue;
          set(el.querySelector(".c"), t.full ? "FULL" : l.size && cols < 4 ? `${t.players}/${l.size}` : String(t.players));
          el.classList.toggle("full", t.full);
        }
        set(x(card, "cnt"), `${plural(l.joined, ["player", "players"])}`);
      } };
  }
  const intro = (rules, title) => ({ key: "intro:" + rules.join(), html: `<div class="top"><span class="chip sk sora">HOW TO PLAY</span><span class="title ell sora">${esc(title)}</span></div><ul class="rules">${rules.map((r, i) => `<li><span class="sora">${i + 1}</span><div>${r}</div></li>`).join("")}</ul>` });
  const round = (r) => ({ key: `round:${r.name}:${r.no}`, html: `<div class="rd"><div class="sora rn">ROUND ${r.no}${r.of > 1 ? ` OF ${r.of}` : ""}</div><div class="sora rt">${esc(r.name)}</div><div class="rc">${r.items} ${r.items === 1 ? "puzzle" : "puzzles"}</div></div>` });

  /* ---------- Catchphrase ---------- */
  function catchphrase(st, p) {
    const pic = p.kind === "picture", a = Math.max(0.6, Math.min(2.4, p.w / p.h));
    const W = pic ? Math.min(942, 540 * a) : 942, H = pic ? W / a : 380;
    const g = graphemes(p.emoji.replace(/\s+/g, "")), lines = g.length > 6 ? 2 : 1, per = Math.ceil(g.length / lines);
    const size = Math.min(lines > 1 ? 160 : 230, 860 / Math.max(1, per) / 1.25);
    return { key: `cp:${p.id}:${p.image}:${p.emoji}:${p.grid}`,
      html: top(`${esc(p.round)} · ${p.no}/${p.of}`) + `<div class="cp" style="width:${u(W)};height:${u(H)}">
          ${pic ? `<img src="/pictures/${esc(p.image)}" alt="">` : `<div class="em" style="font-size:${u(size)}">${Array.from({ length: lines }, (_, i) => `<div>${g.slice(i * per, (i + 1) * per).map((c) => `<span>${esc(c)}</span>`).join("")}</div>`).join("")}</div>`}
          <div class="tiles" style="grid-template:repeat(${p.grid || 1},1fr)/repeat(${p.grid || 1},1fr)">${Array.from({ length: p.grid ** 2 }, () => "<i></i>").join("")}</div></div>
        <div class="bl sora" data-x="blanks"></div>` + TRACK + `<div class="winners ell" data-x="winners"></div>`,
      update(card) {
        const open = new Set(p.squares), rev = p.answer !== null;
        card.querySelectorAll(".tiles i").forEach((t, i) => { t.classList.toggle("open", open.has(i)); if (rev) t.style.transitionDelay = `${(i % 7) * 0.05}s`; });
        x(card, "dbl").style.display = st.double ? "" : "none";
        const live = st.phase === "play" || st.phase === "ready";
        set(x(card, "title"), live ? `Worth <span class="worth">${p.worth}</span>` : esc(st.title));
        const b = x(card, "blanks");
        if (rev) set(b, `<div class="ansr">${esc(p.answer)}</div>`);
        else if (p.blanks) {
          const n = p.letters + p.blanks.length - 1;
          b.style.fontSize = u(Math.min(46, Math.max(24, 1000 / Math.max(1, n > 34 ? n / 2 : n))));
          set(b, p.blanks.map((w) => `<span class="w">${w.map((c) => (c === "_" ? "<i></i>" : /[\p{L}\p{N}]/u.test(c) ? `<i class="on">${esc(c)}</i>` : `<em>${esc(c)}</em>`)).join("")}</span>`).join(""));
        } else set(b, "");
        const who = p.names[0] ? esc(trunc(p.names[0])) : "";
        set(x(card, "status"), rev ? (p.right ? `${plural(p.right, ["person", "people"])} got it!` : "Nobody got it this time!")
          : p.closing ? `<strong>${who}</strong> got it! Quick, lock in yours!`
          : st.phase === "ready" ? (p.clue ? `Clue: <strong>${esc(p.clue)}</strong>` : "Get ready…")
          : st.phase === "checking" || st.phase === "locked" ? "<strong>Time's up!</strong> No more guesses"
          : p.paused ? "Paused…" : p.clue ? `Clue: <strong>${esc(p.clue)}</strong>` : "Type your <strong>guess</strong> in chat");
        set(x(card, "cnt"), p.right && !rev ? `${plural(p.right, ["got it", "got it"])}` : "");
        set(x(card, "winners"), rev && p.names.length ? `<span class="pk">${icon("star")}</span>${esc(p.names.map((n) => trunc(n)).join(" · "))}${p.right > p.names.length ? `  + ${p.right - p.names.length} more` : ""}` : "");
        card.classList.toggle("solved", rev);
      } };
  }

  /* ---------- Survey Says ---------- */
  function survey(st, p) {
    const n = p.answers.length, cols = n > 5 ? 2 : 1, rows = Math.ceil(n / cols);
    return { key: `sv:${p.id}:${p.text}:${n}`,
      html: top("SURVEY " + `${p.no}/${p.of}`) + `<div class="q sora">${esc(p.text)}</div><div class="turn" data-x="turn"></div>
        <div class="sv c${cols}" style="grid-template-rows:repeat(${rows},auto)">${p.answers.map((_, i) => `<div class="sa"><div class="f sk sora"><span>${i + 1}</span></div><div class="b sk"><span class="t"></span><span class="s"></span><span class="p sora"></span></div></div>`).join("")}</div>
        <div class="bigx" data-x="bigx"></div>` + TRACK,
      update(card) {
        card.querySelectorAll(".sa").forEach((el, i) => {
          const a = p.answers[i];
          if (a) {
            set(el.querySelector(".t"), esc(a.text));
            set(el.querySelector(".p"), String(a.points));
            set(el.querySelector(".s"), a.said ? `${icon("people")}${a.said}` : a.by ? dot(a.by) : "");
          }
          el.classList.toggle("up", !!a);
          el.classList.toggle("last", !!a && p.last === i);
        });
        x(card, "dbl").style.display = st.double ? "" : "none";
        set(x(card, "title"), esc(st.title));
        const t = p.turn, res = t?.result;
        set(x(card, "turn"), t && st.phase !== "reveal" ? `<div class="tt sk sora" style="--tc:${esc(t.color)}">${dot(t.color)}<span class="ell">${esc(t.name)}</span><span class="st">${Array.from({ length: t.max }, (_, i) => `<b class="${i < t.strikes ? "on" : ""}">✕</b>`).join("")}</span></div>` : "");
        const bad = res && !res.ok && st.phase !== "reveal";
        if (bad && !card.dataset.bad) x(card, "bigx").innerHTML = `<span class="sora">✕</span>`;
        if (!bad) x(card, "bigx").innerHTML = "";
        card.dataset.bad = bad ? "1" : "";
        const playing = st.phase === "play";
        set(x(card, "status"), st.phase === "reveal" ? "That's the full board!"
          : st.phase === "ready" ? "Get ready…"
          : p.cleared ? "<strong>Every answer found!</strong>"
          : t ? (res ? (res.ok ? `<strong>${esc(res.text)}</strong> is on the board!` : `<strong>${esc(trunc(res.text, 26))}</strong> isn't there`) : playing ? `<strong>${esc(trunc(t.name, 18))}</strong>, type your answer!` : "<strong>Time's up!</strong> Survey says…")
          : playing ? "Type your <strong>answer</strong> in chat" : p.mode === "lockin" ? "Answers are in. <strong>Survey says…</strong>" : "<strong>Time's up!</strong>");
        set(x(card, "cnt"), st.phase === "ready" ? "" : t ? (res?.n ? plural(res.n, ["vote", "votes"]) : plural(p.count, ["vote", "votes"])) : p.mode === "live" && p.left && st.phase !== "reveal" ? `<strong>${p.left}</strong> left` : plural(p.count, p.mode === "lockin" ? ["person in", "people in"] : ["person scored", "people scored"]));
      } };
  }

  /* ---------- the tie-breaker (every game) ---------- */
  function tie(t) {
    const MAX = 8, cols = t.list.length > 3 ? 2 : 1;
    const key = `tie:${t.place}:${t.list.map((p) => p.k).sort().join()}`;
    let card = $("panel").querySelector(".card:not(.out)");
    if (key !== panelKey) card = swapPanel(`<div class="top"><span class="chip sk sora">TIE-BREAKER</span><span class="title ell sora">Playing for ${t.place}</span><span class="secs sk sora" data-x="secs">–</span></div>
      <div class="q sora" data-x="q"></div><div class="tnum sora" data-x="num"></div><div class="tie c${cols}" data-x="list"></div>` + TRACK, key);
    const live = t.stage === "open", spin = t.stage === "roll" || t.stage === "land", done = t.stage === "result";
    const names = t.list.map((p) => esc(t.teams ? p.name : trunc(p.name)));
    set(x(card, "q"), t.stage === "ready" ? `${names.length > 4 ? `${names.length} ${t.teams ? "teams" : "people"}` : names.slice(0, -1).join(", ") + " & " + names.at(-1)} are level!` : spin || done ? "" : `Type a number from ${t.low} to ${t.high.toLocaleString("en-GB")}`);
    const num = x(card, "num");
    num.style.display = spin || done ? "" : "none";
    if (spin && !num.dataset.spin) num.dataset.spin = String(Date.now());
    if (t.stage === "land" && !num.dataset.land) { num.dataset.land = String(Date.now()); num.dataset.to = String(t.number).padStart(4, "0"); }
    if (done) { delete num.dataset.spin; delete num.dataset.land; if (num.textContent !== String(t.number)) num.innerHTML = `<b>${t.number}</b>`; }
    if (!spin && !done) { delete num.dataset.spin; delete num.dataset.land; }
    num.classList.toggle("done", done);
    set(x(card, "list"), t.list.slice(0, MAX).map((p) => `<div class="r sk ${done && p.place === t.place && p.n !== null ? "first" : ""}">${done ? `<span class="m sora">${p.place}</span>` : ""}${avatar(p)}<span class="n ell">${esc(p.color ? p.name : trunc(p.name))}</span>${
      t.teams && !done ? `<span class="aw">${p.count} in</span>` : p.taken ? `<span class="aw">${p.taken} is taken!</span>` : `${done && p.n !== null ? `<span class="aw">${p.dist ? `${p.dist} away` : "spot on!"}</span>` : ""}<span class="p sora">${p.n ?? (t.stage === "ready" ? "" : "–")}</span>`}</div>`).join(""));
    x(card, "track").style.display = x(card, "secs").style.display = live ? "" : "none";
    const won = t.list.filter((p) => p.place === t.place && p.n !== null);
    set(x(card, "status"), done ? (won.length === 1 ? `<strong>${esc(t.teams ? won[0].name : trunc(won[0].name))}</strong> takes ${t.place}!` : "Still level! They go again")
      : t.stage === "ready" ? `Closest to a random number takes <strong>${t.place}</strong>` : live ? (t.teams ? "Only <strong>these teams</strong> can guess" : "Only <strong>these people</strong> can guess")
      : spin ? "Closest number wins…" : "<strong>Numbers are in!</strong>");
    set(x(card, "cnt"), t.list.length > MAX ? `+ ${t.list.length - MAX} more` : t.teams && !done ? plural(t.count, ["number in", "numbers in"]) : live ? `<strong>${t.count}</strong> of ${t.total} in` : "");
  }
  // The spinning digits: they stop one at a time, left to right.
  setInterval(() => {
    const num = document.querySelector('.card:not(.out) .tnum[data-spin]');
    if (!num) return;
    if (num.children.length !== 4) num.innerHTML = "<b></b>".repeat(4);
    const gone = num.dataset.land ? Date.now() - num.dataset.land : -1;
    [...num.children].forEach((el, i) => {
      const stop = gone >= 250 + i * 550;
      el.textContent = stop ? num.dataset.to[i] : Math.floor(Math.random() * (i ? 10 : 2));
      el.classList.toggle("stop", stop);
    });
  }, 60);

  function panel(st) {
    const v = st.phase === "teams" && st.lobby ? lobby(st.lobby, st.title)
      : st.intro ? intro(st.intro, st.title)
      : st.phase === "round" && st.round ? round(st.round)
      : st.play ? (st.play.game === "survey" ? survey : catchphrase)(st, st.play) : null;
    let card = $("panel").querySelector(".card:not(.out)");
    if ((v?.key ?? "") !== panelKey) card = swapPanel(v ? v.html : null, v?.key ?? "");
    if (!card || !v) return;
    v.update?.(card);
    const live = st.phase === "play" && st.endsAt > 0;
    if (x(card, "track")) x(card, "track").style.display = live ? "" : "none";
    if (x(card, "secs")) x(card, "secs").style.display = live ? "" : "none";
  }
  return { panel, lobby, tie };
})();
