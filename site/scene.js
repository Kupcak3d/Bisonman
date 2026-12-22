// Bernie's world: a wide pixel scene around the same Bernie as the dashboard.
// November to March he trains around a snowy mountain chalet; April to October
// around a cottage on a lake in the woods. The scene scrolls in layers by how far
// he has travelled, so hills, trees and houses move at different speeds and stop
// when he stops. Everything that could overlap him sits behind him, except weather
// and the low foreground strip under his feet.
(() => {
  const $ = (id) => document.getElementById(id);
  const SW = 256, SH = 112, GY = 96;               // scene size and ground line
  const OX = 70, OY = GY - Bison.G;                 // where his sprite sits in the scene

  // ---------- small helpers ----------

  // A fixed pseudo-random number per (n, salt), so trees and rocks keep their places.
  const rnd = (n, salt = 0) => {
    let h = (n * 374761393 + salt * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const mod = (a, n) => ((a % n) + n) % n;
  let g;                                            // 2D context of the scene buffer
  const rect = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const dot = (x, y, c) => rect(x, y, 1, 1, c);
  // Lit windows, painted again after dusk or night dims the scene so they glow.
  let lights = [];
  const glowRect = (x, y, w, h, c, lit) => { rect(x, y, w, h, c); if (lit) lights.push([x, y, w, h, c]); };

  // ---------- palettes ----------

  const SEASONS = {
    winter: {
      name: "Winter at the chalet",
      sky: { day: ["#8fb4d8", "#d8e6f2"], dusk: ["#3a3f74", "#e89a8a"], night: ["#0b1030", "#24305a"] },
      far: ["#e8eef6", "#9fb0c8", "#6f82a0"],        // snow, lit rock, shadowed rock
      mid: ["#2e5a4c", "#1d3e34", "#f4f8fc"],        // pine, pine shadow, snow on branches
      field: ["#e6eef6", "#c4d2e2"],
      ground: ["#f2f6fa", "#c8d6e6", "#9fb2c8"],     // packed snow path
      water: ["#2e7f9a", "#1c5a72", "#bfe8f2"],      // the hot spring
    },
    summer: {
      name: "Summer at the lake cottage",
      sky: { day: ["#4aa0e8", "#bfe2fa"], dusk: ["#4a3a78", "#f0a060"], night: ["#081028", "#1c2850"] },
      far: ["#eef4fa", "#6f8fb0", "#4e6c8e"],
      mid: ["#2f6a3a", "#1e4a28", "#4f9a48"],        // pine, pine shadow, leafy tree
      field: ["#5aa04a", "#3f8238"],
      ground: ["#c9a16a", "#a88050", "#5aa04a"],     // dirt path, its edge, grass
      water: ["#2f7fc0", "#1d5a96", "#bfe4ff"],
    },
  };

  function seasonFor(date) {
    const m = date.getMonth();                       // 0 = Jan
    return m >= 10 || m <= 2 ? "winter" : "summer";  // Nov–Mar snow, Apr–Oct lake
  }
  function timeFor(date, season) {
    const h = date.getHours() + date.getMinutes() / 60;
    const [rise, set] = season === "winter" ? [7.8, 16.3] : [5.5, 20.8];  // about Vancouver's
    if (h >= rise + 0.5 && h < set - 0.5) return "day";
    if (h >= rise - 0.7 && h < set + 0.7) return "dusk";
    return "night";
  }

  // ---------- layers ----------

  function sky(P, tod, t) {
    const [top, bottom] = P.sky[tod];
    const grad = g.createLinearGradient(0, 0, 0, GY);
    grad.addColorStop(0, top); grad.addColorStop(1, bottom);
    g.fillStyle = grad; g.fillRect(0, 0, SW, SH);
    if (tod === "night") {
      for (let i = 0; i < 60; i++) {
        const twinkle = Math.sin(t * 2 + i * 7) > 0.6 ? "#ffffff" : "#9aa8d0";
        dot(Math.floor(rnd(i, 1) * SW), Math.floor(rnd(i, 2) * 50), twinkle);
      }
      disc(206, 18, 6, "#f4f0d8", "#d8d2b0");      // moon
    } else if (tod === "day") {
      disc(40, 18, 7, "#fff6c8", "#fff6c8");        // sun
    } else {
      disc(200, GY - 34, 9, "#ffd08a", "#ff9a5a");  // low sun
    }
  }
  function disc(cx, cy, r, c, edge) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = Math.hypot(x, y);
      if (d <= r) dot(cx + x, cy + y, d > r - 1.5 ? edge : c);
    }
  }

  // Slow clouds; they drift on their own and a little with travel.
  function clouds(P, tod, t, travel) {
    const c = tod === "night" ? "#2a3460" : tod === "dusk" ? "#e8b0a0" : "#ffffff";
    const sh = tod === "night" ? "#1c2448" : tod === "dusk" ? "#b07890" : "#d8e4f0";
    for (let i = 0; i < 4; i++) {
      const x = mod(rnd(i, 9) * 360 - t * 1.5 - travel * 0.03, 360) - 52;
      const y = 10 + rnd(i, 8) * 24, w = 22 + rnd(i, 7) * 20;
      blob(x, y, w, c, sh);
    }
  }
  function blob(x, y, w, c, sh) {
    for (let k = 0; k < 4; k++) {
      const cx = x + (k + 0.5) * (w / 4), r = 3 + (k === 1 || k === 2 ? 3 : 1);
      for (let yy = -r; yy <= 0; yy++) for (let xx = -r - 2; xx <= r + 2; xx++) {
        if ((xx * xx) / ((r + 2) * (r + 2)) + (yy * yy) / (r * r) <= 1) dot(cx + xx, y + yy, c);
      }
    }
    rect(x + 2, y + 1, w - 4, 1, sh);
  }

  const shade = (c) => c === "#e8eef6" ? "#c4d0e2" : c === "#eef4fa" ? "#c8d6e8" : "#7a86a6";
  // Far mountains: a ridge made of a few sine waves, snow above a line.
  function mountains(P, travel, tod) {
    const far = tod === "night" ? ["#9aa6c4", "#56628a", "#3e486a"] : P.far;
    const off = travel * 0.06;
    for (let x = 0; x < SW; x++) {
      const u = x + off;
      // triangle waves make peaks with straight flanks
      const tri = (v) => 1 - 2 * Math.abs(mod(v, 1) - 0.5);
      const ridge = (v) => 22 + tri(v / 150) ** 1.4 * 30 + tri(v / 53 + 0.3) * 9 + tri(v / 19) * 2;
      const h = ridge(u), top = GY - 14 - h;
      const lit = ridge(u + 1) > h;                  // rising to the right: lit from the left
      const winter = P === SEASONS.winter;
      for (let y = Math.floor(top); y < GY - 10; y++) {
        // snow all the way down in winter; only on the high peaks in summer
        const snowLine = winter ? top + 24 : Math.min(top + 6, GY - 58);
        dot(x, y, y < snowLine ? (lit ? far[0] : shade(far[0])) : lit ? far[1] : far[2]);
      }
    }
  }

  // A pine as stacked tiers, with snow on each tier in winter.
  function pine(x, base, h, P, snowy) {
    const tiers = Math.max(3, Math.round(h / 6));
    rect(x - 1, base - 3, 2, 3, "#4a3020");
    for (let k = 0; k < tiers; k++) {
      const y0 = base - 3 - (k + 1) * (h / tiers) - 2, rows = Math.ceil(h / tiers) + 2;
      const half = (tiers - k) * 1.6 + 1.5;
      for (let r = 0; r < rows; r++) {
        const w = Math.round((half * (r + 1)) / rows);
        rect(x - w, y0 + r, w, 1, P.mid[0]);
        rect(x, y0 + r, w + 1, 1, P.mid[1]);
        if (snowy && r === rows - 1) { rect(x - w, y0 + r, w - 1, 1, P.mid[2]); rect(x + 2, y0 + r, w - 2, 1, "#dfe8f2"); }
      }
      if (snowy) dot(x, y0, P.mid[2]);
    }
  }
  function leafy(x, base, h, P) {
    rect(x - 1, base - h * 0.45, 2, h * 0.45, "#5a3a22");
    const r = h * 0.32, cy = base - h * 0.6;
    for (let y = -r; y <= r; y++) for (let xx = -r; xx <= r; xx++) {
      if (xx * xx + y * y * 1.3 <= r * r) dot(x + xx, cy + y, xx + y < -r * 0.3 ? "#6ab85a" : xx + y > r * 0.4 ? "#2f6a30" : P.mid[2]);
    }
  }

  // A band of trees that repeats every `period` pixels.
  function forest(P, season, travel, f, base, scale, salt) {
    const period = 300, off = travel * f;
    for (let i = 0; i < 26; i++) {
      const x = mod(rnd(i, salt) * period - off, period) - 22;
      const h = (14 + rnd(i, salt + 1) * 14) * scale;
      if (season === "summer" && rnd(i, salt + 2) < 0.35) leafy(x, base, h * 0.8, P);
      else pine(x, base, h, P, season === "winter");
    }
  }

  // The house: a chalet (winter) or a cottage with a dock (summer). It comes past
  // every so often, and sits just behind Bernie whenever he hasn't moved.
  const HOUSE_PERIOD = 520, HOUSE_F = 0.42;
  function houseX(travel) { return mod(OX + 70 - travel * HOUSE_F + 60, HOUSE_PERIOD) - 60; }

  function chalet(x, base, lit, t) {
    const wood = "#8a5530", woodD = "#5e3820", trim = "#3a2416";
    rect(x, base - 22, 46, 22, wood);
    for (let y = base - 20; y < base; y += 3) rect(x, y, 46, 1, woodD);
    // steep roof, heavy snow
    for (let r = 0; r < 20; r++) {
      const w = 28 - r * 1.25;
      rect(x + 23 - w, base - 22 - r, w * 2, 1, r < 3 ? trim : "#f4f8fc");
      dot(x + 23 - w, base - 22 - r, "#c8d6e6");
    }
    rect(x + 32, base - 40, 5, 10, "#6a6a72"); rect(x + 31, base - 42, 7, 2, "#f4f8fc");
    // chimney smoke
    for (let k = 0; k < 5; k++) {
      const q = (t * 0.25 + k / 5) % 1;
      const sx = x + 34 + q * 14 + Math.sin(q * 6 + k) * 2, sy = base - 44 - q * 26;
      disc(Math.round(sx), Math.round(sy), q < 0.5 ? 1 : 2, q < 0.6 ? "#d8dde6" : "#b8c0cc", "#c8d0da");
    }
    const glow = lit ? "#ffd36a" : "#8fb0cc";
    [[5, 12], [17, 12], [29, 12]].forEach(([wx, wh]) => { rect(x + wx, base - 17, 9, wh - 4, trim); glowRect(x + wx + 1, base - 16, 3, wh - 6, glow, lit); glowRect(x + wx + 5, base - 16, 3, wh - 6, glow, lit); });
    rect(x + 41, base - 14, 4, 14, trim);           // door
    rect(x + 16, base - 30, 14, 6, trim); glowRect(x + 17, base - 29, 12, 4, glow, lit);  // gable window
    rect(x - 2, base - 1, 50, 1, "#c8d6e6");
    // skis against the wall
    rect(x + 46, base - 16, 1, 16, "#e0402a"); rect(x + 48, base - 15, 1, 15, "#2f8ae0");
  }

  function cottage(x, base, lit) {
    const wall = "#c6a070", wallD = "#9a7448", roof = "#8a3a2c", roofD = "#5e2218", trim = "#3a2416";
    rect(x, base - 16, 40, 16, wall);
    for (let y = base - 14; y < base; y += 3) rect(x, y, 40, 1, wallD);
    for (let r = 0; r < 10; r++) {
      const w = 24 - r * 1.9;
      rect(x + 20 - w, base - 16 - r, w * 2, 1, r % 3 === 0 ? roofD : roof);
    }
    rect(x + 28, base - 30, 4, 8, "#6a5a50");
    const glow = lit ? "#ffd36a" : "#a8d0ee";
    [[5], [25]].forEach(([wx]) => { rect(x + wx, base - 12, 9, 7, trim); glowRect(x + wx + 1, base - 11, 3, 5, glow, lit); glowRect(x + wx + 5, base - 11, 3, 5, glow, lit); });
    rect(x + 16, base - 11, 5, 11, trim);
    // porch and the dock out into the lake, with a canoe
    rect(x - 6, base - 1, 52, 1, "#6a4a2a");
    rect(x + 42, base + 1, 34, 2, "#8a6a42"); for (let k = 0; k < 4; k++) rect(x + 44 + k * 9, base + 3, 1, 3, "#4a3020");
    rect(x + 50, base + 5, 18, 2, "#e0402a"); rect(x + 52, base + 4, 14, 1, "#b01800");
  }

  // Middle distance between the trees and the path: a lake in summer, a snowy
  // meadow with a frozen pond in winter.
  const LAKE_TOP = GY - 15;
  function middle(P, season, travel, t, tod) {
    if (season === "summer") {
      rect(0, LAKE_TOP, SW, GY - LAKE_TOP, P.water[0]);
      rect(0, LAKE_TOP, SW, 1, P.water[2]);
      for (let i = 0; i < 18; i++) {
        const x = mod(rnd(i, 30) * SW - travel * 0.5 + Math.sin(t + i) * 2, SW), y = LAKE_TOP + 2 + Math.floor(rnd(i, 31) * 10);
        if (Math.sin(t * 2 + i) > 0) rect(x, y, 3, 1, tod === "day" ? "#9ad0f6" : "#3a5a88");
      }
      rect(0, LAKE_TOP + 9, SW, GY - LAKE_TOP - 9, P.water[1]);
    } else {
      rect(0, LAKE_TOP, SW, GY - LAKE_TOP, P.field[0]);
      const px = mod(150 - travel * 0.55, 420) - 80;   // frozen pond
      for (let y = 0; y < 5; y++) rect(px + 4 - y, LAKE_TOP + 4 + y, 60 - (4 - y) * 2 + y * 2, 1, y % 2 ? "#b8d8ea" : "#cfe6f4");
      for (let i = 0; i < 14; i++) rect(mod(rnd(i, 40) * SW - travel * 0.55, SW), LAKE_TOP + 1 + rnd(i, 41) * 12, 4, 1, P.field[1]);
    }
  }

  // The path he runs on. It moves exactly with his own travel.
  function path(P, season, travel) {
    rect(0, GY, SW, SH - GY, P.ground[0]);
    rect(0, GY, SW, 1, P.ground[1]);
    if (season === "summer") rect(0, GY - 1, SW, 1, P.ground[2]);
    for (let i = 0; i < 30; i++) {
      const x = mod(rnd(i, 50) * 480 - travel, 480) - 10, y = GY + 2 + Math.floor(rnd(i, 51) * 6);
      rect(x, y, 2 + Math.floor(rnd(i, 52) * 3), 1, P.ground[1]);
    }
  }
  // Low things in the very front: under his feet only, never over him.
  function foreground(P, season, travel, t) {
    const top = GY + 8;
    rect(0, top + 2, SW, SH - top - 2, season === "summer" ? P.ground[2] : P.ground[0]);
    for (let i = 0; i < 16; i++) {
      const x = mod(rnd(i, 60) * 400 - travel * 1.25, 400) - 10;
      if (season === "summer") {
        for (let k = 0; k < 4; k++) rect(x + k * 2, top + 2 - (k % 2) - Math.round(Math.sin(t * 2 + i + k) * 0.5), 1, 3 + (k % 2), "#3f8238");
        if (rnd(i, 61) < 0.4) dot(x + 3, top - 1, rnd(i, 62) < 0.5 ? "#f4e04a" : "#f0f0f0");
      } else {
        for (let k = -4; k <= 4; k++) rect(x + k, top + 2 - Math.round(Math.cos((k / 4) * 1.5) * 2), 1, 3, k < 0 ? "#ffffff" : "#d4e0ec");
      }
    }
  }

  // Water he swims in, across the whole scene, matched pixel for pixel with the
  // wave line Bernie's own sprite draws so the two join up.
  function swimWater(P, info, travel) {
    const level = OY + info.waterLevel;
    const x0 = info.waterFrom != null ? OX + Math.round(info.waterFrom) : 0;
    const x1 = info.waterTo != null ? OX + Math.round(info.waterTo) : SW;
    for (let x = Math.max(0, x0); x < Math.min(SW, x1); x++) {
      const u = x - OX;
      const crest = level + Math.round(Math.sin((u + travel) * 0.35) * 0.8);
      rect(x, crest, 1, SH - crest, P.water[0]);
      rect(x, crest + 8, 1, SH - crest - 8, P.water[1]);
      if (mod(u + Math.floor(travel), 9) < 4) dot(x, crest, "#9ad8ff");
    }
    return [x0, x1, level];
  }
  // The far bank seen across the water while he swims.
  function farBank(P, season, travel, level) {
    const y = level - 2;
    rect(0, y, SW, 2, season === "winter" ? P.field[0] : P.field[1]);
  }
  // A hot spring steams in the snow.
  function steam(level, t) {
    for (let i = 0; i < 10; i++) {
      const q = (t * 0.35 + i / 10) % 1;
      const x = mod(rnd(i, 70) * SW + Math.sin(q * 5 + i) * 4, SW), y = level - 2 - q * 18;
      if (q < 0.7) rect(x, y, q < 0.35 ? 2 : 1, 1, "rgba(240,244,250,0.7)");
    }
  }

  // Falling snow (winter) or birds and drifting seeds (summer).
  function weather(season, t, travel, front) {
    if (season === "winter") {
      const n = front ? 30 : 60, sp = front ? 14 : 8;
      for (let i = 0; i < n; i++) {
        const salt = front ? 80 : 90;
        const x = mod(rnd(i, salt) * SW - travel * (front ? 1.1 : 0.4) + Math.sin(t + i) * 3 - t * 4, SW);
        const y = mod(rnd(i, salt + 1) * SH + t * sp * (0.7 + rnd(i, salt + 2) * 0.6), SH);
        if (front) rect(x, y, 2, 2, "#ffffff"); else dot(x, y, "#f0f4fa");
      }
    } else if (!front) {
      for (let i = 0; i < 3; i++) {
        const x = mod(rnd(i, 95) * 400 + t * 12 - travel * 0.1, 400) - 40, y = 20 + rnd(i, 96) * 20 + Math.sin(t * 2 + i) * 2;
        const flap = Math.sin(t * 10 + i * 2) > 0 ? -1 : 0;
        dot(x - 2, y + flap, "#2a2a3a"); dot(x - 1, y - 1 - flap, "#2a2a3a"); dot(x, y, "#2a2a3a");
        dot(x + 1, y - 1 - flap, "#2a2a3a"); dot(x + 2, y + flap, "#2a2a3a");
      }
    }
  }

  // ---------- indoors: rest days by the fire ----------

  // A log-walled room in the cottage: a window onto the season outside, a stone
  // fireplace with a fire going, a rug under the recliner. Nothing in the room
  // reaches the recliner's space, so only the fire's light falls on him.
  const FIRE_X = 208;
  function room(P, season, tod, t) {
    const wall = "#7a4a2a", log = "#8e5a34", seam = "#4e2c16", hi = "#a8703f";
    rect(0, 0, SW, GY - 6, wall);
    for (let y = 3; y < GY - 6; y += 7) { rect(0, y, SW, 1, seam); rect(0, y + 1, SW, 1, hi); rect(0, y + 2, SW, 3, log); }
    rect(0, 0, SW, 4, "#3a2010");                                   // ceiling beam
    for (let x = 30; x < SW; x += 64) rect(x, 0, 6, 7, "#4a2a14");
    // floor boards
    rect(0, GY - 6, SW, 2, "#3a2010");
    rect(0, GY - 4, SW, SH - GY + 4, "#6a4226");
    for (let y = GY - 1; y < SH; y += 4) {
      rect(0, y, SW, 1, "#4e3018");
      for (let k = 0; k < 6; k++) rect(mod(k * 47 + y * 13, SW), y - 3, 1, 3, "#4e3018");
    }
    windowView(P, season, tod, t);
    fireplace(t);
    // firewood stacked by the hearth
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3 - r; k++) {
      const cx = 241 + k * 5 + r * 2.5, cy = GY - 3 - r * 4;
      disc(Math.round(cx), Math.round(cy), 2, "#8a5a30", "#4a2a14");
      dot(Math.round(cx), Math.round(cy), "#c8a070");
    }
    // the rug under his chair
    for (let y = -4; y <= 4; y++) for (let x = -54; x <= 54; x++) {
      if ((x * x) / (54 * 54) + (y * y) / 16 > 1) continue;
      const ring = Math.floor(Math.hypot(x / 54, y / 4) * 4);
      dot(118 + x, GY + 4 + y, ["#9a2e22", "#d8b070", "#9a2e22", "#5e1a14"][ring] || "#5e1a14");
    }
  }

  // The window shows the season outside, at the same time of day.
  function windowView(P, season, tod, t) {
    const x0 = 18, y0 = 20, w = 44, h = 40;
    const [top, bottom] = P.sky[tod];
    const grad = g.createLinearGradient(0, y0, 0, y0 + h);
    grad.addColorStop(0, top); grad.addColorStop(1, bottom);
    g.fillStyle = grad; g.fillRect(x0, y0, w, h);
    if (tod === "night") for (let i = 0; i < 8; i++) dot(x0 + 2 + rnd(i, 120) * (w - 4), y0 + 2 + rnd(i, 121) * 14, "#ffffff");
    if (season === "winter") {
      for (let x = 0; x < w; x++) { const top = y0 + 24 + Math.round(Math.sin(x * 0.12) * 3); rect(x0 + x, top, 1, y0 + h - top, "#e8eef6"); }
      [8, 30].forEach((px, i) => pine(x0 + px, y0 + h - 2, 16 + i * 4, P, true));
      for (let i = 0; i < 14; i++) dot(x0 + mod(rnd(i, 130) * w - t * 3, w), y0 + mod(rnd(i, 131) * h + t * 8, h), "#ffffff");
    } else {
      rect(x0, y0 + 26, w, h - 26, P.water[0]);
      rect(x0, y0 + 26, w, 1, P.water[2]);
      for (let i = 0; i < 4; i++) if (Math.sin(t * 2 + i) > 0) rect(x0 + 4 + i * 10, y0 + 30 + (i % 2) * 4, 3, 1, "#9ad0f6");
      [6, 20, 34].forEach((px, i) => (i === 1 ? leafy(x0 + px, y0 + 27, 14, P) : pine(x0 + px, y0 + 27, 14 + i * 2, P, false)));
    }
    if (tod !== "day") { g.fillStyle = tod === "night" ? "rgba(8,14,48,0.4)" : "rgba(60,30,80,0.2)"; g.fillRect(x0, y0, w, h); }
    // frame, cross bars, sill and curtains
    const fr = "#3a2010";
    rect(x0 - 2, y0 - 2, w + 4, 2, fr); rect(x0 - 2, y0 + h, w + 4, 3, fr);
    rect(x0 - 2, y0, 2, h, fr); rect(x0 + w, y0, 2, h, fr);
    rect(x0 + w / 2 - 1, y0, 2, h, fr); rect(x0, y0 + h / 2 - 1, w, 2, fr);
    rect(x0 - 4, y0 + h + 3, w + 8, 2, "#a8703f");
    for (const [cx, dir] of [[x0 - 6, 1], [x0 + w - 2, -1]]) {
      for (let y = y0 - 4; y < y0 + h + 6; y++) {
        const sway = Math.round(Math.sin(y * 0.3) * 0.6);
        for (let k = 0; k < 8; k++) dot(cx + k + sway, y, (k + Math.floor(y / 3)) % 4 < 2 ? "#b03a2a" : "#7a2018");
      }
    }
    rect(x0 - 8, y0 - 5, w + 16, 2, "#2a1408");                         // curtain rod
  }

  function fireplace(t, fireOnly) {
    if (fireOnly) return fire(t);
    const x0 = 180, x1 = 238, stone = ["#8a8378", "#6e685e", "#a8a296", "#4e4a44"];
    // chimney breast of stones
    for (let y = 4; y < GY - 4; y += 5) {
      const off = (Math.floor(y / 5) % 2) * 5;
      for (let x = x0 - off; x < x1; x += 10) {
        const k = Math.floor(rnd(x * 7 + y, 140) * 3);
        const xa = Math.max(x0, x), xb = Math.min(x1, x + 9);
        if (xb > xa) { rect(xa, y, xb - xa, 4, stone[k]); rect(xa, y + 4, xb - xa, 1, stone[3]); }
      }
    }
    // mantel with a medal and candles
    rect(x0 - 4, 54, x1 - x0 + 8, 4, "#5e3820"); rect(x0 - 4, 54, x1 - x0 + 8, 1, "#8e5a34");
    rect(x0 + 6, 46, 2, 8, "#f0e8d0"); rect(x0 + 11, 48, 2, 6, "#f0e8d0");
    rect(x0 + 38, 47, 8, 7, "#3a2010"); rect(x0 + 39, 48, 6, 5, "#f0e8d0"); dot(x0 + 42, 50, "#3a2010"); dot(x0 + 43, 49, "#3a2010"); // clock
    // firebox
    const fx0 = 190, fx1 = 226, fy0 = 66;
    rect(fx0 - 2, fy0 - 2, fx1 - fx0 + 4, GY - fy0 - 2, stone[3]);
    rect(fx0, fy0, fx1 - fx0, GY - fy0 - 4, "#140a06");
    // hearth
    rect(x0 - 6, GY - 4, x1 - x0 + 12, 4, "#6e685e"); rect(x0 - 6, GY - 4, x1 - x0 + 12, 1, "#a8a296");
    // logs
    rect(fx0 + 6, GY - 9, 24, 3, "#4a2a14"); rect(fx0 + 10, GY - 11, 16, 3, "#5e3820");
    fire(t);
  }
  function fire(t) {
    const fx0 = 190, x0 = 180;
    for (const cx of [x0 + 6, x0 + 11]) if (Math.sin(t * 9 + cx) > -0.6) dot(cx + (Math.sin(t * 7 + cx) > 0 ? 1 : 0), cx === x0 + 6 ? 45 : 47, "#ffd36a");
    // flames: tongues that rise and narrow, each on its own flicker
    for (let k = 0; k < 5; k++) {
      const cx = fx0 + 8 + k * 5 + Math.round(Math.sin(t * 6 + k * 2) * 0.8);
      const hgt = 10 + Math.round((Math.sin(t * 8.3 + k * 1.7) + Math.sin(t * 5.1 + k)) * 2.2) + (k === 2 ? 4 : 0);
      for (let r = 0; r < hgt; r++) {
        const q = r / hgt, w = Math.max(1, Math.round((1 - q) * 3.2));
        const col = q < 0.3 ? "#fff0a0" : q < 0.65 ? "#ffb030" : "#e0402a";
        rect(cx - w + Math.round(Math.sin(t * 10 + r * 0.6 + k) * q * 1.5), GY - 10 - r, w * 2, 1, col);
      }
    }
    // sparks
    for (let i = 0; i < 3; i++) {
      const q = (t * 0.8 + i / 3) % 1;
      if (q < 0.7) dot(FIRE_X - 6 + i * 6 + Math.sin(q * 9 + i) * 2, GY - 20 - q * 12, "#ffd36a");
    }
  }

  // A framed case on the wall with one medal per race he has finished, placed
  // clear of his head and his "zzz".
  const MEDAL = [["#fff0a0", "#e8c040", "#b08a20"], ["#ffffff", "#c8c8d0", "#8a8a96"], ["#f0b080", "#c87a40", "#8a4a20"]];
  const RIBBON = [["#2f8ae0", "#e0402a"], ["#e8ff3a", "#26262a"], ["#e0402a", "#ffffff"], ["#38bdf8", "#f472b6"]];
  function medalCase(n, t, x0) {
    if (!n) return;
    const cols = 4, cw = 10, y0 = 10;
    const rows = Math.ceil(n / cols), ch = Math.max(7, Math.min(12, Math.floor(40 / rows)));
    const w = cols * cw + 1, h = rows * ch + 2;
    rect(x0 - 2, y0 - 2, w + 4, h + 4, "#3a2010"); rect(x0 - 2, y0 - 2, w + 4, 1, "#8e5a34");
    rect(x0, y0, w, h, "#1e2a3a");
    for (let i = 0; i < n; i++) {
      const cx = x0 + 5 + (i % cols) * cw, cy = y0 + 1 + Math.floor(i / cols) * ch;
      const [ra, rb] = RIBBON[Math.floor(rnd(i, 150) * RIBBON.length)];
      const [hi, base, sh] = MEDAL[i % 5 === 0 ? 0 : Math.floor(rnd(i, 151) * 3)];
      const rib = Math.max(1, ch - 9);
      rect(cx - 2, cy, 2, rib, ra); rect(cx, cy, 2, rib, rb);
      const my = cy + rib + 3;
      disc(cx, my, 3, base, sh);
      dot(cx - 1, my - 1, hi); dot(cx, my - 2, hi);
      if (mod(t * 0.7 - i * 0.13, 1) < 0.06) { dot(cx - 1, my - 1, "#ffffff"); dot(cx, my, "#ffffff"); }  // a glint runs along the case
    }
    // brass plate with the count
    const label = String(n);
    rect(x0 + w / 2 - 6, y0 + h + 3, 12, 6, "#b08a20"); rect(x0 + w / 2 - 6, y0 + h + 3, 12, 1, "#e8c040");
    digits(label, Math.round(x0 + w / 2 - label.length * 2), y0 + h + 4, "#3a2010");
  }
  const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
    "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"];
  function digits(str, x, y, c) {
    [...str].forEach((d, k) => {
      const bits = DIGITS[+d];
      for (let i = 0; i < 15; i++) if (bits[i] === "1") dot(x + k * 4 + (i % 3), y + Math.floor(i / 3) - 1 + 1, c);
    });
  }

  // Warm, flickering light from the fire over the room (and over him).
  function fireGlow(t, strength) {
    const flick = 0.85 + Math.sin(t * 7.3) * 0.08 + Math.sin(t * 13.1) * 0.05;
    const grad = g.createRadialGradient(FIRE_X, GY - 14, 4, FIRE_X, GY - 14, 150);
    grad.addColorStop(0, `rgba(255,170,70,${0.32 * flick * strength})`);
    grad.addColorStop(1, "rgba(255,140,60,0)");
    g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = grad; g.fillRect(0, 0, SW, SH); g.restore();
  }

  // ---------- Coach K.O ----------

  // She stays to Bernie's left, looking his way: on a motorcycle when he rides, on a
  // bike when he runs, on a paddleboard when he swims, and standing with her clipboard
  // when he's in one place.
  const CX = 52;                                    // where she stands in the scene
  const COACH_W = 17;                               // half the paddleboard
  function coachPose(info, state, t) {
    if (state.bison.action === "rest") return "read";
    if (info.bike) return "moto";
    if (info.scroll > 1) return "bike";
    if (["jog", "sprint"].includes(state.bison.action)) return "bikeStop";   // he has pulled up for a breather
    return state.coachPose || (t % 12 < 7 ? "talk" : "idle");
  }

  // Her footing: the path, or her board when there is water under her. Changing
  // between them is a short hop, not a jump cut.
  function coachFooting(info, t, was) {
    const edge = info.waterTo != null ? OX + info.waterTo : SW;
    const wet = info.water && info.waterFrom == null && edge > CX + 8;
    const y = wet ? OY + info.waterLevel - 1 : GY;
    const f = was && t >= was.t ? was : { wet, y, from: y, since: -9, wetSince: wet ? -9 : null };
    // from land to water (or back) she hops; if only the water level changes she rides it on her board
    if (y !== f.y) { f.from = f.now; f.y = y; f.since = t; f.hop = wet !== f.wet; }
    if (wet !== f.wet) { f.wet = wet; if (wet) f.wetSince = t; }
    const q = Math.min(1, (t - f.since) / (f.hop ? 0.35 : 0.25)), e = q * q * (3 - 2 * q);
    f.now = f.from + (y - f.from) * e;
    f.lift = f.hop ? Math.sin(q * Math.PI) * 5 : 0;
    f.t = t;
    // the board glides in from the left, and is left behind at the water's edge
    const glide = Math.min(1, (t - f.wetSince) / 0.25);
    f.board = info.water && info.waterFrom == null && f.wetSince != null
      ? Math.min(CX - (1 - glide) * 80, edge - COACH_W - 2) : null;
    f.boardY = Math.round(wet && !f.hop ? f.now : OY + (info.waterLevel || 0) - 1);
    return f;
  }
  function paddleboard(x, y) {
    x = Math.round(x);
    rect(x - COACH_W, y, COACH_W * 2 + 1, 2, "#e0402a");
    rect(x - COACH_W, y, COACH_W * 2 + 1, 1, "#ff8a5a");
    rect(x - COACH_W + 2, y + 2, COACH_W * 2 - 3, 1, "#781000");
    rect(x + COACH_W + 1, y - 1, 2, 2, "#ff8a5a");                 // nose turned up
  }

  // A puff of dust where someone changes vehicle, thickest halfway through (q 0..1).
  function puff(cx, q, dim) {
    const [hi, lo] = dim ? ["#8c92b4", "#666c90"] : ["#ffffff", "#ccd4de"];
    const grow = Math.sin(Math.min(1, q * 2) * Math.PI / 2), thin = Math.max(0, q * 2 - 1);
    for (const [c, dy] of [[lo, 2], [hi, 0]]) for (let k = 0; k < 18; k++) {
      // billows piled highest in the middle
      const u = ((k % 6) + 0.5) / 3 - 1 + (rnd(k, 160) - 0.5) * 0.25, x = cx + u * 25;
      const y = GY - 5 - (Math.floor(k / 6) + rnd(k, 161) * 0.5) * 10 * Math.sqrt(Math.max(0, 1.05 - u * u)) - thin * 6;
      const r = Math.round((5 + rnd(k, 162) * 2 + (1 - Math.abs(u)) * 3) * grow * (1 - thin * 0.85));
      if (r > 0) disc(Math.round(x), Math.min(GY - r + 2, Math.round(y)) + dy, r, c, c);
    }
  }
  const PUFF_S = 0.5;

  // ---------- the loop ----------

  function start(canvas, opts) {
    canvas.width = SW; canvas.height = SH;
    const ctx = canvas.getContext("2d");
    const sprite = document.createElement("canvas");
    const buddy = Bison.mount(sprite, { ...opts.bison, bare: true });
    buddy.stop();
    const coachSprite = document.createElement("canvas");
    const coach = Cheetah.mount(coachSprite, { wide: true });
    coach.stop();
    let footing = null;
    let ride = null;                                 // who is on what, to puff when it changes
    const bike = Bison.bikeImage();
    const tint = document.createElement("canvas"); tint.width = Bison.W; tint.height = Bison.H;
    // A character, dimmed like the world around them after dark.
    const character = (img, x, y, dim) => {
      if (!dim) { g.drawImage(img, x, y); return; }
      const sg = tint.getContext("2d");
      sg.globalCompositeOperation = "copy"; sg.drawImage(img, 0, 0);
      sg.globalCompositeOperation = "source-atop"; sg.fillStyle = dim; sg.fillRect(0, 0, tint.width, tint.height);
      g.drawImage(tint, x, y);
    };
    const coachAt = (y) => [CX - Cheetah.X0, Math.round(y) - Cheetah.G];
    const VEHICLE = { moto: "moto", bike: "bike", bikeStop: "bike" };
    const buf = document.createElement("canvas"); buf.width = SW; buf.height = SH;
    g = buf.getContext("2d");
    let state = { ...opts }, t0 = performance.now(), raf = 0, last = 0;

    function draw(t) {
      const info = buddy.frame(t, state.bison);
      const travel = info.travel || 0;
      const P = SEASONS[state.season], season = state.season, tod = state.time;
      const lit = tod !== "day";
      lights = [];
      footing = coachFooting(info, t, footing);
      const pose = footing.wet ? "paddle" : coachPose(info, state, t), on = VEHICLE[pose] || "";
      if (!ride || t < ride.t) ride = { on, his: info.bike, coachAt: -9, hisAt: -9 };
      if (on !== ride.on) { ride.on = on; ride.coachAt = t; }
      // his bike goes in a puff as he runs off (it's already half done when he lets go)
      if (ride.his && !info.bike) ride.hisAt = t - PUFF_S * 0.4;
      ride.his = info.bike;
      ride.t = t;
      coach.step(t, { pose, speed: info.scroll });
      if (state.bison.action === "rest") {
        room(P, season, tod, t);
        // Asleep on the rug his zzz rise towards the fireplace, so the case moves to
        // the wall above him; reading in the chair, it hangs by the fireplace.
        const asleep = ["tired", "exhausted"].includes(state.bison.mood);
        medalCase(state.medals || 0, t, asleep ? 74 : 137);
        // the room is darker at night, but the fire and candles stay bright
        if (tod !== "day") { g.fillStyle = tod === "night" ? "rgba(10,6,20,0.35)" : "rgba(30,15,30,0.15)"; g.fillRect(0, 0, SW, SH); fireplace(t, true); }
        g.drawImage(sprite, OX, OY);
        g.drawImage(coachSprite, ...coachAt(GY));
        fireGlow(t, tod === "night" ? 1.3 : 1);
        ctx.drawImage(buf, 0, 0);
        return;
      }
      sky(P, tod, t);
      clouds(P, tod, t, travel);
      if (season === "winter" || tod === "night") weather(season, t, travel, false);
      mountains(P, travel, tod);
      forest(P, season, travel, 0.18, LAKE_TOP + 1, 0.75, 10);
      forest(P, season, travel, 0.32, LAKE_TOP + 2, 1, 20);
      middle(P, season, travel, t, tod);
      const hx = houseX(travel);
      if (season === "winter") chalet(hx, LAKE_TOP + 4, lit, t); else cottage(hx, LAKE_TOP + 1, lit);
      if (season === "summer" && tod !== "night") weather(season, t, travel, false);
      path(P, season, travel);
      if (info.water) {
        const [, , level] = swimWater(P, info, travel);
        if (info.waterFrom == null && info.waterTo == null) farBank(P, season, travel, level);
        if (season === "winter") steam(level, t);
      }
      foreground(P, season, travel, t);
      if (info.parkedBike > 0) g.drawImage(bike, OX + Math.round(info.parkedBike), OY);
      if (footing.board != null) paddleboard(footing.board, footing.boardY);
      // After dark: dim the world, relight the windows, then add Bernie and the coach
      // dimmed the same way, so no window glows through them.
      const dim = tod === "night" ? "rgba(8,14,48,0.42)" : tod === "dusk" ? "rgba(60,30,80,0.18)" : null;
      if (dim) {
        g.fillStyle = dim; g.fillRect(0, 0, SW, SH);
        lights.forEach(([x, y, w, h, c]) => rect(x, y, w, h, c));
      }
      character(sprite, OX, OY, dim);
      character(coachSprite, ...coachAt(footing.now - footing.lift), dim);
      if (t - ride.hisAt < PUFF_S) puff(OX + Bison.X0 + 2, (t - ride.hisAt) / PUFF_S, tod === "night");
      if (t - ride.coachAt < PUFF_S) puff(CX + 2, (t - ride.coachAt) / PUFF_S, tod === "night");
      if (season === "winter") weather(season, t, travel, true);
      ctx.drawImage(buf, 0, 0);
    }

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 12) return;
      last = now;
      draw((now - t0) / 1000);
    };
    if (reduce) draw(1.2); else raf = requestAnimationFrame(loop);
    return {
      set(next) { state = { ...state, ...next, bison: { ...state.bison, ...(next.bison || {}) } }; t0 = performance.now(); if (reduce) draw(1.2); },
      // what she does while he's in one place, e.g. "read" while her note is open; null for her usual routine
      coach(pose) { state.coachPose = pose; if (reduce) draw(1.2); },
      frame: draw,
      stop() { cancelAnimationFrame(raf); },
    };
  }

  window.Scene = { start, seasonFor, timeFor, SEASONS };
})();
