// Fueling bars shared by the dashboard and Bernie's world: for each day, carbs and protein,
// each as a faint goal bar with the eaten bar in front, numbers printed on both.
window.fuelBars = function (el, days, hasWeight, today, width) {
  const mid = (r, step) => (r ? Math.round((r[0] + r[1]) / 2 / step) * step : null);
  const rows = days.map((r) => ({
    date: r.date,
    carbs: { goal: hasWeight ? mid(r.carbs_g, 10) : null, ate: r.intake?.carbs_g ?? null },
    protein: { goal: hasWeight ? mid(r.protein_g, 5) : null, ate: r.intake?.protein_g ?? null },
    kcal: { goal: r.kcal_goal ?? null, ate: r.intake?.kcal ?? null },
  }));
  const showKcal = rows.some((r) => r.kcal.goal != null || r.kcal.ate != null);
  const w = width, h = 230, pad = { l: 6, r: 6, t: 30, b: 40 };
  // Grams and kcal get their own scales: calories are drawn against the largest kcal value.
  const top = Math.max(100, ...rows.flatMap((r) => [r.carbs.goal, r.carbs.ate, r.protein.goal, r.protein.ate].map((v) => v || 0)));
  const topK = Math.max(1000, ...rows.flatMap((r) => [r.kcal.goal, r.kcal.ate].map((v) => v || 0)));
  let scale = top;
  const y = (v) => h - pad.b - (v / scale) * (h - pad.t - pad.b);
  const band = (w - pad.l - pad.r) / rows.length;
  const gw = Math.min(30, band * (showKcal ? 0.27 : 0.4)), aw = gw * 0.6;
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const bar = (cx, m, color) => {
    let s = "";
    if (m.goal != null) s += `<rect x="${cx - gw / 2}" y="${y(m.goal)}" width="${gw}" height="${y(0) - y(m.goal)}" rx="3" fill="${color}" opacity=".22"/>`;
    if (m.ate != null) s += `<rect x="${cx - aw / 2}" y="${y(m.ate)}" width="${aw}" height="${y(0) - y(m.ate)}" rx="2" fill="${color}"/>`;
    const tops = [m.goal, m.ate].filter((v) => v != null);
    if (m.ate != null) s += `<text class="v" x="${cx}" y="${Math.min(...tops.map(y)) - 14}" text-anchor="middle">${m.ate}</text>`;
    if (m.goal != null) s += `<text class="g" x="${cx}" y="${Math.min(...tops.map(y)) - 3}" text-anchor="middle">/${m.goal}</text>`;
    return s;
  };
  let out = `<line class="gridline" x1="${pad.l}" x2="${w - pad.r}" y1="${y(0)}" y2="${y(0)}"/>`;
  rows.forEach((r, i) => {
    const cx = pad.l + band * i + band / 2;
    if (showKcal) {
      const off = gw * 1.12;
      scale = top;
      out += bar(cx - off, r.carbs, "var(--series-1)") + bar(cx, r.protein, "var(--swim)");
      scale = topK;
      out += bar(cx + off, r.kcal, "var(--bike)");
    } else {
      const off = gw * 0.62;
      out += bar(cx - off, r.carbs, "var(--series-1)") + bar(cx + off, r.protein, "var(--swim)");
    }
    const t = new Date(r.date + "T12:00:00");
    out += `<text x="${cx}" y="${h - pad.b + 16}" text-anchor="middle" class="${r.date === today ? "d now" : "d"}">${r.date === today ? "Today" : DOW[t.getDay()]}</text>`;
    out += `<text x="${cx}" y="${h - pad.b + 30}" text-anchor="middle">${t.toLocaleString("en", { month: "short" })} ${t.getDate()}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Carbs, protein and calories eaten vs goal, last ${rows.length} days">${out}</svg>`;
};
