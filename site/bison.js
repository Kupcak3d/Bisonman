// Pixel-art bison. Every frame is rasterised from a posed skeleton into a small
// buffer (shapes -> shading -> outlines), then scaled up with crisp pixels.
// Bison.mount(canvas, {mood, action, gear, bare}) starts the loop and returns {set, stop, frame}.
(() => {
  const W = 96, H = 80, G = 76;          // buffer size, ground line
  const X0 = 36;                          // where he stands

  const hex = (h) => {
    const n = parseInt(h.slice(1), 16);
    return (0xff << 24 | (n & 0xff) << 16 | (n >> 8 & 0xff) << 8 | n >> 16) >>> 0;
  };
  const ramp = (hi, base, sh) => ({ hi: hex(hi), base: hex(base), sh: hex(sh) });
  // Bison: shaggy dark wool on the hump, head and upper arms, shorter rusty hide
  // behind. Black shorts; every other piece of clothing is blue.
  const C = {
    fur: ramp("#c08450", "#8e5c36", "#5a3820"),       // hide
    furBack: ramp("#8a5c38", "#6a4428", "#42281a"),
    wool: ramp("#a8784a", "#6e4828", "#3c2414"),
    woolBack: ramp("#7a5232", "#4e321c", "#2c1a0e"),
    woolTip: ramp("#c89a64", "#93683e", "#5a3c22"),
    muzzle: ramp("#9a7a66", "#64493c", "#382820"),
    red: ramp("#e0402a", "#b01800", "#781000"),
    bikeBlue: ramp("#7aa8ff", "#2a5fe0", "#16358a"),  // the bike frame
    horn: ramp("#c8c8d0", "#5a5a62", "#2a2a2e"),
    chair: ramp("#c86a62", "#8e3a36", "#5a2022"),
    chairDark: ramp("#7a3430", "#58221f", "#361414"),
    book: ramp("#f0a040", "#d06a20", "#8a3a10"),
    gold: ramp("#fff0a0", "#e8c040", "#b08a20"),
    belly: ramp("#d09a60", "#a87044", "#7a4e2c"),
    blue: ramp("#9ad8ff", "#2f8ae0", "#1a4f96"),
    blueLight: ramp("#e0f4ff", "#7cc4ff", "#3a86c8"),
    hoodie: ramp("#6a9cf0", "#2a5cb8", "#173a7a"),
    hoodieBack: ramp("#4a78cc", "#1e4590", "#102a5a"),
    shorts: ramp("#55555c", "#26262a", "#121214"),
    shortsBack: ramp("#3a3a40", "#1a1a1d", "#0c0c0e"),
    grey: ramp("#d0d0d0", "#888888", "#555555"),
    hoof: ramp("#5a5a5a", "#303030", "#1a1a1a"),
    volt: ramp("#f6ffb0", "#e8ff3a", "#a8bb10"),
    ball: ramp("#6a6a78", "#3a3a44", "#202026"),
    metal: ramp("#9a9aa6", "#5c5c66", "#34343c"),
    white: ramp("#ffffff", "#f8f8f8", "#c8c8c8"),
    sweat: ramp("#e0f4ff", "#8fd3ff", "#4a9ad0"),
  };
  const OUTLINE = hex("#0d0805"), INNER = hex("#2a170c");
  const EYE = hex("#f8e050"), PUPIL = hex("#0d0805"), LID = hex("#684028"), MOUTH = hex("#3a0c06");
  const SHADOW = (0x50 << 24) >>> 0;     // translucent black
  const STEAM = hex("#e8e8e8"), DUST = hex("#8a7a66"), VOLT = hex("#e8ff3a"), WHITE = hex("#ffffff");
  const L = [-0.55, -0.83];               // light from the top left

  // ---------- raster buffer ----------

  const col = new Uint32Array(W * H), lay = new Int16Array(W * H), grp = new Int16Array(W * H);
  let layer = 0;
  const GROUPS = {};
  const gid = (name) => (GROUPS[name] ||= Object.keys(GROUPS).length + 1);

  function clear() { col.fill(0); lay.fill(0); grp.fill(0); layer = 0; }

  function shade(r, nx, ny, r2) {
    const l = nx * L[0] + ny * L[1];
    if (r2 > 0.55 && l > 0.6) return r.hi;
    if (r2 > 0.3 && l < -0.2) return r.sh;
    return r.base;
  }

  function plot(x, y, c, g) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    col[i] = c; lay[i] = layer; grp[i] = g;
  }

  function ellipse(cx, cy, rx, ry, rot, r, group) {
    layer++;
    const g = gid(group), cs = Math.cos(rot), sn = Math.sin(rot), m = Math.max(rx, ry) + 1;
    for (let y = Math.floor(cy - m); y <= cy + m; y++) {
      for (let x = Math.floor(cx - m); x <= cx + m; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
        const r2 = u * u + v * v;
        if (r2 > 1) continue;
        plot(x, y, shade(r, u * cs - v * sn, u * sn + v * cs, r2), g);
      }
    }
  }

  function capsule(a, b, ra, rb, r, group) {
    layer++;
    const g = gid(group), dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1e-6;
    const m = Math.max(ra, rb) + 1;
    for (let y = Math.floor(Math.min(a[1], b[1]) - m); y <= Math.max(a[1], b[1]) + m; y++) {
      for (let x = Math.floor(Math.min(a[0], b[0]) - m); x <= Math.max(a[0], b[0]) + m; x++) {
        const px = x + 0.5, py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
        const rad = ra + (rb - ra) * t;
        const nx = (px - a[0] - dx * t) / rad, ny = (py - a[1] - dy * t) / rad;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1) continue;
        plot(x, y, shade(r, nx, ny, r2), g);
      }
    }
  }

  function poly(pts, c, group) {
    layer++;
    const g = gid(group);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
        const px = x + 0.5, py = y + 0.5;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) plot(x, y, c, g);
      }
    }
  }

  function glyph(rows, x, y, c, group) {
    layer++;
    const g = gid(group);
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === "#") plot(Math.round(x) + i, Math.round(y) + j, c, g); }));
  }

  // Outer outline on empty pixels next to the sprite, inner lines where a part
  // sits in front of a different part.
  function outline() {
    const out = new Uint32Array(col);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
        if (!col[i]) {
          if (nb.some((j) => j >= 0 && col[j])) out[i] = OUTLINE;
        } else if (nb.some((j) => j >= 0 && col[j] && grp[j] !== grp[i] && lay[j] > lay[i])) {
          out[i] = INNER;
        }
      }
    }
    col.set(out);
  }

  const px = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) col[y * W + x] = c; };
  // Paint only over pixels of the given parts, so eyes and the bib number never show
  // through an arm or a prop that passes in front of them.
  const pxOn = (x, y, c, ids) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H && ids.has(grp[y * W + x])) col[y * W + x] = c; };
  const pxEmpty = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H && !col[y * W + x]) col[y * W + x] = c; };

  // ---------- geometry ----------

  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k];
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const rot = (v, ang) => [v[0] * Math.cos(ang) - v[1] * Math.sin(ang), v[0] * Math.sin(ang) + v[1] * Math.cos(ang)];
  const ease = (t) => t * t * (3 - 2 * t);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // Two-bone IK: the middle joint bends towards `pole`.
  function ik(root, target, l1, l2, pole) {
    let dx = target[0] - root[0], dy = target[1] - root[1];
    let d = Math.hypot(dx, dy) || 1e-6;
    const dmax = l1 + l2 - 0.01;
    if (d > dmax) { dx *= dmax / d; dy *= dmax / d; d = dmax; }
    const end = [root[0] + dx, root[1] + dy];
    const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const base = Math.atan2(dy, dx);
    const c1 = [root[0] + l1 * Math.cos(base + a), root[1] + l1 * Math.sin(base + a)];
    const c2 = [root[0] + l1 * Math.cos(base - a), root[1] + l1 * Math.sin(base - a)];
    const mid = [(root[0] + end[0]) / 2, (root[1] + end[1]) / 2];
    const s = (c) => (c[0] - mid[0]) * pole[0] + (c[1] - mid[1]) * pole[1];
    return [s(c1) >= s(c2) ? c1 : c2, end];
  }

  // Keyframes: [[p, {params}], ...] -> params interpolated at p (0..1).
  function kf(frames, p) {
    let i = 0;
    while (i < frames.length - 2 && p > frames[i + 1][0]) i++;
    const [p0, a] = frames[i], [p1, b] = frames[i + 1];
    const t = ease(clamp((p - p0) / (p1 - p0 || 1), 0, 1));
    const out = {};
    for (const k in a) out[k] = Array.isArray(a[k]) ? lerp2(a[k], b[k], t) : typeof a[k] === "number" ? lerp(a[k], b[k], t) : a[k];
    return out;
  }

  // ---------- the bison ----------

  const ARM = [8.5, 8], LEG = [9, 8.5];
  const GROUND = G - 2;                    // ankle height when standing

  function skeleton(p) {
    const u = [Math.sin(p.lean), -Math.cos(p.lean)];
    const hip = p.hip;
    const S = add(hip, mul(u, 20));
    const sk = { hip, u, lean: p.lean, allFours: p.allFours }, k = p.limbs || 1;
    sk.shF = add(S, rot([-2, 2], p.lean));
    sk.shB = add(S, rot([3, -1], p.lean));
    sk.hipF = add(hip, [1, 1]);
    sk.hipB = add(hip, [-2, 0]);
    [sk.elF, sk.haF] = ik(sk.shF, p.handF, ARM[0] * k, ARM[1] * k, p.elbowF || [-1, 0.6]);
    [sk.elB, sk.haB] = ik(sk.shB, p.handB, ARM[0] * k, ARM[1] * k, p.elbowB || [-1, 0.6]);
    [sk.knF, sk.ftF] = ik(sk.hipF, p.footF, LEG[0] * k, LEG[1] * k, p.kneeF || [1, -0.2]);
    [sk.knB, sk.ftB] = ik(sk.hipB, p.footB, LEG[0] * k, LEG[1] * k, p.kneeB || [1, -0.2]);
    sk.neck = add(hip, mul(u, 19));
    sk.headAng = p.lean * 0.6 + (p.tilt || 0);
    sk.head = add(add(hip, mul(u, 21)), rot([9, -4], sk.headAng));
    return sk;
  }

  function leg(hp, kn, ft, fur, side) {
    capsule(hp, kn, 5.2, 4, fur, "leg" + side);
    capsule(hp, lerp2(hp, kn, 0.55), 5.8, 5, side === "F" ? C.shorts : C.shortsBack, "shorts" + side);
    capsule(kn, ft, 3.8, 2.8, fur, "leg" + side);
    ellipse(ft[0] + 1.5, ft[1] + 0.6, 3.2, 2, 0, C.hoof, "hoof" + side);
  }

  function arm(sh, el, ha, fur, side, gear, flex, allFours) {
    const sleeve = gear.hoodie ? (side === "F" ? C.hoodie : C.hoodieBack) : null;
    const upper = sleeve || (side === "F" ? C.wool : C.woolBack);
    capsule(sh, el, 4.8, 3.8, upper, "arm" + side);
    if (flex) ellipse(...add(lerp2(sh, el, 0.5), [0, -2.5 - flex]), 3.5 + flex * 0.4, 2.4 + flex, 0, upper, "arm" + side);
    capsule(el, ha, 3.8, 3.2, fur, "arm" + side);
    if (sleeve) capsule(el, lerp2(el, ha, 0.4), 4.1, 3.8, sleeve, "arm" + side);
    capsule(lerp2(el, ha, 0.35), lerp2(el, ha, 0.7), 4.1, 3.7, C.blue, "bracer" + side);
    if (allFours) ellipse(ha[0] + 1.2, ha[1] + 0.6, 3.2, 2, 0, C.hoof, "hoof" + side);
    else ellipse(ha[0], ha[1], 3.4, 3.2, 0, fur, "arm" + side);
  }

  function head(sk, p, gear) {
    const h = sk.head, A = sk.headAng, at = (v) => add(h, rot(v, A));
    const bounce = p.maneBounce || 0;
    // short hooked horns: the far one sits behind the head
    hornChain([at([-2, -3]), at([-6, -4.5]), at([-7.5, -8]), at([-6, -10.5])], "hornB");
    ellipse(...at([-6, 0]), 3, 1.8, A - 0.5, C.woolBack, "ear");
    // shaggy skull, broad short face, dark muzzle
    ellipse(h[0], h[1], 7.5, 7, A, C.wool, "head");
    capsule(at([3.5, 1.5]), at([9.5, 3.5]), 4.8, 4.2, C.muzzle, "face");
    ellipse(...at([10.5, 3.7]), 3, 2.8, A + 0.2, C.muzzle, "face");
    // beard hanging under the chin
    const sway = Math.sin(p.t * 5) * bounce * 0.8;
    const bl = 11 + 5 * (p.beard ?? 1);                   // shorter when his chin is on the floor
    poly([at([-1, 5]), at([8, 7]), at([6 + sway, 11]), at([3.5 + sway, bl]), at([1 + sway, 11])], C.woolTip.base, "beard");
    // woolly topknot, flattened under a cap or helmet
    const hat = gear.cap || gear.helmet;
    if (gear.cap) {
      ellipse(...at([-2, -5]), 6.5, 4, A, C.blue, "cap");
      capsule(at([-1, -1.5]), at([6, -1.5]), 1.2, 1.2, C.blueLight, "goggles");
    }
    if (gear.helmet) {
      // aero helmet: rounded shell with a short tail that stays clear of the hump
      poly([at([-4, -9]), at([4, -8]), at([7, -3]), at([-6, -2]), at([-11, -1]), at([-10, -5])], C.white.base, "helmet");
      ellipse(...at([0, -5]), 7, 4.5, A, C.white, "helmet");
      capsule(at([2, -6]), at([6, -3]), 1, 1, C.blue, "visor");
    }
    if (!hat) [[-4, -5.5, 3.5], [-1, -6.5, 4.5], [2, -6, 3.5], [-6.5, -3, 3]].forEach(([x, y, len], i) => {
      const base = at([x, y]);
      const dir = rot([x * 0.4, -1], A), n = Math.hypot(...dir), d = [dir[0] / n, dir[1] / n];
      const perp = [-d[1] * 2.2, d[0] * 2.2];
      const l = len + Math.sin(p.t * 6 + i) * bounce * 0.6;
      poly([add(base, perp), add(base, mul(perp, -1)), add(base, mul(d, l))], i % 2 ? C.woolTip.base : C.wool.base, "head");
    });
    if (p.eyeMask) {
      // sleep mask: a strap round the wool to a soft pad over the eyes
      capsule(at([-7, 0.5]), at([2, 0.8]), 1, 1, C.hoodieBack, "maskStrap");
      ellipse(...at([5, 1]), 4, 2.6, A, C.blueLight, "mask");
    }
    hornChain([at([2, -3]), at([6, -4.5]), at([7.5, -8]), at([6, -10.5])], "hornF");
  }

  function hornChain(pts, group) {
    const r = [2.4, 1.9, 1.4, 0.8];
    for (let i = 0; i < pts.length - 1; i++) capsule(pts[i], pts[i + 1], r[i], r[i + 1], C.horn, group);
  }

  function face(sk, p) {
    const ids = new Set(["head", "face", "beard", "goggles"].map(gid));
    const px = (x, y, c) => pxOn(x, y, c, ids);
    const h = sk.head, A = sk.headAng, at = (v) => add(h, rot(v, A));
    const e = at([4, -0.5]);
    const ex = Math.round(e[0]), ey = Math.round(e[1]);
    if (p.eyeMask) {
      // a sleepy closed eye stitched on the mask
      const mids = new Set([gid("mask")]), mk = at([4.5, 0.8]);
      const mx = Math.round(mk[0]), my = Math.round(mk[1]);
      [[-1, 0], [0, 1], [1, 1], [2, 0]].forEach(([dx, dy]) => pxOn(mx + dx, my + dy, C.hoodie.sh, mids));
    } else if (p.eye === "closed") {
      px(ex - 1, ey, PUPIL); px(ex, ey, PUPIL); px(ex + 1, ey + 1, PUPIL);
    } else {
      px(ex, ey, EYE); px(ex + 1, ey, PUPIL); px(ex - 1, ey, EYE); px(ex, ey + 1, EYE); px(ex + 1, ey + 1, PUPIL);
      if (p.eye === "half") { px(ex - 1, ey, LID); px(ex, ey, LID); px(ex + 1, ey, LID); px(ex, ey + 1, EYE); px(ex + 1, ey + 1, PUPIL); }
      if (p.eye === "angry") { px(ex - 1, ey - 2, PUPIL); px(ex, ey - 1, PUPIL); px(ex + 1, ey - 1, PUPIL); }
      if (p.eye === "open") { px(ex - 1, ey - 1, PUPIL); px(ex, ey - 2, PUPIL); px(ex + 1, ey - 2, PUPIL); }
    }
    const n = at([12.5, 3]);
    px(n[0], n[1] + 1, PUPIL);
    px(n[0], n[1], PUPIL);
    const m = at([10, 6.5]);
    if (p.mouth === "yawn") {
      for (let i = -1; i <= 1; i++) for (let j = 0; j <= 2; j++) px(m[0] + i, m[1] + j, MOUTH);
      px(m[0], m[1] + 1, hex("#e06070"));
    } else if (p.mouth === "grin") {
      px(m[0] - 1, m[1], PUPIL); px(m[0], m[1], WHITE); px(m[0] + 1, m[1], WHITE); px(m[0] + 2, m[1] - 1, PUPIL);
    } else if (p.mouth === "pant") {
      px(m[0], m[1], MOUTH); px(m[0] + 1, m[1], MOUTH); px(m[0] + 1, m[1] + 1, hex("#e06070"));
    }
  }

  const BIB = new Set();
  function bibNumber(sk) {
    BIB.add(gid("bib"));
    const o = add(add(sk.hip, mul(sk.u, 9)), rot([1.5, -2], sk.lean));
    ["#.###", "#.#.#", "#.###", "#...#", "#.###"].forEach((row, j) =>
      [...row].forEach((ch, i) => { if (ch === "#") pxOn(o[0] + i, o[1] + j, PUPIL, BIB); }));
  }

  function body(sk, p, gear) {
    const { hip, u, lean } = sk, at = (v, k) => add(add(hip, mul(u, k)), rot(v, lean));
    const puff = p.puff || 0;
    ellipse(...at([0, 0], 6.5), 8.5, 7.5, lean, C.fur, "body");
    ellipse(...at([3.5, 0], 6.5), 4, 5, lean, C.belly, "belly");
    // the hump: a big woolly mound over the shoulders, fringed with tufts
    ellipse(...at([-2, 0], 21), 10 + puff * 0.5, 8, lean - 0.2, C.wool, "body");
    ellipse(...at([1, 0], 15), 12 + puff, 9.5 + puff * 0.6, lean, C.wool, "body");
    capsule(sk.neck, add(sk.head, rot([-3, 2], sk.headAng)), 7, 6, C.wool, "body");
    [[-10, 22], [-7, 27], [-3, 29], [1, 28], [-12, 16], [-12, 10]].forEach(([x, k], i) => {
      const base = at([x + (p.allFours ? 2 : 0), 0], k), d = rot([x < -9 ? -1 : -0.3, x < -9 ? 0.2 : -1], lean);
      const perp = [-d[1] * 2.4, d[0] * 2.4], len = 3.5 + (i % 2) + Math.sin(p.t * 6 + i) * (p.maneBounce || 0) * 0.5;
      poly([add(base, perp), add(base, mul(perp, -1)), add(base, mul(d, len))], i % 2 ? C.woolTip.base : C.wool.base, "body");
    });
    ellipse(...at([6, 2], 14), 4.5 + puff * 0.4, 4, lean, C.woolTip, "chest");
    if (gear.hoodie) {
      // pulled on over the hump on tired days: hood down behind the neck, front pocket
      ellipse(...at([-2, 0], 20), 10 + puff * 0.5, 7.5, lean - 0.2, C.hoodie, "hoodie");
      ellipse(...at([1, 0], 15), 12 + puff, 9.5 + puff * 0.6, lean, C.hoodie, "hoodie");
      ellipse(...at([0, 0], 7.5), 9, 7, lean, C.hoodie, "hoodie");
      capsule(at([-8, 0], 3), at([8, 0], 3), 2, 2, C.hoodieBack, "hem");
      ellipse(...at([-7, 0], 25), 5, 3.5, lean - 0.5, C.hoodieBack, "hood");
      poly([at([1, -3], 9), at([8, -3], 9), at([9, 2], 9), at([0, 2], 9)], C.hoodie.sh, "pocket");
    }
    if (gear.bib) {
      poly([at([0, -3], 9), at([8, -3], 9), at([8, 3], 9), at([0, 3], 9)], C.white.base, "bib");
    }
    if (gear.medal) {
      capsule(at([-2, -6], 15), at([3, 2], 10), 0.6, 0.6, C.red, "medal");
      ellipse(...at([3, 3], 9), 2.2, 2.2, 0, C.gold, "medal");
    }
  }

  function loin(sk, p) {
    const { hip, lean } = sk, at = (v) => add(hip, rot(v, lean));
    // black shorts: seat over the hips, legs are drawn with each thigh
    ellipse(...at([0.5, 2]), 8.5, 4.5, lean, C.shorts, "shortsF");
    capsule(at([-7, -1]), at([7.5, -1]), 2, 2, C.shorts, "waist");
  }

  function bison(p, gear) {
    const sk = skeleton(p);
    if (p.propFirst) p.propFirst(sk);
    arm(sk.shB, sk.elB, sk.haB, C.furBack, "B", gear, p.flex, p.allFours);
    leg(sk.hipB, sk.knB, sk.ftB, C.furBack, "B");
    if (p.propBehind) p.propBehind(sk);
    body(sk, p, gear);
    leg(sk.hipF, sk.knF, sk.ftF, C.fur, "F");
    loin(sk, p);
    // Swimming, the near arm recovers beside the head: draw it behind so it never crosses the face.
    if (p.armsBehindHead) arm(sk.shF, sk.elF, sk.haF, C.fur, "F", gear, p.flex);
    head(sk, p, gear);
    if (p.propMid) p.propMid(sk);
    if (!p.armsBehindHead) arm(sk.shF, sk.elF, sk.haF, C.fur, "F", gear, p.flex, p.allFours);
    if (p.propFront) p.propFront(sk);
    return sk;
  }

  // ---------- poses and animations ----------

  const SPEED = { exhausted: 0.55, tired: 0.78, ready: 1, fired_up: 1.2 };
  const EYE_FOR = { exhausted: "half", tired: "half", ready: "open", fired_up: "angry" };
  const SLUMP = { exhausted: 0.22, tired: 0.12, ready: 0, fired_up: -0.04 };

  function base(mood, t) {
    return { t, eye: EYE_FOR[mood], mouth: mood === "fired_up" ? "grin" : mood === "exhausted" ? "pant" : "", tilt: SLUMP[mood] * 1.5, maneBounce: 0 };
  }

  function standing(t, mood) {
    const p = base(mood, t);
    const breathe = Math.sin(t * (mood === "exhausted" ? 1.4 : 2.2));
    const slump = SLUMP[mood];
    p.hip = [X0, 56 + slump * 6 + breathe * 0.4];
    p.lean = 0.06 + slump;
    p.footF = [X0 + 4, GROUND];
    p.footB = [X0 - 4, GROUND];
    const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
    p.handF = add(sk.shF, [2 + slump * 10, 15]);
    p.handB = add(sk.shB, [3 + slump * 10, 15]);
    p.puff = breathe * 0.3;
    return p;
  }

  function moodPose(t, mood) {
    const p = standing(t, mood);
    if (mood === "fired_up") {
      // double-biceps flex, bouncing on the toes
      const bounce = Math.abs(Math.sin(t * 5)) * 1.5, squeeze = (Math.sin(t * 3) + 1) / 2;
      p.hip = [X0, 55 - bounce];
      p.lean = -0.02;
      const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
      p.handF = add(sk.shF, [-7.5 + squeeze, -8]);
      p.handB = add(sk.shB, [7.5 - squeeze, -8]);
      p.elbowF = [-1, 1];
      p.elbowB = [1, 1];
      p.flex = 1 + squeeze * 0.6;
      p.puff = 1 + squeeze * 0.8;
      p.maneBounce = 1.2;
      p.fx = ["steam", "sparkle"];
    } else if (mood === "ready") {
      // shaking out the arms, light bounce
      const b = Math.abs(Math.sin(t * 4));
      p.hip[1] -= b;
      p.handF = add(p.handF, [Math.sin(t * 12) * 2, -2]);
      p.handB = add(p.handB, [Math.sin(t * 12 + 1) * 2, -2]);
      p.maneBounce = 0.6;
    } else if (mood === "tired") {
      p.mouth = (t % 4) < 1.4 ? "yawn" : "";
      p.tilt = (t % 4) < 1.4 ? -0.35 : 0.3;
      p.fx = ["sweat"];
    } else {
      // dozing on his feet
      const nod = (Math.sin(t * 1.2) + 1) / 2;
      p.tilt = 0.25 + nod * 0.35;
      p.eye = "closed";
      p.mouth = "";
      p.fx = ["zzz"];
    }
    return p;
  }

  // Running, he drops to all fours and gallops: hind hooves land one after the other,
  // then the front ones, with a moment in the air when his legs are gathered under him.
  // Each hoof stays put on the ground while it bears weight, so the ground speed follows
  // from the stride: twice the reach in STANCE of a cycle.
  const STANCE = 0.36;
  const GAIT = { jog: { cad: 1.15, reach: 6, lift: 4 }, sprint: { cad: 1.6, reach: 8.5, lift: 6 } };
  const gallopSpeed = (g, sp) => (2 * g.reach * g.cad * sp) / STANCE;
  function run(t, mood, sprint) {
    const sp = SPEED[mood], g = sprint ? GAIT.sprint : GAIT.jog;
    const ph = t * g.cad * sp;
    const p = base(mood, t);
    const hoof = (root, off) => {
      const q = (((ph - off) % 1) + 1) % 1;
      if (q < STANCE) return [root + lerp(g.reach, -g.reach, q / STANCE), GROUND];
      const u = (q - STANCE) / (1 - STANCE);
      return [root + lerp(-g.reach, g.reach, ease(u)), GROUND - Math.sin(u * Math.PI) * g.lift];
    };
    const rock = Math.sin((ph - 0.12) * Math.PI * 2), amp = sprint ? 1 : 0.6;
    p.limbs = 1.2;                                            // legs at full stretch under a level back
    p.lean = 1.5 - rock * 0.09 * amp;
    p.hip = [X0 - 9, 56.5 + rock * 1.3 * amp + SLUMP[mood] * 4];
    p.tilt = -0.72 + rock * 0.08 * amp + SLUMP[mood];         // head low and forward, nodding against the rock
    p.footF = hoof(X0 - 8, 0.1);
    p.footB = hoof(X0 - 11, 0);
    p.handF = hoof(X0 + 10, 0.52);
    p.handB = hoof(X0 + 14, 0.42);
    p.elbowF = p.elbowB = [-1, 0.2];
    p.kneeF = p.kneeB = [1, 0];
    p.beard = 0.6;
    p.allFours = true;
    p.maneBounce = 1;
    p.scroll = gallopSpeed(g, sp);
    p.propBehind = (sk) => {
      // tail up and streaming, the way bison carry it at a run
      const root = add(sk.hip, rot([-3, 7], sk.lean)), wave = Math.sin(ph * Math.PI * 2) * 1.2;
      const mid = add(root, [-3, -2.5 + wave * 0.4]), tip = add(mid, [-3, -0.5 + wave]);
      capsule(root, mid, 1.4, 1.1, C.fur, "tail");
      capsule(mid, tip, 1.1, 0.9, C.fur, "tail");
      ellipse(tip[0] - 0.5, tip[1], 2.2, 1.7, 0.2, C.woolBack, "tail");
    };
    p.fx = ["dust", ...(sprint ? ["speed"] : [])];
    if (mood === "exhausted" || mood === "tired") p.fx.push("sweat");
    if (mood === "fired_up") p.fx.push("steam");
    p.dustFeet = [p.footF, p.footB];
    return p;
  }

  function burpee(t, mood) {
    const sp = SPEED[mood];
    const period = 2.6 / sp, ph = (t % period) / period;
    const up = { hip: [X0, 55], lean: 0.05, tilt: -0.2, hF: [X0 + 6, 66], hB: [X0 + 8, 66], fF: [X0 + 4, GROUND], fB: [X0 - 3, GROUND] };
    const crouch = { hip: [X0 - 2, 64], lean: 0.9, tilt: -0.9, hF: [X0 + 12, GROUND - 1], hB: [X0 + 14, GROUND - 1], fF: [X0 + 3, GROUND], fB: [X0 - 2, GROUND] };
    const plank = { hip: [X0 - 6, 66], lean: 1.42, tilt: -1.2, hF: [X0 + 13, GROUND - 1], hB: [X0 + 15, GROUND - 1], fF: [X0 - 22, GROUND], fB: [X0 - 21, GROUND] };
    const floor = { ...plank, hip: [X0 - 6, 69], lean: 1.55, tilt: -1.35 };
    const jump = { hip: [X0 + 3, 46], lean: -0.05, tilt: -0.3, hF: [X0 + 4, 20], hB: [X0 + 8, 21], fF: [X0 + 5, GROUND - 9], fB: [X0 - 1, GROUND - 8] };
    const frames = [[0, up], [0.14, crouch], [0.26, plank], [0.36, floor], [0.48, plank], [0.6, crouch], [0.72, jump], [0.86, up], [1, up]];
    const k = kf(frames, ph);
    const p = { ...base(mood, t), hip: k.hip, lean: k.lean, tilt: k.tilt + SLUMP[mood], handF: k.hF, handB: k.hB, footF: k.fF, footB: k.fB };
    p.elbowF = p.elbowB = ph > 0.62 && ph < 0.8 ? [-1, 0] : [-0.6, 1];
    p.kneeF = p.kneeB = [1, -0.6];
    p.maneBounce = 1.2;
    p.fx = mood === "fired_up" ? ["steam"] : mood === "ready" ? [] : ["sweat"];
    if (ph > 0.8 && ph < 0.92) { p.fx.push("dust"); p.dustFeet = [k.fF, k.fB]; }
    return p;
  }

  function sitting(t, mood, recover) {
    const p = base(mood, t);
    p.hip = [X0 - 4, G - 4];
    p.lean = -0.18 + SLUMP[mood];
    p.footF = [X0 + 13, GROUND];
    p.footB = [X0 + 16, GROUND];
    p.kneeF = p.kneeB = [0.3, -1];
    p.tilt = -0.05 + SLUMP[mood];
    const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
    p.handB = [X0 - 12, G - 3];
    p.handF = [X0 - 14, G - 3];
    p.elbowF = p.elbowB = [-1, 0];
    p.fx = [];
    if (recover) {
      const sip = (t % 5) < 1.6;
      p.handF = sip ? add(sk.head, rot([7, 5], 0)) : add(sk.shF, [9, 8]);
      p.elbowF = [0.2, 1];
      p.tilt = sip ? -0.45 : p.tilt;
      p.propFront = () => {
        const h = p.handF, ang = sip ? -1.1 : 0;
        capsule(add(h, rot([0, 4], ang)), add(h, rot([0, -6], ang)), 2.6, 2.6, C.sweat, "bottle");
        capsule(add(h, rot([0, -7], ang)), add(h, rot([0, -9], ang)), 1.6, 1.6, C.volt, "cap");
        ellipse(h[0], h[1], 3.4, 3.2, 0, C.fur, "fistF2");
      };
    }
    if (mood === "exhausted" || (mood === "tired" && !recover)) {
      p.eye = "closed";
      p.tilt = 0.35 + Math.sin(t * 1.2) * 0.1;
      p.mouth = "";
      p.fx = ["zzz"];
    }
    return p;
  }

  // Rest day, rested: kicked back in a recliner with a book.
  function recliner(t, mood) {
    const p = base(mood, t);
    const breathe = Math.sin(t * 2);
    p.hip = [X0 + 2, G - 13];
    p.lean = -0.4;
    p.footF = [X0 + 20, G - 12];
    p.footB = [X0 + 22, G - 13];
    p.kneeF = p.kneeB = [0.2, -1];
    p.puff = breathe * 0.4;
    const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
    p.tilt = 0.55;                                           // looking down at the page
    p.eye = "open";
    p.mouth = "";
    p.fx = [];
    const book = add(sk.head, [9, 12 + Math.sin(t * 1.5) * 0.5]);
    p.handF = add(book, [-2, 2]);
    p.handB = add(book, [2, 1.5]);
    p.elbowF = p.elbowB = [0, 1];
    const flip = (t % 4) < 0.35;                             // turning a page
    const chairX = X0 + 2;
    p.propFirst = (sk) => {
      // The backrest follows his spine: a deep cushion that starts just inside the
      // line of his hump and wool tufts and runs past the top of the hump, so his
      // back sinks into it instead of poking through or out over the top.
      const back = (x, k) => add(add(sk.hip, mul(sk.u, k)), rot([x, 0], sk.lean));
      poly([back(-6, 0), back(-6, 33), back(-16, 33), back(-16, 0)], C.chairDark.base, "chairBack");
      capsule(back(-11, 32), back(-11, 2), 5, 5, C.chair, "chairBack");
      capsule([chairX - 10, G - 10], [chairX + 8, G - 10], 4, 4, C.chair, "seat");
      capsule([chairX + 8, G - 11], [chairX + 21, G - 12], 2.4, 2.4, C.chair, "footrest");
      capsule([chairX - 8, G - 6], [chairX - 8, G], 1.4, 1.4, C.chairDark, "chairLeg");
      capsule([chairX + 6, G - 6], [chairX + 6, G], 1.4, 1.4, C.chairDark, "chairLeg");
    };
    p.propMid = () => {
      // near armrest sits in front of his body, under his arm
      capsule([chairX - 9, G - 15], [chairX + 5, G - 15], 3, 3, C.chair, "armrest");
      capsule([chairX - 7, G - 13], [chairX - 7, G - 6], 2.6, 2.6, C.chairDark, "armrest");
    };
    p.propFront = () => {
      const tilt = -0.5;
      const at = (v) => add(book, rot(v, tilt));
      poly([at([-4, -2]), at([0, -1]), at([0, 3]), at([-4, 2])], C.white.base, "page");
      poly([at([0, -1]), at([4, -2]), at([4, 2]), at([0, 3])], flip ? C.white.sh : C.white.base, "page2");
      capsule(at([-4, 2.5]), at([0, 3.5]), 0.8, 0.8, C.book, "cover");
      capsule(at([0, 3.5]), at([4, 2.5]), 0.8, 0.8, C.book, "cover");
    };
    return p;
  }

  // Rest day, worn out: asleep on the floor the way a real bison sleeps, lying on
  // his belly with his legs folded under him and his chin resting on his front
  // hooves. His sides rise and fall, and every few seconds his tail flicks.
  function curledUp(t, mood) {
    const p = base(mood, t);
    const breathe = Math.sin(t * 1.3);
    p.lean = Math.PI / 2 - 0.08;                              // spine level, shoulders a touch higher
    p.hip = [X0 - 6, G - 10];
    p.puff = breathe * 0.5;
    p.tilt = -0.62 + breathe * 0.03;                          // head down, chin on the hooves
    p.eye = "closed";
    p.mouth = "";
    p.fx = ["zzz"];
    // legs folded: knees forward under his belly, hooves tucked back by his rump
    p.footF = [X0 - 9, G - 2];
    p.footB = [X0 - 11, G - 3];
    p.kneeF = p.kneeB = [1, 0.4];
    const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
    // forearms flat on the floor, hooves together under his chin
    const chin = add(sk.head, rot([7, 7], sk.headAng));
    p.handF = [chin[0] - 1, G - 3];
    p.handB = [chin[0] + 2, G - 3.5];
    p.elbowF = p.elbowB = [0, 1];                             // elbows down on the floor
    p.beard = 0.2;
    p.eyeMask = true;
    p.lying = true;
    const flick = Math.max(0, Math.sin((t % 5) * Math.PI * 1.6)) * ((t % 5) < 0.62 ? 1 : 0);
    p.propBehind = (sk) => {
      // tail: from the top of the rump, hanging down his back end, tip lifting in a flick
      const at = (v) => add(sk.hip, rot(v, sk.lean));
      const root = at([-3, 7]), mid = add(root, [-3, 3 - flick * 4]), tip = add(mid, [-1 - flick * 2, 4 - flick * 6]);
      capsule(root, mid, 1.3, 1.1, C.fur, "tail");
      capsule(mid, tip, 1.1, 0.9, C.fur, "tail");
      ellipse(tip[0], tip[1] + 1, 1.8, 2.4, flick * -0.8, C.woolBack, "tail");
    };
    return p;
  }

  // Freestyle, side on: lying flat at the surface, arms windmilling, small kick.
  const WATER = 58;
  // Hand path for one freestyle stroke, relative to the shoulder: enter ahead of the
  // muzzle, pull under the body, exit at the hip, then a high-elbow recovery over
  // the hump. Each point carries the elbow's bend direction.
  const STROKE = [
    [0.00, { h: [14, 2], e: [0, 1] }],     // entry
    [0.15, { h: [11, 9], e: [0, 1] }],     // catch
    [0.35, { h: [1, 11], e: [0, 1] }],     // pull
    [0.52, { h: [-10, 7], e: [0, 1] }],    // push
    [0.62, { h: [-12, 0], e: [0, -1] }],   // exit
    [0.80, { h: [-5, -10], e: [0, -1] }],  // recovery, elbow high
    [0.92, { h: [6, -9], e: [0, -1] }],
    [1.00, { h: [14, 2], e: [0, 1] }],
  ];

  function swim(t, mood) {
    const sp = SPEED[mood];
    const cyc = t * 0.55 * sp;                                // one cycle = both arms
    const ph = cyc % 1;
    const p = base(mood, t);
    p.lean = 1.38;                                            // head up a touch, legs trailing low
    p.hip = [X0 - 7, WATER + 2 + Math.sin(cyc * Math.PI * 4) * 0.4];
    // breathe to the side every other cycle: a smooth head turn, mouth open at the top
    const turn = Math.max(0, Math.sin(cyc * Math.PI)) ** 6;
    p.tilt = -0.75 - turn * 0.45;
    p.mouth = turn > 0.6 ? "pant" : "";
    p.eye = turn > 0.6 || mood === "fired_up" ? p.eye : "half";
    const kick = Math.sin(t * sp * 14) * 1.6;
    p.footF = [X0 - 26, WATER + 4 + kick];
    p.footB = [X0 - 26, WATER + 4 - kick];
    p.kneeF = p.kneeB = [0, 1];
    const sk = skeleton({ ...p, handF: [0, 0], handB: [0, 0] });
    const a = kf(STROKE, ph), b = kf(STROKE, (ph + 0.5) % 1);
    p.handF = add(sk.shF, a.h);
    p.handB = add(sk.shB, b.h);
    p.elbowF = a.e;
    p.elbowB = b.e;
    p.armsBehindHead = true;
    p.maneBounce = 0.3;
    p.water = true;
    p.scroll = 10 * sp;
    p.splash = [p.handF, p.handB, p.footF, p.footB].filter((h) => Math.abs(h[1] - WATER) < 2);
    p.fx = mood === "fired_up" ? ["sparkle"] : [];
    return p;
  }

  // On the bike: wheels and frame behind him, feet locked to the circling pedals.
  // The cranks are short and the bars high enough that his knees clear his forearms
  // at the top of the pedal stroke.
  const BIKE = { rear: [X0 - 13, G - 8], front: [X0 + 18, G - 8], bb: [X0 + 1, G - 11], r: 8, crank: 3 };
  function ride(t, mood, hard) {
    const sp = SPEED[mood] * (hard ? 1.3 : 1);
    const ph = t * 1.4 * sp * Math.PI * 2;
    const p = base(mood, t);
    p.lean = (hard ? 0.82 : 0.62) + SLUMP[mood] * 0.5;
    p.hip = [X0 - 6, G - 24 + Math.abs(Math.sin(ph)) * (hard ? 0.5 : 0.25)];
    p.tilt = -0.45 - (hard ? 0.25 : 0) + SLUMP[mood] * 0.5;
    const pedal = (q) => [BIKE.bb[0] + Math.cos(q) * BIKE.crank, BIKE.bb[1] + Math.sin(q) * BIKE.crank];
    p.footF = pedal(ph);
    p.footB = pedal(ph + Math.PI);
    p.kneeF = p.kneeB = [1, -0.4];
    const bars = hard ? [X0 + 18, G - 30] : [X0 + 16, G - 32];
    p.handF = bars;
    p.handB = add(bars, [2, -1]);
    p.elbowF = p.elbowB = [0.3, 1];
    p.maneBounce = 0.8;
    p.scroll = (hard ? 48 : 32) * sp;
    p.fx = [...(hard ? ["speed"] : []), ...(mood === "fired_up" ? ["steam"] : []), ...(sp < 1 ? ["sweat"] : [])];
    p.bike = true;
    const spin = t * 9 * sp;
    p.propFirst = () => drawBike(0, spin);
    p.propFront = () => {
      const f = pedal(ph);
      ellipse(BIKE.bb[0], BIKE.bb[1], 2.4, 2.4, 0, C.metal, "chainring");
      capsule(BIKE.bb, f, 0.8, 0.8, C.metal, "crank");
    };
    return p;
  }

  // The bike's wheels and frame, shifted dx pixels (a parked bike sliding past).
  function drawBike(dx, spin, paint = C.bikeBlue) {
    const at = (v) => [v[0] + dx, v[1]];
    wheel(at(BIKE.rear), spin);
    wheel(at(BIKE.front), spin);
    const seat = at([X0 - 7, G - 22]), head = at([X0 + 13, G - 25]), bb = at(BIKE.bb);
    capsule(at(BIKE.rear), bb, 1, 1, paint, "frame");               // chainstay
    capsule(at(BIKE.rear), seat, 1, 1, paint, "frame");             // seatstay
    capsule(seat, bb, 1.2, 1.2, paint, "frame");                    // seat tube
    capsule(bb, head, 1.3, 1.3, paint, "frame");                    // down tube
    capsule(at([X0 - 5, G - 23]), head, 1.1, 1.1, paint, "frame");  // top tube
    capsule(head, at(BIKE.front), 1, 1, C.metal, "fork");
    capsule(head, at([X0 + 17, G - 31]), 0.9, 0.9, C.metal, "bars");
    capsule(at([X0 - 10, G - 23]), at([X0 - 4, G - 23]), 1.2, 1.2, C.shorts, "saddle");
  }

  function wheel(c, spin) {
    layer++;
    const g = gid("wheel" + c[0]);
    const r = BIKE.r;
    for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) {
      const d = Math.hypot(x + 0.5, y + 0.5);
      if (d <= r && d > r - 1.6) plot(Math.floor(c[0] + x), Math.floor(c[1] + y), C.ball.base, g);
      else if (d <= r - 1.6 && d > r - 2.4) plot(Math.floor(c[0] + x), Math.floor(c[1] + y), C.metal.sh, g);
    }
    for (let k = 0; k < 3; k++) {
      const a = spin + (k * Math.PI) / 3;
      for (let s = -r + 2.5; s <= r - 2.5; s += 0.5) px(c[0] + Math.cos(a) * s, c[1] + Math.sin(a) * s, C.metal.base, g);
    }
    ellipse(c[0], c[1], 1.2, 1.2, 0, C.metal, "hub" + c[0]);
  }

  // What he does on each kind of day, as a looping timeline of segments. Running and
  // strength days alternate with a mood pose; on the bike, in the water or in the
  // recliner he stays put and shows his mood in how he moves. Segment changes blend
  // the skeleton over BLEND seconds instead of cutting, and strength switches only
  // between reps so he never jumps out of a plank.
  const BLEND = 0.5;
  const BURPEE_PERIOD = 2.6;
  function timeline(action, mood) {
    const sp = SPEED[mood];
    const jog = (t, m) => run(t, m, false);
    switch (action) {
      case "sprint": return [[(t, m) => run(t, m, true), 7.5], [moodPose, 3.5]];
      case "jog": return [[jog, 7.5], [moodPose, 3.5]];
      case "strength": return [[burpee, (3 * BURPEE_PERIOD) / sp], [moodPose, 3.5]];
      case "swim": return [[swim, Infinity]];
      case "ride": return [[(t, m) => ride(t, m, false), Infinity]];
      case "hammer": return [[(t, m) => ride(t, m, true), Infinity]];
      case "brick": return [[(t, m) => ride(t, m, false), 7], [jog, 5, both(dismount(sp), mount_(sp, 5))]];
      case "race": return [[swim, 5], [jog, 2, both(shoreBehind(sp), mount_(sp, 2))], [(t, m) => ride(t, m, true), 5],
        [jog, 5, both(dismount(sp), shoreAhead(sp, 5))]];
      case "rest": return [[mood === "tired" || mood === "exhausted" ? curledUp : recliner, Infinity]];
      case "recover": return mood === "fired_up" ? [[(t, m) => sitting(t, m, true), 7.5], [moodPose, 3.5]]
        : [[(t, m) => sitting(t, m, true), Infinity]];
      default: return [[jog, Infinity]];
    }
  }

  // Segment decorations: what changes around him while he moves between sports.
  // Running after the bike he leaves it behind (it slides off to the left); near the
  // end of a run before the bike, it rolls in from the right for him to hop on. Out
  // of the swim the shoreline drops behind him; before the swim the water arrives.
  const RUN_SCROLL = gallopSpeed(GAIT.jog, 1);
  const dismount = (sp) => (p, lt) => {
    const dx = -(6 + RUN_SCROLL * sp * lt * 1.5);
    if (dx > -70) p.parkedBike = dx;
  };
  const mount_ = (sp, dur) => (p, lt) => {
    const dx = RUN_SCROLL * sp * (dur - lt) * 2;
    if (dx < 200) p.parkedBike = dx;                          // from beyond the edge of the widest scene
  };
  const shoreBehind = (sp) => (p, lt) => { p.water = true; p.waterLevel = G - 7; p.waterTo = X0 - 10 - RUN_SCROLL * sp * lt; };
  const shoreAhead = (sp, dur) => (p, lt) => {
    const from = X0 + 6 + RUN_SCROLL * sp * (dur - lt);
    if (from < 200) { p.water = true; p.waterLevel = G - 7; p.waterFrom = from; }
  };
  const both = (f, g) => (p, lt) => { f(p, lt); g(p, lt); };

  const POLES = { elbowF: [-1, 0.6], elbowB: [-1, 0.6], kneeF: [1, -0.2], kneeB: [1, -0.2], limbs: 1, beard: 1 };
  const SKELETON_KEYS = ["hip", "lean", "tilt", "footF", "footB", "handF", "handB", "elbowF", "elbowB",
    "kneeF", "kneeB", "puff", "flex", "maneBounce", "limbs", "beard"];

  // Pose A fading into pose B: joints interpolate, everything else (props, face,
  // effects) belongs to whichever pose is nearer.
  function blend(A, B, w) {
    const out = { ...(w < 0.5 ? A : B) };
    for (const k of SKELETON_KEYS) {
      const a = A[k] ?? POLES[k] ?? (k === "hip" || k.startsWith("foot") || k.startsWith("hand") ? null : 0);
      const b = B[k] ?? POLES[k] ?? (k === "hip" || k.startsWith("foot") || k.startsWith("hand") ? null : 0);
      if (a == null || b == null) continue;
      out[k] = Array.isArray(a) ? lerp2(a, b, w) : lerp(a, b, w);
    }
    return out;
  }

  function poseAt(t, state) {
    if (state.only === "mood") return moodPose(t, state.mood);
    let segs = timeline(state.action, state.mood);
    if (state.only === "work") segs = segs.filter(([fn]) => fn !== moodPose);
    if (segs.length === 1 || segs.some(([, d]) => d === Infinity)) return segs[0][0](t, state.mood);
    const total = segs.reduce((s, [, d]) => s + d, 0);
    let c = t % total, i = 0;
    while (c >= segs[i][1]) { c -= segs[i][1]; i++; }
    const pose = (k, lt) => {
      const p = segs[k][0](t, state.mood);
      if (segs[k][2]) segs[k][2](p, lt);
      return p;
    };
    const cur = pose(i, c);
    if (c >= BLEND || t < BLEND) return cur;
    const k = (i + segs.length - 1) % segs.length;
    return blend(pose(k, segs[k][1] + c), cur, ease(c / BLEND));
  }

  // ---------- effects ----------

  const Z = ["####", "..#.", ".#..", "####"], Zs = ["###", ".#.", "###"];

  function fxBefore(p, sk, t) {
    if (p.fx?.includes("zzz")) {
      for (let k = 0; k < 3; k++) {
        const q = (t * 0.45 + k / 3) % 1;
        const at = add(sk.head, [4 + q * 12 + Math.sin((q + k) * 6) * 2, -12 - q * 18]);
        glyph(q > 0.4 ? Z : Zs, at[0], at[1], WHITE, "zzz" + k);
      }
    }
    if (p.fx?.includes("sweat")) {
      for (let k = 0; k < 2; k++) {
        const q = (t * 1.3 + k * 0.5) % 1;
        const o = add(sk.head, rot([-2, -6], sk.headAng));
        const at = add(o, [(k ? -1 : 1) * (2 + q * 9), -4 + q * q * 16 - q * 8]);
        ellipse(at[0], at[1], 1.1, 1.5, 0, C.sweat, "sweat" + k);
      }
    }
  }

  function fxAfter(p, sk, t) {
    const fx = p.fx || [];
    if (fx.includes("steam")) {
      for (let k = 0; k < 2; k++) {
        const q = (t * 1.4 + k * 0.5) % 1;
        const n = add(sk.head, rot([11, 3], sk.headAng));
        const c = add(n, [3 + q * 8, -q * 3 + k * 2]);
        const r = 1 + q * 2.5;
        for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
          if (x * x + y * y <= r * r && (q < 0.5 || (x + y) % 2 === 0)) pxEmpty(c[0] + x, c[1] + y, STEAM);
        }
      }
    }
    if (fx.includes("sparkle")) {
      const spots = [[-14, -20], [16, -26], [-18, 0], [20, -6]];
      spots.forEach(([dx, dy], k) => {
        const q = (t * 1.6 + k * 0.37) % 1;
        if (q > 0.6) return;
        const c = add(sk.head, [dx, dy]), r = q < 0.3 ? 1 : 2;
        for (let i = -r; i <= r; i++) { pxEmpty(c[0] + i, c[1], VOLT); pxEmpty(c[0], c[1] + i, VOLT); }
      });
    }
    if (fx.includes("dust")) {
      (p.dustFeet || []).forEach((f, k) => {
        if (f[1] < GROUND - 0.5) return;
        for (let j = 0; j < 3; j++) {
          const q = (t * 2 + j / 3 + k * 0.5) % 1;
          pxEmpty(f[0] - 3 - q * 8, G - 1 - q * 3, DUST);
          if (q < 0.5) pxEmpty(f[0] - 4 - q * 8, G - 1 - q * 3, DUST);
        }
      });
    }
    if (fx.includes("speed")) {
      for (let k = 0; k < 4; k++) {
        const y = 40 + k * 8, off = ((t * 90 + k * 23) % 60);
        for (let i = 0; i < 6; i++) pxEmpty(X0 - 18 - off + i, y, hex("#3a3a3a"));
      }
    }
  }

  function ground(p, t) {
    // floor ticks scroll when he is moving
    const off = (p.travel ?? (p.scroll || 0) * t) % 12;
    for (let x = -12; x < W + 12; x += 12) {
      const gx = Math.round(x - off);
      for (let i = 0; i < 4; i++) pxEmpty(gx + i, G + 1, hex("#2c2c2c"));
    }
    for (let x = 4; x < W - 4; x++) pxEmpty(x, G, hex("#222222"));
  }

  // Everything under the surface is tinted blue; a scrolling wave line on top,
  // splashes where a hand enters or leaves the water.
  const WATER_C = [0x1a, 0x4f, 0x96], CREST = hex("#9ad8ff"), FOAM = hex("#ffffff");
  function water(p, t) {
    const off = p.travel ?? (p.scroll || 0) * t;
    const x0 = Math.max(0, Math.round(p.waterFrom ?? 0)), x1 = Math.min(W, Math.round(p.waterTo ?? W));
    for (let x = x0; x < x1; x++) {
      const crest = (p.waterLevel ?? WATER) + Math.round(Math.sin((x + off) * 0.35) * 0.8);
      for (let y = crest; y < H; y++) {
        const i = y * W + x, c = col[i];
        const depth = Math.min(1, (y - crest) / 18);
        if (p.bare && !c) continue;                // a scene paints its own water behind him
        const k = c ? 0.55 : 0.75 + depth * 0.2;
        const r = c & 0xff, g = (c >> 8) & 0xff, b = (c >> 16) & 0xff, a = c ? 0xff : 0xd8;
        const mix = (v, w) => Math.round(v * (1 - k) + w * k);
        col[i] = ((a << 24) | (mix(b, WATER_C[2]) << 16) | (mix(g, WATER_C[1]) << 8) | mix(r, WATER_C[0])) >>> 0;
      }
      if (((x + Math.floor(off)) % 9) < 4) px(x, crest, CREST);
    }
    (p.splash || []).forEach((h, k) => {
      for (let j = 0; j < 4; j++) {
        const q = (t * 3 + j / 4 + k * 0.3) % 1;
        px(h[0] - 2 + j * 1.5 - q * 3, WATER - 1 - Math.sin(q * Math.PI) * 4, FOAM);
      }
    });
  }

  function shadowUnder(sk) {
    // on all fours the shadow lies under his whole length
    const cx = sk.allFours ? sk.hip[0] + 11 : (sk.ftF[0] + sk.ftB[0]) / 2 + 1;
    const rx = sk.allFours ? 21 : 11 + Math.abs(sk.ftF[0] - sk.ftB[0]) / 2;
    const lift = Math.max(0, GROUND - Math.max(sk.ftF[1], sk.ftB[1], ...(sk.allFours ? [sk.haF[1], sk.haB[1]] : [])));
    const r = rx - lift * 0.6;
    for (let y = G - 2; y <= G + 1; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - (G - 0.5)) / 2;
      if (dx * dx + dy * dy <= 1) pxEmpty(x, y, SHADOW);
    }
  }

  // ---------- frame + loop ----------

  function frame(ctx, img, t, state) {
    clear();
    const p = poseAt(t, state);
    // Ground ticks and waves move by distance travelled, so a change of speed
    // (or stopping for a mood pose) doesn't make the floor jump.
    if (state._t == null || t < state._t) state._travel = (p.scroll || 0) * t;
    else state._travel += (p.scroll || 0) * (t - state._t);
    state._t = t;
    p.travel = state._travel;
    const gear = Object.fromEntries((state.gear || []).filter((g) => g.earned).map((g) => [g.key, true]));
    if (state.action === "race") gear.bib = true;
    if ((state.mood === "tired" || state.mood === "exhausted") && !p.water && !p.bike) gear.hoodie = true;
    // The cap only goes on in the water and the helmet only on the bike; no bib in the water.
    if (!p.water) delete gear.cap;
    if (p.lying) delete gear.bib;                              // it's under him
    else delete gear.bib;
    if (!p.bike) delete gear.helmet;
    if (p.parkedBike != null && !state.bare) {
      // drawn first so he runs in front of it
      const pb = p.propFirst;
      p.propFirst = (sk) => { drawBike(p.parkedBike, 0); if (pb) pb(sk); };
    }
    const sk = bison(p, gear);
    fxBefore(p, sk, t);
    outline();
    face(sk, p);
    if (gear.bib) bibNumber(sk);
    const wading = p.water && (p.waterTo != null || p.waterFrom != null);
    if (!p.water || wading) {
      shadowUnder(sk);
      if (!state.bare) ground(p, t);
    }
    p.bare = state.bare;
    if (p.water) water(p, t);
    fxAfter(p, sk, t);
    new Uint32Array(img.data.buffer).set(col);
    ctx.putImageData(img, 0, 0);
    // What a scene around him needs to line up with this frame.
    return { travel: p.travel, water: !!p.water, waterLevel: p.waterLevel ?? WATER, waterFrom: p.waterFrom,
      waterTo: p.waterTo, bike: !!p.bike, scroll: p.scroll || 0, parkedBike: p.parkedBike };
  }

  // Just the bike, standing still where it would be under him. A scene draws this
  // itself when the bike is parked, so it can slide past the edge of his frame.
  function bikeImage() {
    clear();
    drawBike(0, 0);
    outline();
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d"), img = ctx.createImageData(W, H);
    new Uint32Array(img.data.buffer).set(col);
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function mount(canvas, state) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(W, H);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let cur = { ...state }, start = performance.now(), raf = 0, last = 0;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 1000 / 12) return;   // 12 fps, like a sprite sheet
      last = now;
      frame(ctx, img, (now - start) / 1000, cur);
    };
    if (reduce) frame(ctx, img, 1.2, { ...cur, only: "mood" });
    else raf = requestAnimationFrame(draw);
    return {
      set(next) { cur = { ...cur, ...next }; start = performance.now(); if (reduce) frame(ctx, img, 1.2, { ...cur, only: "mood" }); },
      stop() { cancelAnimationFrame(raf); },
      // draw one frame at time t (for previews and tests); keeps the travel state between calls
      frame: (t, s) => { if (s) Object.assign(cur, s); return frame(ctx, img, t, cur); },
    };
  }

  // state.bare leaves out the floor line and the water around him, for a page that
  // draws its own world behind him (scene.html). G is his ground line, X0 where he stands.
  // kit is the drawing toolbox, shared with the other characters (cheetah.js) so they
  // come out in the same style. Everything draws into the one buffer, a frame at a time.
  const kit = { W, H, G, col, clear, ellipse, capsule, poly, outline, pxOn, pxEmpty, shadowUnder,
    gid, hex, ramp, add, mul, lerp, lerp2, rot, ease, clamp, ik, drawBike, BIKE };
  window.Bison = { mount, bikeImage, W, H, G, X0, WATER, kit };
})();
