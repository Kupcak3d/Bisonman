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

  // ---------- the loop ----------

  function start(canvas, opts) {
    canvas.width = SW; canvas.height = SH;
    const ctx = canvas.getContext("2d");
    const sprite = document.createElement("canvas");
    const buddy = Bison.mount(sprite, { ...opts.bison, bare: true });
    buddy.stop();
    const bike = Bison.bikeImage();
    const tint = document.createElement("canvas"); tint.width = Bison.W; tint.height = Bison.H;
    const buf = document.createElement("canvas"); buf.width = SW; buf.height = SH;
    g = buf.getContext("2d");
    let state = { ...opts }, t0 = performance.now(), raf = 0, last = 0;

    function draw(t) {
      const info = buddy.frame(t, state.bison);
      const travel = info.travel || 0;
      const P = SEASONS[state.season], season = state.season, tod = state.time;
      const lit = tod !== "day";
      lights = [];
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
      if (info.parkedBike != null) g.drawImage(bike, OX + Math.round(info.parkedBike), OY);
      // After dark: dim the world, relight the windows, then add Bernie dimmed the
      // same way, so no window glows through him.
      const dim = tod === "night" ? "rgba(8,14,48,0.42)" : tod === "dusk" ? "rgba(60,30,80,0.18)" : null;
      if (dim) {
        g.fillStyle = dim; g.fillRect(0, 0, SW, SH);
        lights.forEach(([x, y, w, h, c]) => rect(x, y, w, h, c));
        const sg = tint.getContext("2d");
        sg.globalCompositeOperation = "copy"; sg.drawImage(sprite, 0, 0);
        sg.globalCompositeOperation = "source-atop"; sg.fillStyle = dim; sg.fillRect(0, 0, tint.width, tint.height);
        g.drawImage(tint, OX, OY);
      } else g.drawImage(sprite, OX, OY);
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
      frame: draw,
      stop() { cancelAnimationFrame(raf); },
    };
  }

  window.Scene = { start, seasonFor, timeFor, SEASONS };
})();
