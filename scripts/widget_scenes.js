// Stills of Bernie's world for the iPhone widget, drawn with the same code as scene.html.
// For today's mood, season, gear and medals (from site/data.json) it writes, for every
// action and time of day, a wide scene and a square crop around Bernie and Coach K.O:
//   site/widget/world-<time>-<action>.png      768x336
//   site/widget/world-sq-<time>-<action>.png   336x336
// Also site/widget/coach-talk.png, Coach K.O talking, 248x280.
// Run after `python -m bisonman.build`, with TZ set to the plan's time zone.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "..", "site");
const OUT = path.join(SITE, "widget");
const ACTIONS = ["swim", "ride", "hammer", "brick", "jog", "sprint", "strength", "rest", "recover", "race"];
const TIMES = ["day", "dusk", "night"];
const SCALE = 3, SQUARE_X = 28;   // the square starts 28 px into the 256 px scene: Coach K.O on the left, Bernie on the right

(async () => {
  const data = JSON.parse(fs.readFileSync(path.join(SITE, "data.json"), "utf8"));
  const a = data.avatar || {};
  const mood = a.mood || "ready", gear = a.gear || [], medals = a.medals || 0;
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ timezoneId: process.env.TZ || "America/Vancouver" });
  await page.setContent("<canvas id=c></canvas>");
  for (const f of ["bison.js", "cheetah.js", "scene.js"]) await page.addScriptTag({ content: fs.readFileSync(path.join(SITE, f), "utf8") });
  const season = await page.evaluate(() => Scene.seasonFor(new Date()));
  for (const time of TIMES) for (const action of ACTIONS) {
    const [wide, square] = await page.evaluate(async ([season, time, action, mood, gear, medals, k, sx]) => {
      const c = document.getElementById("c");
      const s = Scene.start(c, { season, time, medals, bison: { mood, action, gear } });
      await new Promise((r) => setTimeout(r, 1200));   // let him settle into the pose
      s.stop();
      const out = (x, w) => {
        const big = document.createElement("canvas");
        big.width = w * k; big.height = c.height * k;
        const g = big.getContext("2d");
        g.imageSmoothingEnabled = false;
        g.drawImage(c, x, 0, w, c.height, 0, 0, big.width, big.height);
        return big.toDataURL("image/png").split(",")[1];
      };
      return [out(0, c.width), out(sx, c.height)];
    }, [season, time, action, mood, gear, medals, SCALE, SQUARE_X]);
    fs.writeFileSync(path.join(OUT, `world-${time}-${action}.png`), Buffer.from(wide, "base64"));
    fs.writeFileSync(path.join(OUT, `world-sq-${time}-${action}.png`), Buffer.from(square, "base64"));
  }
  // Coach K.O on her own (talking), for the widget's note. Skipped if cheetah.js is missing.
  let coach = false;
  if (fs.existsSync(path.join(SITE, "cheetah.js"))) {
    await page.addScriptTag({ content: fs.readFileSync(path.join(SITE, "cheetah.js"), "utf8") });
    const png = await page.evaluate(async (k) => {
      const c = document.createElement("canvas");
      const m = Cheetah.mount(c, { pose: "talk" });
      m.stop(); m.frame(1.2, { pose: "talk" });
      const big = document.createElement("canvas");
      big.width = c.width * k; big.height = c.height * k;
      const g = big.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.drawImage(c, 0, 0, big.width, big.height);
      return big.toDataURL("image/png").split(",")[1];
    }, 4);
    fs.writeFileSync(path.join(OUT, "coach-talk.png"), Buffer.from(png, "base64"));
    coach = true;
  }
  await browser.close();
  // Tell the widget the scenes exist (until then it shows the plain Bernie stills).
  const feedPath = path.join(SITE, "widget.json");
  if (fs.existsSync(feedPath)) {
    const feed = JSON.parse(fs.readFileSync(feedPath, "utf8"));
    feed.scenes = { season, mood, actions: ACTIONS, times: TIMES, coach };
    fs.writeFileSync(feedPath, JSON.stringify(feed, null, 1) + "\n");
  }
  console.log(`widget scenes: ${season}, ${mood}, ${TIMES.length * ACTIONS.length * 2} images`);
})().catch((e) => { console.error(e); process.exit(1); });
