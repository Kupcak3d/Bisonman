const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parseDate = (s) => new Date(s + "T12:00:00");
const shortDate = (s) => { const d = parseDate(s); return `${DOW[d.getDay()]} ${d.toLocaleString("en", { month: "short" })} ${d.getDate()}`; };
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const STATUS = { done: "done", missed: "missed", today: "today", upcoming: "", no_data: "", rest: "rest" };

fetch("data.json", { cache: "no-store" }).then((r) => r.json()).then(render).catch((e) => {
  $("sub").textContent = "Couldn't load data.json: " + e.message;
});

function render(d) {
  const cur = d.sessions.find((s) => s.date >= d.today) || d.sessions[d.sessions.length - 1];
  renderHero(d, cur);
  renderBuddy(d);

  $("alerts").innerHTML = d.alerts.map((a) =>
    `<div class="alert ${a.level}"><b>${a.level === "serious" ? "⚠ Act" : "△ Note"}</b><span>${esc(a.text)}</span></div>`).join("");

  renderToday(d);
  renderUpcoming(d);
  renderTiles(d);
  renderLegs(d);
  renderTests(d);
  lineChart($("load-chart"), d.load, d.today);
  hoursChart($("hours-chart"), d.weeks, d.today);
  barChart($("km-chart"), d.weeks, d.today);
  renderRecovery(d);
  renderChanges(d);
  renderPlan(d);

  const src = [];
  const actSrc = { garmin: "Garmin", strava: "Strava" }[d.sources.activities];
  src.push(actSrc ? `Workouts from ${actSrc} ✓` : "No workout data yet");
  src.push(d.sources.garmin ? "Recovery from Garmin ✓" : "Garmin not connected");
  src.push(`${d.sources.tests} logged tests`);
  $("footer").innerHTML = `Updated ${esc(d.generated_at.replace("T", " "))} · ${src.join(" · ")}` +
    (d.plan.source ? ` · <a href="${esc(d.plan.source)}">Plan doc</a>` : "");
}

// ---------- hero ----------

const pad2 = (n) => String(n).padStart(2, "0");

function renderHero(d, cur) {
  const race = d.plan.race;
  const start = new Date(race.start || race.date + "T07:00:00-07:00").getTime();
  const tick = () => {
    const ms = Math.max(0, start - Date.now());
    $("days").textContent = Math.floor(ms / 864e5);
    $("hrs").textContent = pad2(Math.floor(ms / 36e5) % 24);
    $("mins").textContent = pad2(Math.floor(ms / 6e4) % 60);
    $("secs").textContent = pad2(Math.floor(ms / 1e3) % 60);
  };
  const result = race.result;
  if (result) {
    $("hero-eyebrow").lastChild.textContent = "Race done";
    $("countdown").innerHTML = `<div class="unit finish"><span>${esc(result.time)}</span><small>Finish</small></div>`;
    $("countdown").setAttribute("aria-label", `Finish time ${result.time}`);
    $("live").style.display = "none";
  } else {
    tick();
    setInterval(tick, 1000);
  }

  const goal = secs(race.target);
  $("goal").textContent = goal % 3600 === 3540 ? `Sub ${Math.ceil(goal / 3600)} h` : race.target;
  $("goal-meta").textContent = `${race.legs.filter((l) => l.distance).map((l) => l.distance).join(" · ")} · ${shortDate(race.date)}`;
  $("sub").innerHTML = `Week <b>${cur.week}</b> of ${d.weeks.length} · <b>${esc(cur.phase)}</b> phase`;

  $("track").innerHTML = d.plan.phases.map((p, pi) =>
    `<div class="phase p${pi}" style="flex:${p.weeks.length}" title="${esc(p.goal)}"><span class="phase-name">${esc(p.name)}</span><div class="weeks">${
      p.weeks.map((wk) => {
        const state = wk < cur.week ? "past" : wk === cur.week ? "now" : "";
        return `<span class="wk ${state}${wk === d.weeks.length ? " race" : ""}" title="Week ${wk}">${wk}</span>`;
      }).join("")}</div></div>`).join("");
}

// ---------- shared formatting ----------

// ---------- race result ----------

const secs = (t) => t.split(":").reduce((a, b) => a * 60 + Number(b), 0);
const fmt = (n) => {
  n = Math.round(n);
  const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, sec = pad2(n % 60);
  return h ? `${h}:${pad2(m)}:${sec}` : `${m}:${sec}`;
};
const vsTarget = (diff) => {
  if (Math.abs(diff) < 1) return `<span class="ok">on target</span>`;
  return `<span class="${diff > 0 ? "bad" : "fast"}">${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))}</span>`;
};

// ---------- bison ----------

const MOODS = ["exhausted", "tired", "ready", "fired_up"];
const MOOD_LABEL = { exhausted: "Exhausted", tired: "Tired", ready: "Ready", fired_up: "Fired up" };
const ACTION_LABEL = {
  swim: "Swim", ride: "Ride", hammer: "Bike intervals", brick: "Brick", sprint: "Run session", jog: "Easy run",
  strength: "Strength", race: "Race day", rest: "Rest day", recover: "Done for today",
};
const SPORT = { swim: "Swim", bike: "Bike", run: "Run", brick: "Brick", strength: "Strength", race: "Race", rest: "Rest" };
const sportTag = (s) => `<span class="sport ${s.sport}">${SPORT[s.sport] || s.sport}</span>`;

function renderBuddy(d) {
  const a = d.avatar;
  if (!a || !window.Bison) { $("buddy").hidden = true; return; }
  // ?mood=tired&action=sled previews any combination
  const q = new URLSearchParams(location.search);
  const mood = MOODS.includes(q.get("mood")) ? q.get("mood") : a.mood;
  const action = ACTION_LABEL[q.get("action")] ? q.get("action") : a.action;
  Bison.mount($("buddy-canvas"), { mood, action, gear: a.gear });

  $("buddy").dataset.mood = mood;
  const chip = $("mood-chip");
  chip.textContent = MOOD_LABEL[mood];
  chip.title = a.factors.length
    ? a.factors.map((f) => `${f.label} (${f.score}/100)`).join("\n")
    : "No Garmin or load data yet";
  $("meter").innerHTML = MOODS.map((m, i) => `<i class="${i <= MOODS.indexOf(mood) ? "on" : ""}"></i>`).join("");
  $("meter").title = a.score == null ? "No score yet" : `Score ${a.score}/100` +
    (a.readiness_score != null ? ` · readiness ${a.readiness_score}` : "") + (a.load_score != null ? ` · load ${a.load_score}` : "");
  $("buddy-today").innerHTML = `<b>${ACTION_LABEL[action]}</b>${action === a.action && !["rest", "race"].includes(action) ? ` · ${esc(a.session)}` : ""}`;
  $("gear").innerHTML = a.gear.map((g) => `<li class="${g.earned ? "earned" : ""}" title="${esc(g.note)}">${g.earned ? "✓ " : ""}${esc(g.name)}</li>`).join("");
  $("buddy-canvas").setAttribute("aria-label", `Bison avatar: ${MOOD_LABEL[mood]}, ${ACTION_LABEL[action]}`);

  const preview = mood !== a.mood || action !== a.action;
  const lines = preview ? [`Preview: ${MOOD_LABEL[mood].toLowerCase()}, ${ACTION_LABEL[action].toLowerCase()}. Remove ?mood / ?action from the URL to see today.`] : a.lines;
  let i = 0, timer = 0;
  const say = () => { $("bubble").textContent = lines[i % lines.length]; };
  const auto = () => {
    clearInterval(timer);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) timer = setInterval(() => { i++; say(); }, 9000);
  };
  say();
  auto();
  $("buddy-btn").addEventListener("click", () => { i++; say(); auto(); });
}

function badges(s) {
  const b = [];
  if (STATUS[s.status]) b.push(`<span class="badge ${s.status}">${s.status}</span>`);
  if (s.adjusted) b.push(`<span class="badge adjusted">adjusted</span>`);
  if (s.moved) b.push(`<span class="badge adjusted">moved</span>`);
  return b.join(" ");
}

const sessionTitle = (s) => esc(s.title);
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}:${pad2(m % 60)} h` : `${m} min`);
const sessionMeta = (s) => [s.minutes ? dur(s.minutes) : "", s.run_km ? `${s.run_km} km run` : "", s.swim_m ? `${s.swim_m} m swim` : ""].filter(Boolean).join(" · ");

function renderToday(d) {
  const list = d.sessions.filter((x) => x.date === d.today && x.kind !== "rest");
  if (!list.length) {
    const next = d.sessions.find((x) => x.date > d.today && x.kind !== "rest");
    $("today").innerHTML = `<p class="today-title">Rest day</p><p class="sub">A walk or mobility work is fine.${
      next ? ` Next: <b>${shortDate(next.date)}</b>, ${sessionTitle(next)}.` : ""}</p>`;
    return;
  }
  $("today").innerHTML = list.map((s) => `<div class="today-item">
    <div>${sportTag(s)} ${badges(s)}</div>
    <p class="today-title">${sessionTitle(s)}</p>
    ${s.original_title ? `<p class="was">${esc(s.original_title)}</p>` : ""}
    <p class="sub">${sessionMeta(s)}${sessionMeta(s) ? " · " : ""}${esc(s.phase)}</p>
    ${s.notes.length ? `<ul class="notes">${s.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div>`).join("");
}

function dayRows(list) {
  const byDay = {};
  list.forEach((s) => (byDay[s.date] ||= []).push(s));
  return Object.entries(byDay).map(([date, ss]) => `<li><span class="when">${shortDate(date)}</span>
    <span class="what">${ss.map((s) => `<span class="line">${sportTag(s)} ${sessionTitle(s)} ${badges(s)}
      ${s.original_title ? `<small class="was">${esc(s.original_title)}</small>` : ""}
      ${(s.notes || []).map((n) => `<small>${esc(n)}</small>`).join("")}
      ${s.actual_pace ? `<small>Ran ${s.actual_pace}/km</small>` : ""}</span>`).join("")}</span></li>`).join("");
}

function renderUpcoming(d) {
  const end = addDays(d.today, 7);
  $("upcoming").innerHTML = dayRows(d.sessions.filter((s) => s.date > d.today && s.date <= end)) || "<li>Nothing scheduled.</li>";
}

function renderTiles(d) {
  const p = d.projection;
  const l = d.load[d.load.length - 1] || {};
  const w = d.wellness[d.wellness.length - 1] || {};
  const delta = p.delta_s;
  const fmtDelta = `${delta <= 0 ? "−" : "+"}${Math.floor(Math.abs(delta) / 60)}:${String(Math.abs(delta) % 60).padStart(2, "0")}`;
  const tiles = [
    ["Projected finish", p.total, `<span class="${delta < 0 ? "fast" : delta === 0 ? "ok" : "bad"}">${fmtDelta}</span> vs ${p.target} · run ${p.run_pace}/km`],
    ["Form", l.tsb ?? "–", l.tsb == null ? "" : l.tsb < -20 ? "Heavy fatigue" : l.tsb < -5 ? "Training hard (normal)" : "Fresh"],
    ["Load ratio", l.acwr ?? "–", "Acute:chronic. Aim 0.8–1.3"],
    ["Readiness", w.readiness ?? "–", w.date ? `<span title="0–100 from HRV and resting HR vs your 7-day normal, sleep score and Body Battery">HRV ${w.hrv ?? "–"} · sleep ${w.sleep_score ?? "–"} · RHR ${w.resting_hr ?? "–"}</span>` : "Connect Garmin"],
    vo2Tile(d.vo2max || [], d.repo),
  ];
  $("tiles").innerHTML = tiles.map(([label, value, foot]) =>
    `<div class="tile"><div class="label">${label}</div><div class="value">${esc(value)}</div><div class="foot">${foot}</div></div>`).join("");
}

// ---------- charts ----------

function vo2Tile(v, repo) {
  const est = v.estimate || [], watch = v.watch || [];
  const log = repo ? `<a href="https://github.com/${repo}/issues/new?template=vo2max-log.yml" target="_blank" rel="noopener">Log from your watch</a>` : "";
  const line = est.length ? est : watch;
  const last = line[line.length - 1];
  if (!last) return ["VO2 max", "–", log || "No runs with heart rate yet"];
  // Compare with the latest point at least 4 weeks before the current one.
  const base = [...line].reverse().find((r) => r.date <= addDays(last.date, -28));
  const diff = base ? Math.round((last.value - base.value) * 10) / 10 : null;
  const change = diff == null ? "" : diff === 0 ? "No change vs 4 wks ago<br>"
    : `<span class="${diff > 0 ? "ok" : "bad"}">${diff > 0 ? "+" : "−"}${Math.abs(diff)}</span> vs 4 wks ago<br>`;
  const w = watch[watch.length - 1];
  const source = !est.length ? `Watch, ${shortDate(last.date)}`
    : w ? (v.calibration ? `From runs, matched to watch (${w.value}, ${shortDate(w.date)})`
                         : `From runs · watch ${w.value}, ${shortDate(w.date)}`)
    : "Estimated from runs";
  const legend = est.length && watch.length ? `<div class="spark-legend"><span class="key s1"></span>Runs <span class="dot"></span>Watch</div>` : "";
  return ["VO2 max", Math.round(last.value), `${change}${source}${log ? ` · ${log}` : ""}${sparkline(line, est.length ? watch : [])}${legend}`];
}

function sparkline(line, dots) {
  if (line.length + dots.length < 2) return "";
  const all = [...line, ...dots], w = 160, h = 28;
  const t = (d) => parseDate(d).getTime();
  const t0 = Math.min(...all.map((r) => t(r.date))), t1 = Math.max(...all.map((r) => t(r.date)));
  const lo = Math.min(...all.map((r) => r.value)) - 0.5, hi = Math.max(...all.map((r) => r.value)) + 0.5;
  const x = (r) => (t1 > t0 ? ((t(r.date) - t0) / (t1 - t0)) * w : w / 2), y = (r) => h - ((r.value - lo) / (hi - lo)) * h;
  // Zero-length round-capped lines draw as circles that survive the non-uniform scaling.
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="VO2 max trend, last 12 weeks">
    <polyline points="${line.map((r) => `${x(r)},${y(r)}`).join(" ")}" />
    ${dots.map((r) => `<line class="dot" x1="${x(r)}" y1="${y(r)}" x2="${x(r)}" y2="${y(r)}"><title>Watch ${r.value}, ${shortDate(r.date)}</title></line>`).join("")}</svg>`;
}

const tip = $("tip");
function showTip(e, html) {
  tip.innerHTML = html; tip.hidden = false;
  const x = Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
  tip.style.left = x + "px"; tip.style.top = (e.clientY + 12) + "px";
}
const hideTip = () => { tip.hidden = true; };

function axisY(max, h, pad, w) {
  const step = niceStep(max / 4);
  let out = "";
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = h - pad.b - (v / max) * (h - pad.t - pad.b);
    out += `<line class="gridline" x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}"/><text x="${pad.l - 6}" y="${y + 4}" text-anchor="end">${Math.round(v)}</text>`;
  }
  return out;
}
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) || p * 10;
}

function lineChart(el, rows, today) {
  if (!rows.length || rows.every((r) => !r.ctl && !r.atl)) { el.innerHTML = `<p class="hint">No activity data yet.</p>`; return; }
  const w = 520, h = 220, pad = { l: 34, r: 56, t: 10, b: 22 };
  const max = niceStep(Math.max(...rows.map((r) => Math.max(r.ctl, r.atl))) / 4) * 4;
  const x = (i) => pad.l + (i / (rows.length - 1)) * (w - pad.l - pad.r);
  const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const path = (k) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join("");
  const last = rows.length - 1;
  const ticks = rows.map((r, i) => (i % 14 === 0 ? `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${shortDate(r.date).slice(4)}</text>` : "")).join("");
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Fitness and fatigue, last 8 weeks">
    ${axisY(max, h, pad, w)}${ticks}
    <path d="${path("ctl")}" fill="none" stroke="var(--series-1)" stroke-width="2"/>
    <path d="${path("atl")}" fill="none" stroke="var(--series-2)" stroke-width="2"/>
    <text x="${x(last) + 6}" y="${y(rows[last].ctl) + 4}">Fitness</text>
    <text x="${x(last) + 6}" y="${y(rows[last].atl) + 4}">Fatigue</text>
    <line id="xh" class="today-line" y1="${pad.t}" y2="${h - pad.b}" visibility="hidden"/>
    <rect x="${pad.l}" y="0" width="${w - pad.l - pad.r}" height="${h}" fill="transparent"/>
  </svg>`;
  const svg = el.querySelector("svg"), xh = svg.querySelector("#xh");
  svg.addEventListener("pointermove", (e) => {
    const b = svg.getBoundingClientRect();
    const px = (e.clientX - b.left) * (w / b.width);
    const i = Math.max(0, Math.min(last, Math.round(((px - pad.l) / (w - pad.l - pad.r)) * last)));
    const r = rows[i];
    xh.setAttribute("x1", x(i)); xh.setAttribute("x2", x(i)); xh.setAttribute("visibility", "visible");
    showTip(e, `<b>${shortDate(r.date)}</b><br>Fitness ${r.ctl} · Fatigue ${r.atl}<br>Form ${r.tsb} · Load that day ${r.load}`);
  });
  svg.addEventListener("pointerleave", () => { hideTip(); xh.setAttribute("visibility", "hidden"); });
}

function barChart(el, weeks, today) {
  const w = el.classList.contains("full") ? 1040 : 520, h = 220, pad = { l: 34, r: 8, t: 10, b: 22 };
  const max = niceStep(Math.max(...weeks.map((r) => Math.max(r.planned_km, r.actual_km || 0))) / 4) * 4;
  const band = (w - pad.l - pad.r) / weeks.length;
  const bw = Math.min(14, (band - 8) / 2);
  const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const bar = (x, v, fill) => {
    const top = y(v), base = y(0), hh = Math.max(0, base - top), r = Math.min(4, hh);
    return `<path d="M${x},${base}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${base}Z" fill="${fill}"/>`;
  };
  let marks = "";
  weeks.forEach((r, i) => {
    const cx = pad.l + band * i + band / 2;
    marks += bar(cx - bw - 1, r.planned_km, "var(--series-1-dim)");
    if (r.actual_km != null) marks += bar(cx + 1, r.actual_km, "var(--series-1)");
    if (i % 2 === 0 || weeks.length < 16) marks += `<text x="${cx}" y="${h - 6}" text-anchor="middle">${r.week}</text>`;
    marks += `<rect data-i="${i}" x="${cx - band / 2}" y="0" width="${band}" height="${h}" fill="transparent"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Weekly running km, planned vs actual">${axisY(max, h, pad, w)}${marks}</svg>`;
  el.querySelectorAll("rect[data-i]").forEach((rect) => {
    rect.addEventListener("pointermove", (e) => {
      const r = weeks[rect.dataset.i];
      showTip(e, `<b>Week ${r.week}</b> (from ${shortDate(r.start)})<br>Planned ${r.planned_km} km<br>Actual ${r.actual_km ?? "–"} km`);
    });
    rect.addEventListener("pointerleave", hideTip);
  });
}

const SPORT_COLORS = { swim: "var(--swim)", bike: "var(--bike)", run: "var(--run)" };

function hoursChart(el, weeks, today) {
  const w = 520, h = 220, pad = { l: 34, r: 8, t: 10, b: 22 };
  const sum = (o) => (o ? o.swim + o.bike + o.run : 0);
  const max = niceStep(Math.max(...weeks.map((r) => Math.max(sum(r.planned_h), sum(r.actual_h)))) / 4) * 4;
  const band = (w - pad.l - pad.r) / weeks.length;
  const bw = Math.max(3, Math.min(10, (band - 4) / 2));
  const y = (v) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  const stack = (x, o, dim) => {
    let base = 0, out = "";
    for (const k of ["swim", "bike", "run"]) {
      const v = o[k];
      if (v > 0) out += `<rect x="${x}" y="${y(base + v)}" width="${bw}" height="${Math.max(0, y(base) - y(base + v) - 1)}" fill="${SPORT_COLORS[k]}" opacity="${dim ? 0.3 : 1}"/>`;
      base += v;
    }
    return out;
  };
  let marks = "";
  weeks.forEach((r, i) => {
    const cx = pad.l + band * i + band / 2;
    marks += stack(cx - bw - 0.5, r.planned_h, true);
    if (r.actual_h) marks += stack(cx + 0.5, r.actual_h, false);
    if (i % 2 === 0 || weeks.length < 16) marks += `<text x="${cx}" y="${h - 6}" text-anchor="middle">${r.week}</text>`;
    marks += `<rect data-i="${i}" x="${cx - band / 2}" y="0" width="${band}" height="${h}" fill="transparent"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Weekly hours by sport, planned vs recorded">${axisY(max, h, pad, w)}${marks}</svg>`;
  const f = (v) => `${Math.floor(v)}:${pad2(Math.round((v % 1) * 60))}`;
  el.querySelectorAll("rect[data-i]").forEach((rect) => {
    rect.addEventListener("pointermove", (e) => {
      const r = weeks[rect.dataset.i], p = r.planned_h, a = r.actual_h;
      showTip(e, `<b>Week ${r.week}</b> (from ${shortDate(r.start)})<br>` + ["swim", "bike", "run"].map((k) =>
        `${SPORT[k]}: ${f(p[k])} planned${a ? `, ${f(a[k])} done` : ""}`).join("<br>") + `<br>Total ${f(sum(p))}${a ? ` / ${f(sum(a))}` : ""}`);
    });
    rect.addEventListener("pointerleave", hideTip);
  });
}

// ---------- tables ----------

function renderLegs(d) {
  const p = d.projection;
  $("legs").innerHTML = `<tr><th>Leg</th><th class="num">Estimate</th><th class="num">Target</th><th>vs target</th><th class="wide">Based on</th></tr>` +
    p.legs.map((l) => `<tr class="${l.key}"><td>${esc(l.name)}${l.distance ? ` <small class="muted">${esc(l.distance)}</small>` : ""}</td>
      <td class="num">${esc(l.estimate)}</td><td class="num" title="${esc(l.note || "")}">${esc(l.target)}</td><td>${vsTarget(l.delta_s)}</td>
      <td class="wide">${esc(l.basis)}</td></tr>`).join("") +
    `<tr class="total"><td><b>Finish</b></td><td class="num"><b>${esc(p.total)}</b></td><td class="num">${esc(p.target)}</td><td>${vsTarget(p.delta_s)}</td><td class="wide"></td></tr>`;
}

function renderTests(d) {
  if (d.repo) {
    const btn = $("test-btn");
    btn.href = `https://github.com/${d.repo}/issues/new?template=test-log.yml`;
    btn.removeAttribute("aria-disabled");
  }
  const src = (t) => (t.source === "guess" ? "first guess" : t.date ? shortDate(t.date) : "");
  $("tests").innerHTML = `<tr><th>Test</th><th class="num">Latest</th><th>When</th><th class="wide">Sets</th></tr>` +
    d.tests.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.value == null ? "–" : esc(t.value)}</td>
      <td>${t.value == null ? `<span class="muted">not tested</span>` : esc(src(t))}</td><td class="wide">${esc(t.sets)}</td></tr>`).join("");
}

function renderRecovery(d) {
  const rows = d.wellness.slice(-7).reverse();
  const low = Object.fromEntries(d.readiness.map((r) => [r.date, r]));
  if (!rows.length) { $("recovery").innerHTML = `<tr><td>No Garmin data yet.</td></tr>`; return; }
  $("recovery").innerHTML = `<tr><th>Day</th><th class="num">Readiness</th><th class="num">HRV</th><th class="num">Sleep</th><th class="num">RHR</th><th></th></tr>` +
    rows.map((w) => `<tr><td>${shortDate(w.date)}</td><td class="num">${w.readiness ?? "–"}</td><td class="num">${w.hrv ?? "–"}</td>
      <td class="num">${w.sleep_score ?? "–"}</td><td class="num">${w.resting_hr ?? "–"}</td>
      <td>${low[w.date]?.low ? `<span class="bad" title="${esc(low[w.date].reasons.join("; "))}">▼ low</span>` : ""}</td></tr>`).join("");
}

function renderChanges(d) {
  $("changes").innerHTML = d.changes.length
    ? d.changes.map((c) => `<li><b>${shortDate(c.date)}:</b> ${esc(c.change)}<small>${esc(c.reason)}</small></li>`).join("")
    : `<li>No changes. The plan is running as written.</li>`;
}

function renderPlan(d) {
  const byWeek = {};
  d.sessions.forEach((s) => (byWeek[s.week] ||= []).push(s));
  const cur = (d.sessions.find((s) => s.date >= d.today) || {}).week;
  $("plan").innerHTML = Object.entries(byWeek).map(([wk, list]) => {
    const vol = d.weeks.find((w) => w.week == wk);
    const hrs = Object.values(vol.planned_h).reduce((a, b) => a + b, 0) + list.filter((s) => s.sport === "strength").reduce((a, s) => a + s.minutes / 60, 0);
    return `<details class="week" ${wk == cur ? "open" : ""}><summary>Week ${wk} <small>· ${esc(list[0].phase)} · ${shortDate(vol.start)} · ${hrs.toFixed(1)} h · ${vol.planned_km} km running planned${vol.actual_km != null ? `, ${vol.actual_km} km done` : ""}</small></summary>
      <ol class="sessions">${dayRows(list)}</ol></details>`;
  }).join("");
}
