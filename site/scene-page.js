// Controls for scene.html. Defaults come from today's data.json (Bernie's mood,
// today's session, earned gear); every choice is mirrored in the URL.
(() => {
  const $ = (id) => document.getElementById(id);
  const ACTIONS = { jog: "Easy run", sprint: "Run session", ride: "Ride", hammer: "Bike intervals", swim: "Swim",
    brick: "Brick", strength: "Strength", race: "Race day", rest: "Rest day", recover: "Done for today" };
  const MOODS = { exhausted: "Exhausted", tired: "Tired", ready: "Ready", fired_up: "Fired up" };
  const SEASON = { auto: "Auto", winter: "Winter chalet", summer: "Lake cottage" };
  const TIME = { auto: "Auto", day: "Day", dusk: "Dusk", night: "Night" };
  const q = new URLSearchParams(location.search);
  // Settings start folded away; a shared link with settings opens them.
  if ([...q.keys()].length) document.querySelector(".scene-controls").open = true;
  const pick = (v, opts, d) => (v in opts ? v : d);

  fetch("data.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})).then((d) => {
    const a = d.avatar || {};
    const today = { mood: a.mood || "ready", action: a.action || "jog" };
    const sel = {
      season: pick(q.get("season"), SEASON, "auto"),
      time: pick(q.get("time"), TIME, "auto"),
      action: pick(q.get("action"), ACTIONS, today.action),
      mood: pick(q.get("mood"), MOODS, today.mood),
    };
    const gear = a.gear || [];
    // one medal per finished race; ?medals=n previews another count
    const medals = q.has("medals") ? Math.max(0, Math.min(40, +q.get("medals") || 0)) : (a.medals ?? 0);
    const resolve = () => {
      const now = new Date();
      const season = sel.season === "auto" ? Scene.seasonFor(now) : sel.season;
      const time = sel.time === "auto" ? Scene.timeFor(now, season) : sel.time;
      return { season, time, medals, bison: { mood: sel.mood, action: sel.action, gear } };
    };
    const scene = Scene.start($("scene"), resolve());

    const label = () => {
      const r = resolve();
      $("scene-sub").textContent = `${Scene.SEASONS[r.season].name}, ${TIME[r.time].toLowerCase()}.`;
      const isToday = sel.action === today.action && sel.mood === today.mood;
      $("scene-caption").innerHTML = `<b>${ACTIONS[sel.action]}</b> · ${MOODS[sel.mood].toLowerCase()}` +
        (isToday && a.action ? " · today's plan" : "") +
        (sel.action === "rest" && medals ? ` · ${medals} race medal${medals === 1 ? "" : "s"} on the wall` : "");
      $("scene").setAttribute("aria-label", `Bernie the bison, ${MOODS[sel.mood].toLowerCase()}, ${ACTIONS[sel.action].toLowerCase()}: ${Scene.SEASONS[r.season].name.toLowerCase()}, ${TIME[r.time].toLowerCase()}`);
    };
    const seg = (id, key, opts, mark) => {
      $(id).innerHTML = Object.entries(opts).map(([k, v]) =>
        `<button type="button" data-k="${k}" aria-pressed="${sel[key] === k}">${v}${mark && mark(k) ? " •" : ""}</button>`).join("");
      $(id).onclick = (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        sel[key] = b.dataset.k;
        $(id).querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
        const u = new URLSearchParams(sel);
        history.replaceState(null, "", "?" + u);
        scene.set(resolve());
        label();
      };
    };
    seg("ctl-season", "season", SEASON);
    seg("ctl-time", "time", TIME);
    seg("ctl-action", "action", ACTIONS, (k) => k === today.action && a.action);
    seg("ctl-mood", "mood", MOODS, (k) => k === today.mood && a.mood);
    label();
    renderToday(d);
    renderFuel(d);
    // Auto season and daylight follow the clock while the page is open.
    setInterval(() => { if (sel.season === "auto" || sel.time === "auto") { scene.set(resolve()); label(); } }, 10 * 60 * 1000);
  });

  // ---------- today's workout and fueling (same data as the dashboard) ----------
  function esc(v) { return String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  const SPORT = { swim: "Swim", bike: "Bike", run: "Run", brick: "Brick", strength: "Strength", race: "Race", rest: "Rest" };
  const pad2 = (n) => String(n).padStart(2, "0");
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}:${pad2(m % 60)} h` : `${m} min`);
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const shortDate = (s) => { const t = new Date(s + "T12:00:00"); return `${DOW[t.getDay()]} ${t.toLocaleString("en", { month: "short" })} ${t.getDate()}`; };
  const range = (r, unit = "") => (r ? `${r[0]}–${r[1]}${unit}` : "–");

  function renderToday(d) {
    const el = $("w-today");
    if (!d.sessions) { el.innerHTML = `<p class="hint">No plan data yet.</p>`; return; }
    const list = d.sessions.filter((x) => x.date === d.today && x.kind !== "rest");
    if (!list.length) {
      const next = d.sessions.find((x) => x.date > d.today && x.kind !== "rest");
      el.innerHTML = `<p class="today-title">Rest day</p><p class="sub">A walk or mobility work is fine.${
        next ? ` Next: <b>${shortDate(next.date)}</b>, ${esc(next.title)}.` : ""}</p>`;
      return;
    }
    el.innerHTML = list.map((s) => `<div class="today-item">
      <div><span class="sport ${esc(s.sport)}">${SPORT[s.sport] || esc(s.sport)}</span>${s.status === "done" ? ` <span class="muted">✓ done</span>` : ""}</div>
      <p class="today-title">${esc(s.title)}</p>
      <p class="sub">${[s.minutes ? dur(s.minutes) : "", s.run_km ? `${s.run_km} km` : "", s.swim_m ? `${s.swim_m} m` : "",
        s.planned_tss ? `${s.planned_tss} TSS` : ""].filter(Boolean).join(" · ")}${
        s.actual_min != null ? ` · <b>did ${s.actual_min} min${s.actual_km ? `, ${s.actual_km} km` : ""}</b>` : ""}</p>
      ${s.fuel ? `<p class="fuel">⛽ ${esc(s.fuel.text)}</p>` : ""}
      ${(s.notes || []).length ? `<ul class="notes">${s.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div>`).join("");
  }

  function renderFuel(d) {
    const n = d.nutrition;
    if (!n) { $("w-fuel-chart").closest(".card").hidden = true; return; }
    const today = n.days.find((r) => r.date === d.today) || {};
    const k = today.intake;
    $("w-eaten").innerHTML = `<p class="fuel-totals">${k
      ? `<b>${k.kcal ?? "–"}</b> kcal · <b>${k.protein_g ?? "–"}</b> g protein · <b>${k.carbs_g ?? "–"}</b> g carbs · <b>${k.fat_g ?? "–"}</b> g fat`
      : `<span class="muted">Nothing logged today yet.</span>`}</p>`;
    const days = n.days.filter((r) => r.date <= d.today);
    const g = n.has_weight;
    const w = 520, h = 200, pad = { l: 36, r: 6, t: 10, b: 22 };
    const vals = days.flatMap((r) => [r.intake?.carbs_g || 0, r.intake?.protein_g || 0, g ? r.carbs_g[1] : 0]);
    const step = [50, 100, 200, 250, 500].find((s) => s * 4 >= Math.max(100, ...vals)) || 500;
    const max = step * 4;
    const band = (w - pad.l - pad.r) / days.length, bw = Math.min(14, band * 0.45);
    const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
    let out = "";
    for (let v = 0; v <= max; v += step) out += `<line class="gridline" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    days.forEach((r, i) => {
      const cx = pad.l + band * i + band / 2;
      const tip = `${shortDate(r.date)}: ` + (r.intake ? `${r.intake.kcal ?? "–"} kcal, C ${r.intake.carbs_g ?? "–"} g, P ${r.intake.protein_g ?? "–"} g, F ${r.intake.fat_g ?? "–"} g` : "nothing logged");
      out += `<g><title>${esc(tip)}</title><rect x="${cx - band / 2}" y="0" width="${band}" height="${h}" fill="transparent"/>`;
      if (g) out += `<rect x="${cx - band * 0.4}" y="${y(r.carbs_g[1])}" width="${band * 0.8}" height="${y(r.carbs_g[0]) - y(r.carbs_g[1])}" rx="2" fill="var(--series-1-dim)"/>`;
      const c = r.intake?.carbs_g, p = r.intake?.protein_g;
      if (c != null) out += `<rect x="${cx - bw / 2}" y="${y(c)}" width="${bw}" height="${y(0) - y(c)}" rx="2" fill="var(--series-1)"/>`;
      if (p != null) out += `<line x1="${cx - band * 0.4}" x2="${cx + band * 0.4}" y1="${y(p)}" y2="${y(p)}" stroke="var(--swim)" stroke-width="3" stroke-linecap="round"/>`;
      out += `<text x="${cx}" y="${h - 6}" text-anchor="middle">${r.date === d.today ? "Today" : DOW[new Date(r.date + "T12:00:00").getDay()][0]}</text></g>`;
    });
    $("w-fuel-chart").innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Carbs and protein eaten per day vs carb target, last two weeks">${out}</svg>`;
  }
})();
