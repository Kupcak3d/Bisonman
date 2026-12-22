// The coach: a pixel-art cheetah drawn with Bernie's toolbox (Bison.kit, so load
// bison.js first). She stands facing right, towards her speech bubble.
// Cheetah.mount(canvas, {pose}) starts the loop and returns {set, stop, step, frame}.
// Poses: "talk" (explaining, one paw out), "idle" (listening), "read" (going
// through her clipboard with a pen), and for Bernie's world "run" (keeping up with
// him, clipboard under her arm) and "paddle" (on her paddleboard while he swims).
(() => {
  const { W, H, G, col, clear, ellipse, capsule, poly, outline, pxOn, shadowUnder,
    gid, hex, ramp, add, mul, lerp, lerp2, rot, ease, clamp, ik } = Bison.kit;

  // The part of the shared buffer she uses; the canvas is this size.
  const VIEW = { x: 4, y: 8, w: 62, h: 70 };
  const X0 = 36, GROUND = G - 2;

  // Golden coat, cream front, black shorts like Bernie's. Her kit is teal, his is blue.
  const C = {
    fur: ramp("#ffd27a", "#e8a23c", "#a86a20"),
    furBack: ramp("#d8983c", "#b87a28", "#7c4e18"),
    cream: ramp("#fffaf0", "#f8e6c4", "#d0ae80"),
    ear: ramp("#5a4030", "#33221a", "#1c120c"),
    top: ramp("#5ce0c8", "#16a08c", "#0a6458"),
    shorts: ramp("#55555c", "#26262a", "#121214"),
    shortsBack: ramp("#3a3a40", "#1a1a1d", "#0c0c0e"),
    band: ramp("#f6ffb0", "#e8ff3a", "#a8bb10"),
    board: ramp("#b07a4a", "#80522c", "#543418"),
    steel: ramp("#f0f0f8", "#a8a8b4", "#66666e"),
    pen: ramp("#ff8a7a", "#e0402a", "#8a1c10"),
  };
  const GREY = ramp("#d0d0d8", "#8a8a96", "#50505a");
  const SPOT = hex("#4a2c12"), SPOT_BACK = hex("#3c2410"), BLACK = hex("#0d0805");
  const IRIS = hex("#ffb020"), WHITE = hex("#ffffff"), MOUTH = hex("#7a1c18"), TONGUE = hex("#e06070");
  const NOSE = hex("#5c2a26"), LINE = hex("#7a4a30");
  const PAPER = hex("#f8f8f8"), INK = hex("#8a8a94");

  const ARM = [8, 8], LEG = [11.8, 11.8];

  // ---------- poses ----------

  // Hands are given relative to the shoulder, so they follow her breathing. The far
  // arm always carries the clipboard clear of her chest; the near one does the talking.
  // Feet are relative to where she stands, dy lowers her hips. holds: 1 clipboard, 0 paddle.
  const STAND = { footF: [3.5, 0], footB: [-4, 0], kneeF: [1, -0.1], kneeB: [1, -0.1], dy: 0, holds: 1, shaft: 0,
    elbowB: [-0.2, 1] };
  const POSES = {
    run: (t, gait) => {
      const q = gait.phase * Math.PI * 2, reach = 5 + Math.min(5, gait.speed * 0.08), lift = 3 + Math.min(4, gait.speed * 0.07);
      const foot = (a) => [1 + Math.sin(a) * reach, -Math.max(0, Math.cos(a)) * lift];
      return { ...STAND, lean: 0.12 + Math.min(0.16, gait.speed * 0.003), tilt: -0.08, write: 0,
        footF: foot(q), footB: foot(q + Math.PI), dy: 2.6 - Math.abs(Math.sin(q)) * 1.2,
        handF: [2 - Math.sin(q) * 6, 8.5 - Math.abs(Math.sin(q)) * 1.5], elbowF: [-1, 0.4], board: [6.5, 9.5], boardAng: 0.15 };
    },
    paddle: (t) => {
      // reach forward, pull back through the water, lift and swing forward again
      const q = (t * 0.55) % 1, pull = q < 0.55 ? ease(q / 0.55) : 1 - ease((q - 0.55) / 0.45), up = q < 0.55 ? 0 : Math.sin(((q - 0.55) / 0.45) * Math.PI) * 5;
      return { ...STAND, lean: 0.1 - pull * 0.04, tilt: 0.02, write: 0, holds: 0, dy: 1.2,
        footF: [5, 0], footB: [-5, 0], handF: [9 - pull * 2, 0.5 - up], elbowF: [-0.6, 1],
        shaft: 0.32 - pull * 0.6, board: [8.5 - pull * 4.5, 12 - up], boardAng: 0 };
    },
    idle: (t) => ({ ...STAND, lean: 0.02, tilt: 0.02 + Math.sin(t * 0.9) * 0.03, handF: [-3.5, 14.5], elbowF: [-1, 0.2],
      board: [12.5, 8.5], boardAng: 0.3, write: 0 }),
    talk: (t) => {
      const beat = Math.sin(t * 3.1), slow = Math.sin(t * 1.3);
      return { ...STAND, lean: 0.05 + slow * 0.015, tilt: -0.06 + beat * 0.035, handF: [14.8 + slow * 0.6, -0.6 + beat * 1.5], elbowF: [-0.3, 1],
        board: [7.5, 14], boardAng: 0.55, write: 0 };
    },
    read: (t) => {
      // the pen runs along a line and hops back to the next one
      const q = (t * 0.9) % 1, along = q < 0.8 ? q / 0.8 : 1 - (q - 0.8) / 0.2;
      return { ...STAND, lean: 0.07, tilt: 0.3 + Math.sin(t * 0.8) * 0.03, handF: [8.5 + along * 2.5, 6.5 + along * 0.6], elbowF: [-0.6, 1],
        board: [13, 8.5], boardAng: 0.25, write: 1 };
    },
  };

  function mix(a, b, w) {
    const out = {};
    for (const k in b) out[k] = Array.isArray(b[k]) ? lerp2(a[k], b[k], w) : lerp(a[k], b[k], w);
    return out;
  }

  function skeleton(p, t) {
    const breathe = Math.sin(t * 2.1);
    const hip = [X0, GROUND - 23 + p.dy + breathe * 0.25], u = [Math.sin(p.lean), -Math.cos(p.lean)];
    const sk = { hip, u, lean: p.lean, breathe };
    const S = add(hip, mul(u, 15 + breathe * 0.25));
    sk.shF = add(S, [-1.5, 1.5]);
    sk.shB = add(S, [2, 1]);
    [sk.elF, sk.haF] = ik(sk.shF, add(sk.shF, p.handF), ...ARM, p.elbowF);
    [sk.elB, sk.haB] = ik(sk.shB, add(sk.shB, p.board), ...ARM, p.elbowB);
    [sk.knF, sk.ftF] = ik(add(hip, [0.5, 1]), add([X0, GROUND], p.footF), ...LEG, p.kneeF);
    [sk.knB, sk.ftB] = ik(add(hip, [-1, 0]), add([X0, GROUND], p.footB), ...LEG, p.kneeB);
    sk.neck = add(hip, mul(u, 16.5));
    sk.headAng = p.lean + p.tilt;
    sk.head = add(add(hip, mul(u, 25)), rot([2.5, 0], sk.headAng));
    return sk;
  }

  // ---------- parts ----------

  // Tail: a long S behind her, swaying from the root, with the rings near the tip.
  function tailPoints(sk, t) {
    const pts = [add(sk.hip, [-4, 1])];
    let ang = 2.55;                                          // down and back
    for (let i = 0; i < 9; i++) {
      ang += (i < 4 ? 0.06 : 0.42) + Math.sin(t * 1.5 - i * 0.45) * 0.07;
      pts.push(add(pts[i], [Math.cos(ang) * 3, Math.sin(ang) * 3]));
    }
    return pts;
  }

  function tail(pts) {
    pts.slice(1).forEach((b, i) => {
      const r = i === 8 ? C.cream : i === 7 || i === 5 ? C.ear : C.fur;
      capsule(pts[i], b, 2, 1.9, r, "ch-tail");
    });
  }

  function leg(hp, kn, ft, side) {
    const fur = side === "F" ? C.fur : C.furBack;
    capsule(hp, kn, 4.3, 2.9, fur, "ch-leg" + side);
    capsule(kn, ft, 2.8, 2, fur, "ch-leg" + side);
    capsule(hp, lerp2(hp, kn, 0.5), 4.8, 4.2, side === "F" ? C.shorts : C.shortsBack, "ch-shorts" + side);
    ellipse(ft[0] + 1.6, ft[1] + 0.6, 3.4, 1.9, 0, side === "F" ? C.cream : C.furBack, "ch-foot" + side);
  }

  function arm(sh, el, ha, side) {
    const fur = side === "F" ? C.fur : C.furBack;
    capsule(sh, el, 3, 2.4, fur, "ch-arm" + side);
    capsule(el, ha, 2.4, 2, fur, "ch-arm" + side);
    if (side === "F") capsule(lerp2(el, ha, 0.6), lerp2(el, ha, 0.72), 2.6, 2.5, C.band, "ch-watch");
    ellipse(ha[0], ha[1], 2.6, 2.4, 0, side === "F" ? C.cream : C.furBack, "ch-hand" + side);
  }

  function torso(sk) {
    const at = (x, k) => add(add(sk.hip, mul(sk.u, k)), rot([x, 0], sk.lean));
    ellipse(...at(0, 0), 5.6, 4.6, sk.lean, C.shorts, "ch-shortsF");
    capsule(sk.neck, add(sk.head, rot([-1.5, 2], sk.headAng)), 3, 3, C.fur, "ch-neck");
    capsule(at(0, 4), at(0.3, 12.5), 4.4, 6 + sk.breathe * 0.2, C.top, "ch-top");
  }

  function head(sk) {
    const A = sk.headAng, at = (v) => add(sk.head, rot(v, A));
    ellipse(...at([2, -6.2]), 2.2, 2.4, A + 0.3, C.furBack, "ch-earB");
    ellipse(sk.head[0], sk.head[1], 7.2, 6.6, A, C.fur, "ch-head");
    ellipse(...at([1.5, 4]), 4.6, 2.4, A, C.cream, "ch-head");       // cheek and jaw
    capsule(at([4, 2.4]), at([8.2, 2.7]), 3.4, 2.8, C.cream, "ch-head");
    ellipse(...at([-3.8, -5.6]), 2.8, 2.9, A - 0.35, C.fur, "ch-earF");
    ellipse(...at([-3.6, -5.2]), 1.4, 1.6, A - 0.35, C.ear, "ch-earF");
  }

  // Clipboard, seen from her side of it: board, paper and a steel clip.
  function clipboard(sk, p) {
    const at = (v) => add(sk.haB, rot(v, p.boardAng));
    sk.boardAt = at;
    poly([at([-4.5, -8]), at([4.5, -8]), at([4.5, 4]), at([-4.5, 4])], C.board.base, "ch-board");
    poly([at([-3.4, -6.4]), at([3.4, -6.4]), at([3.4, 2.8]), at([-3.4, 2.8])], PAPER, "ch-paper");
    capsule(at([-1.5, -8]), at([1.5, -8]), 1.1, 1.1, C.steel, "ch-clip");
  }

  // Paddle: from her top hand, through her lower hand's side, down to the water.
  function paddle(sk, p) {
    const at = (k, x = 0) => add(sk.haF, rot([x, k], -p.shaft));
    capsule(at(-2), at(33), 0.8, 0.8, GREY, "ch-paddle");
    capsule(at(33), at(38), 1.6, 2.2, C.band, "ch-paddle");
  }

  // Everything drawn over the outlines, a pixel at a time: spots, face, lanyard, lines.
  function details(sk, p, t, talking) {
    const on = (v, c, ...names) => pxOn(v[0], v[1], c, new Set(names.map(gid)));
    const limb = (a, b, list, c, name) => {
      const d = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(...d) || 1, s = [-d[1] / n, d[0] / n];
      list.forEach(([k, off]) => on(add(lerp2(a, b, k), mul(s, off)), c, name));
    };
    limb(sk.shF, sk.elF, [[0.05, 0.5], [0.4, -1], [0.7, 1]], SPOT, "ch-armF");
    limb(sk.elF, sk.haF, [[0.05, -0.8], [0.35, 0.8]], SPOT, "ch-armF");
    limb(sk.shB, sk.elB, [[0.5, 0], [0.9, 1]], SPOT_BACK, "ch-armB");
    limb(sk.elB, sk.haB, [[0.4, -0.5]], SPOT_BACK, "ch-armB");
    const hF = add(sk.hip, [0.5, 1]), hB = add(sk.hip, [-1, 0]);
    limb(hF, sk.knF, [[0.88, 1.6], [0.95, -1.4]], SPOT, "ch-legF");
    limb(sk.knF, sk.ftF, [[0.2, 0.8], [0.42, -1], [0.62, 0.7], [0.82, -0.6]], SPOT, "ch-legF");
    limb(hB, sk.knB, [[0.9, 0.6]], SPOT_BACK, "ch-legB");
    limb(sk.knB, sk.ftB, [[0.25, -0.6], [0.5, 0.8], [0.75, -0.4]], SPOT_BACK, "ch-legB");
    sk.tail.slice(1, 5).forEach((q, i) => on(add(q, [0, i % 2 ? 0.8 : -0.8]), SPOT, "ch-tail"));

    // whistle on a white lanyard
    const T = (x, k) => add(add(sk.hip, mul(sk.u, k)), rot([x, 0], sk.lean));
    for (let i = 0; i <= 6; i++) on(T(1 + i * 0.55, 16 - i), WHITE, "ch-top");
    [[4, 9], [5, 9], [4, 8], [5, 8], [3, 8]].forEach(([x, k]) => on(T(x, k), C.band.base, "ch-top"));

    // face
    const A = sk.headAng, at = (v) => add(sk.head, rot(v, A)), H1 = "ch-head";
    [[-1, -5], [1.5, -4.6], [-5, -1.5], [-3, -2], [-5.5, 1], [-3.2, 1.2], [-0.8, -2.8], [-4, 3.4]].forEach((v) => on(at(v), SPOT, H1));
    const e = at([3, -1]).map(Math.round), E = (dx, dy, c) => on([e[0] + dx, e[1] + dy], c, H1);
    const blink = (t % 3.7) < 0.14;
    if (blink) { E(-2, -1, BLACK); E(-1, 0, BLACK); E(0, 0, BLACK); E(1, 0, BLACK); }
    else {
      [[-2, -1], [-1, -2], [0, -2], [1, -2]].forEach(([x, y]) => E(x, y, BLACK));   // lid and lash
      [-1, 0].forEach((y) => { E(-1, y, WHITE); E(0, y, IRIS); E(1, y, BLACK); });
    }
    // the cheetah's tear line, from the inner eye down beside the muzzle
    [[2, 0], [2, 1], [1, 2], [1, 3], [0, 4]].forEach(([x, y]) => E(x, y, BLACK));
    const n = at([9.3, 1.2]).map(Math.round);
    [[0, 0], [-1, 0], [0, -1], [0, 1]].forEach(([x, y]) => on([n[0] + x, n[1] + y], NOSE, H1));
    const m = at([7, 3.8]).map(Math.round), M = (dx, dy, c) => on([m[0] + dx, m[1] + dy], c, H1);
    const open = talking && Math.sin(t * 11) + Math.sin(t * 7.3) > 0.1;
    if (open) { M(-1, 0, MOUTH); M(0, 0, MOUTH); M(1, 0, MOUTH); M(0, 1, TONGUE); M(-1, 1, MOUTH); }
    else { M(-2, -1, LINE); M(-1, 0, LINE); M(0, 0, LINE); M(1, 0, LINE); }

    // writing on the page
    if (!sk.boardAt) return;
    const pid = ["ch-paper"];
    [-4.5, -2.5, -0.5, 1.5].forEach((y, i) => { for (let x = -2.4; x <= (i % 2 ? 1 : 2.4); x += 0.8) on(sk.boardAt([x, y]), INK, ...pid); });
  }

  // ---------- frame + loop ----------

  function frame(ctx, img, t, p, talking) {
    clear();
    const sk = skeleton(p, t);
    sk.tail = tailPoints(sk, t);
    tail(sk.tail);
    leg(add(sk.hip, [-1, 0]), sk.knB, sk.ftB, "B");
    arm(sk.shB, sk.elB, sk.haB, "B");
    leg(add(sk.hip, [0.5, 1]), sk.knF, sk.ftF, "F");
    torso(sk);
    head(sk);
    if (p.holds > 0.5) clipboard(sk, p); else paddle(sk, p);
    if (p.write > 0.5) {
      const tip = add(sk.haF, [3, 2.5]);
      capsule(add(sk.haF, [-1.5, -4]), tip, 0.8, 0.6, C.pen, "ch-pen");
    }
    arm(sk.shF, sk.elF, sk.haF, "F");
    outline();
    details(sk, p, t, talking);
    if (p.holds > 0.5) shadowUnder(sk);                      // no shadow on her paddleboard
    new Uint32Array(img.data.buffer).set(col);
    ctx.putImageData(img, -VIEW.x, -VIEW.y);
  }

  const BLEND = 0.45;                        // seconds to move from one pose to the next

  function mount(canvas, state = {}) {
    canvas.width = VIEW.w; canvas.height = VIEW.h;
    const ctx = canvas.getContext("2d"), img = ctx.createImageData(W, H);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let pose = state.pose || "idle", from = null, since = 0, shown = null, raf = 0, last = 0, clock = 0;
    const gait = { phase: 0, speed: 0 };     // her running: strides so far, ground speed in px/s
    const start = performance.now();
    const at = (t) => {
      if (t < clock) from = null;            // the clock was restarted
      else gait.phase += Math.min(t - clock, 0.25) * (1.5 + Math.min(1.1, gait.speed * 0.015));
      clock = t;
      const target = POSES[pose](t, gait);
      const w = from ? ease(clamp((t - since) / BLEND, 0, 1)) : 1;
      if (w >= 1) from = null;
      shown = from ? mix(from, target, w) : target;
      frame(ctx, img, t, shown, pose === "talk" && !reduce);
    };
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 1000 / 12) return;    // 12 fps, like Bernie
      last = now;
      at((now - start) / 1000);
    };
    if (reduce) at(1); else raf = requestAnimationFrame(draw);
    return {
      set(next) {
        if (!next.pose || next.pose === pose) return;
        pose = next.pose;
        if (reduce) { at(1); return; }
        from = shown; since = clock;
      },
      stop() { cancelAnimationFrame(raf); },
      // draw the next frame of a scene that keeps its own time; speed is how fast the ground passes
      step(t, next) { gait.speed = next.speed || 0; this.set(next); at(t); },
      // draw one settled frame at time t (for previews and tests)
      frame(t, next) { if (next?.pose) pose = next.pose; from = null; at(t); },
    };
  }

  window.Cheetah = { mount, W: VIEW.w, H: VIEW.h, VIEW, X0, G };
})();
