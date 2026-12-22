// The coach: a pixel-art cheetah drawn with Bernie's toolbox (Bison.kit, so load
// bison.js first). She stands facing right, towards her speech bubble.
// Cheetah.mount(canvas, {pose}) starts the loop and returns {set, stop, step, frame}.
// Poses: "talk" (explaining, one paw out), "idle" (listening), "read" (going
// through her clipboard with a pen), and for Bernie's world "bike" (while he runs),
// "bikeStop" (one foot down when he pauses), "moto" (while he rides) and "paddle"
// (on her paddleboard while he swims).
(() => {
  const { W, H, G, col, clear, ellipse, capsule, poly, outline, pxOn, shadowUnder,
    gid, hex, ramp, add, mul, lerp, lerp2, rot, ease, clamp, ik, drawBike, BIKE, pxEmpty } = Bison.kit;

  // The part of the shared buffer she uses on foot; the canvas is this size. A scene
  // mounts her with {wide: true} for the whole buffer, so her bikes fit too.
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
    red: ramp("#ff7a5a", "#d8321c", "#8a1a0c"),
    tyre: ramp("#4a4a54", "#2a2a30", "#17171b"),
    pen: ramp("#ff8a7a", "#e0402a", "#8a1c10"),
  };
  const GREY = ramp("#d0d0d8", "#8a8a96", "#50505a");
  const PUFF = hex("#b8b8c0");
  const SPOT = hex("#4a2c12"), SPOT_BACK = hex("#3c2410"), BLACK = hex("#0d0805");
  const IRIS = hex("#ffb020"), WHITE = hex("#ffffff"), MOUTH = hex("#7a1c18"), TONGUE = hex("#e06070");
  const NOSE = hex("#5c2a26"), LINE = hex("#7a4a30");
  const PAPER = hex("#f8f8f8"), INK = hex("#8a8a94");

  const ARM = [8, 8], LEG = [11.8, 11.8];

  // ---------- poses ----------

  // Hands are given relative to the shoulder, so they follow her breathing. The far
  // arm always carries the clipboard clear of her chest; the near one does the talking.
  // Feet are relative to where she stands, dy lowers her hips. holds is
  // what's in her hands, vehicle what she's on.
  const STAND = { footF: [3.5, 0], footB: [-4, 0], kneeF: [1, -0.1], kneeB: [1, -0.1], dx: 0, dy: 0, shaft: 0,
    elbowB: [-0.2, 1], tail: 2.55, holds: "clipboard", vehicle: "", helmet: false, talking: false };
  // Both hands on the bars at point g (buffer pixels), from wherever the lean puts her shoulders.
  const grip = (dx, dy, lean, g) => {
    const S = [X0 + dx + Math.sin(lean) * 15, GROUND - 23 + dy - Math.cos(lean) * 15];
    return { handF: [g[0] - S[0] + 1.5, g[1] - S[1] - 1.5], board: [g[0] - S[0], g[1] - S[1] - 1.5] };
  };
  const RIDER = { ...STAND, holds: "", helmet: true, write: 0, boardAng: 0, tail: 3.05, kneeF: [1, -0.4], kneeB: [1, -0.4], elbowF: [-0.2, 1] };
  const BARS = [X0 + 16, G - 32], PEG = [2, -5];
  const pedal = (a) => [BIKE.bb[0] + Math.cos(a) * BIKE.crank - X0, BIKE.bb[1] + Math.sin(a) * BIKE.crank - GROUND - 1];
  const POSES = {
    bike: (t, gait) => {
      // the pedals turn with the wheels, so she spins faster when he does
      const a = gait.dist * 0.24, dx = -6, dy = -0.5 + Math.abs(Math.sin(a)) * 0.3, lean = 0.55;
      return { ...RIDER, vehicle: "bike", dx, dy, lean, tilt: -0.42, footF: pedal(a), footB: pedal(a + Math.PI), ...grip(dx, dy, lean, BARS) };
    },
    bikeStop: (t, gait) => {
      const a = gait.dist * 0.24, dx = -5, dy = 0.5, lean = 0.3, beat = Math.sin(t * 3.1);
      return { ...RIDER, vehicle: "bike", dx, dy, lean, tilt: -0.25 + beat * 0.03, talking: true, footF: [0, 0], footB: pedal(a + Math.PI),
        ...grip(dx, dy, lean, BARS), handF: [13.5, 0.5 + beat * 1.5], elbowF: [-0.3, 1] };
    },
    moto: (t, gait) => {
      const dx = -4.5, dy = 1.6 + (gait.speed > 1 ? Math.sin(t * 23) * 0.35 : 0), lean = 0.3 + Math.min(0.14, gait.speed * 0.002);
      return { ...RIDER, vehicle: "moto", dx, dy, lean, tilt: -0.25, footF: PEG, footB: PEG, ...grip(dx, dy, lean, [X0 + 10, G - 31]) };
    },
    paddle: (t) => {
      // reach forward, pull back through the water, lift and swing forward again
      const q = (t * 0.55) % 1, pull = q < 0.55 ? ease(q / 0.55) : 1 - ease((q - 0.55) / 0.45), up = q < 0.55 ? 0 : Math.sin(((q - 0.55) / 0.45) * Math.PI) * 5;
      return { ...STAND, lean: 0.1 - pull * 0.04, tilt: 0.02, write: 0, holds: "paddle", dy: 1.2,
        footF: [5, 0], footB: [-5, 0], handF: [9 - pull * 2, 0.5 - up], elbowF: [-0.6, 1],
        shaft: 0.32 - pull * 0.6, board: [8.5 - pull * 4.5, 12 - up], boardAng: 0 };
    },
    idle: (t) => ({ ...STAND, lean: 0.02, tilt: 0.02 + Math.sin(t * 0.9) * 0.03, handF: [-3.5, 14.5], elbowF: [-1, 0.2],
      board: [12.5, 8.5], boardAng: 0.3, write: 0 }),
    talk: (t) => {
      const beat = Math.sin(t * 3.1), slow = Math.sin(t * 1.3);
      return { ...STAND, talking: true, lean: 0.05 + slow * 0.015, tilt: -0.06 + beat * 0.035, handF: [14.8 + slow * 0.6, -0.6 + beat * 1.5], elbowF: [-0.3, 1],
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
    for (const k in b) out[k] = Array.isArray(b[k]) ? lerp2(a[k], b[k], w) : typeof b[k] === "number" ? lerp(a[k], b[k], w) : w < 0.5 ? a[k] : b[k];
    return out;
  }

  function skeleton(p, t) {
    const breathe = Math.sin(t * 2.1);
    const hip = [X0 + p.dx, GROUND - 23 + p.dy + breathe * 0.25], u = [Math.sin(p.lean), -Math.cos(p.lean)];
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
  function tailPoints(sk, t, from) {
    const pts = [add(sk.hip, [-4, 1])];
    let ang = from;                                          // down and back, or up behind her when she rides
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

  function head(sk, helmet) {
    const A = sk.headAng, at = (v) => add(sk.head, rot(v, A));
    ellipse(...at([2, -6.2]), 2.2, 2.4, A + 0.3, C.furBack, "ch-earB");
    ellipse(sk.head[0], sk.head[1], 7.2, 6.6, A, C.fur, "ch-head");
    ellipse(...at([1.5, 4]), 4.6, 2.4, A, C.cream, "ch-head");       // cheek and jaw
    capsule(at([4, 2.4]), at([8.2, 2.7]), 3.4, 2.8, C.cream, "ch-head");
    if (helmet) {                                          // open-faced, with room for her ears
      ellipse(...at([-1.6, -4.6]), 6.8, 3.4, A - 0.12, C.steel, "ch-helmet");
      capsule(at([-7.4, -3]), at([4.6, -3.4]), 0.7, 0.7, C.red, "ch-helmet");
    }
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

  // Her motorcycle. The wheels sit where the bicycle's do, so both take the same room.
  const MOTO = { rear: [X0 - 13, G - 7.5], front: [X0 + 18, G - 7.5] };
  function motorcycle() {
    for (const k of ["rear", "front"]) {
      ellipse(...MOTO[k], 7.5, 7.5, 0, C.tyre, "ch-wheel" + k);
      ellipse(...MOTO[k], 4.6, 4.6, 0, C.steel, "ch-rim" + k);
      ellipse(...MOTO[k], 1.6, 1.6, 0, C.tyre, "ch-hub" + k);
    }
    capsule(MOTO.rear, [X0 - 1, G - 9], 1.3, 1.6, GREY, "ch-swingarm");
    ellipse(X0 + 2, G - 12, 6.5, 5, 0, GREY, "ch-engine");
    capsule([X0 + 3, G - 7], [X0 - 16, G - 9], 1.3, 1.9, C.steel, "ch-exhaust");
    capsule([X0 + 12, G - 26], MOTO.front, 1.3, 1.3, C.steel, "ch-fork");
    capsule([X0 + 13, G - 15.5], [X0 + 22, G - 15.5], 1.3, 1.1, C.red, "ch-fender");
    capsule([X0 - 17, G - 21], [X0 - 9, G - 19], 1.6, 2.4, C.red, "ch-cowl");
    capsule([X0 - 12, G - 21], [X0 - 1, G - 19.5], 1.6, 2, C.shorts, "ch-seat");
    ellipse(X0 + 6, G - 20.5, 7.5, 4.4, 0.1, C.red, "ch-tank");
    ellipse(X0 + 14.5, G - 24, 2.8, 2.8, 0, C.band, "ch-lamp");
    capsule([X0 + 11, G - 25], [X0 + 9.5, G - 30], 1, 1, C.tyre, "ch-bars");
  }

  // Everything drawn over the outlines, a pixel at a time: spots, face, lanyard, lines.
  function details(sk, p, t, talking, gait) {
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
    if (p.vehicle === "moto") {
      const a = gait.dist / 7.5;
      for (const k of ["rear", "front"]) for (let i = 0; i < 3; i++) {
        const q = a + (i * Math.PI * 2) / 3, c = MOTO[k];
        [2.4, 3.4].forEach((r) => on([c[0] + Math.cos(q) * r - 0.5, c[1] + Math.sin(q) * r - 0.5], C.tyre.base, "ch-rim" + k));
      }
      // exhaust puffs drifting back
      if (gait.speed > 1) for (let i = 0; i < 3; i++) {
        const q = (t * 2.2 + i / 3) % 1;
        pxEmpty(X0 - 19 - q * 9, G - 9 - q * 4, PUFF);
        if (q < 0.6) pxEmpty(X0 - 20 - q * 9, G - 9 - q * 4, PUFF);
      }
    }
    if (!sk.boardAt) return;
    const pid = ["ch-paper"];
    [-4.5, -2.5, -0.5, 1.5].forEach((y, i) => { for (let x = -2.4; x <= (i % 2 ? 1 : 2.4); x += 0.8) on(sk.boardAt([x, y]), INK, ...pid); });
  }

  // ---------- frame + loop ----------

  function frame(ctx, img, t, p, talking, gait, view) {
    clear();
    const sk = skeleton(p, t);
    sk.tail = tailPoints(sk, t, p.tail);
    if (p.vehicle === "bike") drawBike(0, gait.dist / BIKE.r, C.top);
    tail(sk.tail);
    leg(add(sk.hip, [-1, 0]), sk.knB, sk.ftB, "B");
    arm(sk.shB, sk.elB, sk.haB, "B");
    if (p.vehicle === "moto") motorcycle();
    leg(add(sk.hip, [0.5, 1]), sk.knF, sk.ftF, "F");
    torso(sk);
    head(sk, p.helmet);
    if (p.holds === "clipboard") clipboard(sk, p); else if (p.holds === "paddle") paddle(sk, p);
    if (p.write > 0.5) {
      const tip = add(sk.haF, [3, 2.5]);
      capsule(add(sk.haF, [-1.5, -4]), tip, 0.8, 0.6, C.pen, "ch-pen");
    }
    arm(sk.shF, sk.elF, sk.haF, "F");
    outline();
    details(sk, p, t, talking, gait);
    if (p.holds !== "paddle") shadowUnder(sk);                    // no shadow on her paddleboard
    new Uint32Array(img.data.buffer).set(col);
    ctx.putImageData(img, -view.x, -view.y);
  }

  const BLEND = 0.45;                        // seconds to move from one pose to the next

  function mount(canvas, state = {}) {
    const view = state.wide ? { x: 0, y: 0, w: W, h: H } : VIEW;
    canvas.width = view.w; canvas.height = view.h;
    const ctx = canvas.getContext("2d"), img = ctx.createImageData(W, H);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let pose = state.pose || "idle", from = null, since = 0, shown = null, raf = 0, last = 0, clock = 0;
    const gait = { dist: 0, speed: 0 };      // how far she has ridden, and how fast, in px
    const start = performance.now();
    const at = (t) => {
      if (t < clock) from = null;            // the clock was restarted
      else gait.dist += Math.min(t - clock, 0.25) * gait.speed;
      clock = t;
      const target = POSES[pose](t, gait);
      const w = from ? ease(clamp((t - since) / BLEND, 0, 1)) : 1;
      if (w >= 1) from = null;
      shown = from ? mix(from, target, w) : target;
      frame(ctx, img, t, shown, shown.talking && !reduce, gait, view);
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
