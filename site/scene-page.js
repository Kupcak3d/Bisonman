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
    // Auto season and daylight follow the clock while the page is open.
    setInterval(() => { if (sel.season === "auto" || sel.time === "auto") { scene.set(resolve()); label(); } }, 10 * 60 * 1000);
  });
})();
