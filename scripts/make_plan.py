"""Generate plan/plan.json for the 70.3 from the week table below.

    python scripts/make_plan.py

plan.json is what the dashboard reads, and you can edit it by hand (swaps, done,
tests, addons). Rerunning this script overwrites the weeks and keeps the hand-edited
lists at the top, so change sessions here if you want to regenerate.

Targets in titles are tokens that the build fills in from your latest tests:
  {run:easy} {run:tempo} {run:threshold} {run:vo2} {run:race}   -> pace per km
  {ftp:88-92}                                                   -> % FTP and watts
  {css:+3}                                                      -> swim pace per 100 m
"""
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIRST_MONDAY = date(2027, 1, 4)
EASY_MIN_PER_KM = 6.5

PHASES = [
    {"name": "Restart and test", "weeks": [1, 2, 3],
     "goal": "Two easy weeks to get the routine back, then FTP, 5 km and swim tests in week 3 (Jan 18–24) to set real targets."},
    {"name": "Base", "weeks": list(range(4, 11)),
     "goal": "Aerobic volume in all three, run frequency up to 4 a week. Week 7 is lighter; week 10 retests."},
    {"name": "Build", "weeks": list(range(11, 18)),
     "goal": "Threshold work on the bike and run, longer rides with race-pace blocks. Week 14 is lighter; week 17 retests."},
    {"name": "Race-specific", "weeks": list(range(18, 23)),
     "goal": "Race pace off the bike, open water from mid-May, full rehearsal Sat May 29. Run peaks at about 55 km."},
    {"name": "Taper", "weeks": [23, 24, 25],
     "goal": "Cut volume ~30% then ~50%, keep some intensity, race Sun Jun 27."},
]
LIGHT = (7, 14, 20)
OPEN_WATER_FROM = 19

# week: (long run km, Thu easy km, Fri easy km, Tue brick km, Sat brick km, Thu ride min,
#        long ride min, Wed run quality, Tue bike, Wed swim, Fri swim)
# Run quality / bike / swim entries are (title, km or minutes or metres).
# No bricks before week 8 (Feb 22).
W = {
    4: (9, 4, 4, 0, 0, 60, 105, ("Strides: 6 x 20 s fast inside an easy run", 6),
        ("3 x 10 min @ {ftp:88-92}, 4 min easy", 65), ("Technique + 6 x 100 @ {css:+3}, 15 s rest", 1800), ("Technique + 3 x 300 steady", 1800)),
    5: (10, 5, 4, 0, 0, 60, 120, ("Hills: 6 x 60 s uphill hard, jog down", 7),
        ("3 x 12 min @ {ftp:88-92}, 4 min easy", 75), ("8 x 100 @ {css:+3}, 15 s rest", 2000), ("Technique + 3 x 400 steady", 2200)),
    6: (11, 5, 5, 0, 0, 75, 135, ("Hills: 8 x 60 s uphill hard, jog down", 7),
        ("3 x 15 min @ {ftp:88-92}, 5 min easy", 80), ("10 x 100 @ {css:+3}, 15 s rest", 2400), ("Technique + 4 x 400 steady", 2500)),
    7: (9, 4, 4, 0, 0, 60, 105, ("Strides: 6 x 20 s fast inside an easy run", 6),
        ("Easy spin with 5 x 1 min high cadence", 60), ("Technique + 6 x 100 @ {css:+3}", 2000), ("Easy 2000 steady", 2000)),
    8: (12, 5, 5, 0, 2, 75, 150, ("3 x 8 min @ {run:tempo}, 2 min jog", 8),
        ("2 x 20 min @ {ftp:88-92}, 5 min easy", 85), ("8 x 150 @ {css:+3}, 15 s rest", 2600), ("Technique + 3 x 600 steady", 2700)),
    9: (13, 6, 5, 0, 3, 75, 165, ("3 x 10 min @ {run:tempo}, 2 min jog", 8),
        ("4 x 10 min @ {ftp:91-95}, 4 min easy", 90), ("8 x 200 @ {css:+3}, 20 s rest", 2800), ("Technique + 2 x 1000 steady", 2900)),
    11: (14, 6, 5, 0, 3, 75, 180, ("5 x 1 km @ {run:threshold}, 90 s jog", 9),
         ("3 x 15 min @ {ftp:91-95}, 5 min easy", 90), ("6 x 300 @ {css:+3}, 20 s rest", 3000), ("Technique + 1500 continuous", 3000)),
    12: (15, 6, 5, 2, 3, 90, 195, ("2 x 15 min @ {run:tempo}, 3 min jog", 9),
         ("4 x 8 min @ {ftp:95-100}, 4 min easy", 90), ("4 x 400 @ {css:+2}, 30 s rest", 3000), ("Technique + 3 x 800 steady", 3200)),
    13: (16, 7, 5, 2, 4, 90, 210, ("3 x 2 km @ {run:threshold}, 2 min jog", 10),
         ("5 x 5 min @ {ftp:106-110}, 5 min easy", 90), ("8 x 200 @ {css:+1}, 20 s rest", 3200), ("Technique + 2200 continuous", 3400)),
    14: (12, 5, 4, 2, 2, 60, 150, ("Strides: 8 x 20 s fast inside an easy run", 7),
         ("Easy spin with 6 x 1 min high cadence", 60), ("Technique + 8 x 100 @ {css:+2}", 2400), ("Easy 2200 steady", 2200)),
    15: (17, 7, 6, 2, 5, 90, 210, ("25 min @ {run:tempo}", 10),
         ("3 x 12 min @ {ftp:95-100}, 4 min easy", 95), ("5 x 400 @ {css:+2}, 30 s rest", 3300), ("Technique + 2 x 1200 steady", 3500)),
    16: (18, 7, 6, 3, 5, 90, 225, ("4 x 2 km @ {run:threshold}, 2 min jog", 11),
         ("2 x 20 min @ {ftp:95-100}, 5 min easy", 100), ("6 x 400 @ {css:+2}, 30 s rest", 3500), ("Technique + 2500 continuous", 3600)),
    18: (18, 8, 6, 3, 6, 75, 240, ("3 x 3 km @ {run:race}, 2 min jog", 12),
         ("3 x 20 min @ {ftp:80-85}, 5 min easy", 110), ("3 x 800 @ {css:+2}, 30 s rest", 3600), ("Technique + 3000 continuous", 3800)),
    19: (19, 8, 6, 3, 7, 75, 240, ("2 x 5 km @ {run:race}, 3 min jog", 12),
         ("2 x 30 min @ {ftp:80-85}, 5 min easy", 110), ("4 x 500 @ {css:+2}, 30 s rest", 3500), ("Open water: 2 x 15 min race effort, sighting every 6 strokes", 3000)),
    20: (14, 6, 5, 3, 4, 60, 180, ("Strides: 8 x 20 s fast inside an easy run", 8),
         ("Easy spin with 6 x 1 min high cadence", 75), ("Technique + 8 x 100 @ {css:+2}", 2600), ("Open water: 30 min easy, practise sighting and wetsuit exit", 2000)),
    22: (17, 7, 6, 3, 6, 75, 225, ("3 x 3 km @ {run:race}, 2 min jog", 12),
         ("2 x 30 min @ {ftp:80-85}, 5 min easy", 105), ("3 x 800 @ {css:+2}, 30 s rest", 3400), ("Open water: 1900 m at race effort", 2000)),
}


def s(day, sport, kind, title, minutes, run_km=0, swim_m=0):
    out = {"day": day, "sport": sport, "kind": kind, "title": title, "minutes": int(round(minutes))}
    if run_km:
        out["run_km"] = run_km
    if swim_m:
        out["swim_m"] = swim_m
    return out


def run_min(km, pace=EASY_MIN_PER_KM):
    return 5 * round(km * pace / 5)


def standard_week(wk):
    lr, thu, fri, tue_b, sat_b, thu_ride, ride, quality, bike, swim1, swim2 = W[wk]
    phase = next(p["name"] for p in PHASES if wk in p["weeks"])
    light = wk in LIGHT
    ow = wk >= OPEN_WATER_FROM
    thu_title = f"Endurance ride {thu_ride} min @ {{ftp:65-72}}" if phase == "Base" or light else f"Ride {thu_ride} min @ {{ftp:65-72}} with 3 x 15 min @ {{ftp:76-82}}"
    dur = f"{ride // 60}:{ride % 60:02d}"
    long_title = f"Long ride {dur} @ {{ftp:65-72}}"
    if phase == "Build" and not light:
        long_title += " with 2 x 30 min @ {ftp:75-80}"
    if phase == "Race-specific" and not light:
        long_title += ", middle 90 min @ {ftp:75-80}, race fuelling"
    sat_brick = "Run off the bike @ {run:race}" if phase in ("Build", "Race-specific") and not light else "Run off the bike @ {run:easy}"
    long_run = f"Long run {lr} km @ {{run:easy}}"
    if phase in ("Build", "Race-specific") and not light and lr >= 18:
        long_run = f"Long run {lr} km @ {{run:easy}}, last 3 km @ {{run:race}}"
    sessions = [
        s("mon", "strength", "strength", "Strength 40 min: single-leg squats, deadlifts, calf raises, core" if phase != "Race-specific" else "Mobility 30 min + optional easy swim 1500", 40 if phase != "Race-specific" else 30),
        s("tue", "bike", "intervals" if not light else "easy", bike[0], bike[1]),
        s("wed", "run", "intervals" if not light else "easy", quality[0], run_min(quality[1], 6.0), run_km=quality[1]),
        s("wed", "swim", "intervals" if not light else "easy", swim1[0], swim1[1] / 50, swim_m=swim1[1]),
        s("thu", "bike", "easy" if "inside" not in thu_title else "tempo", thu_title, thu_ride),
        s("thu", "run", "easy", f"Easy run {thu} km @ {{run:easy}}", run_min(thu), run_km=thu),
        s("fri", "swim", "open_water" if ow else "easy", swim2[0], swim2[1] / 50 if not ow else 45, swim_m=swim2[1] if not ow else min(swim2[1], 2000)),
        s("fri", "run", "easy", f"Easy run {fri} km @ {{run:easy}}", run_min(fri), run_km=fri),
        s("sat", "bike", "long", long_title, ride),
        s("sun", "run", "long", long_run, run_min(lr, 6.6), run_km=lr),
    ]
    if sat_b:
        sessions.insert(-1, s("sat", "run", "brick", f"{sat_brick}, {sat_b} km", run_min(sat_b, 6.2), run_km=sat_b))
    if tue_b:
        sessions.insert(2, s("tue", "run", "brick", f"Run off the bike {tue_b} km @ {{run:easy}}", run_min(tue_b), run_km=tue_b))
    return sessions


SWIM_GYM = "Swim strength 30 min: lat pulldowns, seated rows, straight-arm cable pulldowns, planks"
SPECIAL = {
    1: [  # back into the routine, all easy
        s("mon", "strength", "strength", "Strength 30 min: easy reintroduction, light loads", 30),
        s("tue", "bike", "easy", "Easy spin 45 min @ {ftp:55-65}", 45),
        s("wed", "run", "easy", "Easy run 4 km @ {run:easy}", 25, run_km=4),
        s("thu", "bike", "easy", "Easy ride 45 min @ {ftp:55-65}", 45),
        s("fri", "strength", "strength", SWIM_GYM, 30),
        s("fri", "run", "easy", "Easy run 4 km @ {run:easy}", 25, run_km=4),
        s("sat", "bike", "long", "Endurance ride 75 min @ {ftp:60-70}", 75),
        s("sun", "run", "long", "Long run 6 km @ {run:easy}", 40, run_km=6),
    ],
    2: [
        s("mon", "strength", "strength", "Strength 30 min: single-leg squats, deadlifts, calf raises, core. Light loads", 30),
        s("tue", "bike", "easy", "Easy ride 60 min @ {ftp:55-65} with 5 x 1 min high cadence", 60),
        s("wed", "run", "easy", "Easy run 5 km @ {run:easy} with 4 x 20 s strides", 35, run_km=5),
        s("thu", "bike", "easy", "Endurance ride 60 min @ {ftp:60-70}", 60),
        s("fri", "strength", "strength", SWIM_GYM, 30),
        s("fri", "run", "easy", "Easy run 4 km @ {run:easy}", 25, run_km=4),
        s("sat", "bike", "long", "Endurance ride 90 min @ {ftp:60-70}", 90),
        s("sun", "run", "long", "Long run 8 km @ {run:easy}", 55, run_km=8),
    ],
    3: [  # tests
        s("mon", "rest", "rest", "Rest. Fresh legs for tomorrow's FTP test.", 0),
        s("tue", "bike", "test", "FTP test: 20 min warm-up, 5 min hard, 10 min easy, 20 min all-out. FTP = 95% of the 20 min average", 75),
        s("wed", "swim", "easy", "Back in the water: easy 1800 with drills", 40, swim_m=1800),
        s("thu", "run", "test", "5 km test: 15 min warm-up with strides, 5 km flat all-out, 10 min cool-down", 50, run_km=9),
        s("fri", "swim", "test", "Swim CSS test: warm-up, 400 m all-out, 10 min easy, 200 m all-out", 45, swim_m=2000),
        s("sat", "bike", "long", "Endurance ride 90 min @ {ftp:60-70}", 90),
        s("sat", "strength", "strength", "Strength 30 min: core and calves, light loads", 30),
        s("sun", "run", "long", "Long run 9 km @ {run:easy}", 60, run_km=9),
    ],
}


def retest_week(lr, ride):
    return [
        s("mon", "strength", "strength", "Strength 30 min, lighter", 30),
        s("tue", "bike", "test", "FTP retest: same protocol as week 3", 75),
        s("tue", "run", "brick", "Run off the bike 2 km @ {run:easy}", 15, run_km=2),
        s("wed", "run", "test", "5 km retest: flat course, same warm-up as week 3", 50, run_km=10),
        s("thu", "swim", "test", "Swim CSS retest: 400 m and 200 m all-out", 45, swim_m=2400),
        s("thu", "bike", "easy", "Easy ride 60 min @ {ftp:55-65}", 60),
        s("fri", "run", "easy", "Easy run 6 km @ {run:easy}", 40, run_km=6),
        s("fri", "swim", "easy", "Technique swim 2200", 45, swim_m=2200),
        s("sat", "bike", "long", f"Endurance ride {ride // 60}:{ride % 60:02d} @ {{ftp:65-72}}", ride),
        s("sat", "run", "brick", "Run off the bike 3 km @ {run:easy}", 20, run_km=3),
        s("sun", "run", "long", f"Long run {lr} km @ {{run:easy}}", run_min(lr, 6.6), run_km=lr),
    ]


SPECIAL[10] = retest_week(12, 120)
SPECIAL[17] = retest_week(14, 150)

SPECIAL[21] = [  # rehearsal week
    s("mon", "strength", "strength", "Mobility 30 min", 30),
    s("tue", "bike", "intervals", "3 x 15 min @ {ftp:80-85}, 5 min easy", 90),
    s("tue", "run", "brick", "Run off the bike 4 km @ {run:race}", 25, run_km=4),
    s("wed", "run", "intervals", "3 x 2 km @ {run:threshold}, 2 min jog", 65, run_km=11),
    s("wed", "swim", "intervals", "4 x 400 @ {css:+2}, 30 s rest", 60, swim_m=3000),
    s("thu", "run", "easy", "Easy run 7 km @ {run:easy}", 45, run_km=7),
    s("thu", "swim", "open_water", "Open water 30 min easy in your race wetsuit", 30, swim_m=1500),
    s("fri", "rest", "rest", "Rest. Lay out race kit and nutrition for tomorrow.", 0),
    s("sat", "brick", "rehearsal", "Full rehearsal: open water 1900 m, 90 km @ {ftp:75-80}, run 12 km @ {run:race}. Race-morning routine, race kit, race fuelling.", 330, run_km=12, swim_m=1900),
    s("sun", "run", "easy", "Recovery run 5 km very easy, or a walk", 35, run_km=5),
]
SPECIAL[23] = [
    s("mon", "strength", "strength", "Mobility 30 min", 30),
    s("tue", "bike", "intervals", "2 x 20 min @ {ftp:80-85}, 5 min easy", 85),
    s("tue", "run", "brick", "Run off the bike 3 km @ {run:race}", 20, run_km=3),
    s("wed", "run", "intervals", "3 x 1.5 km @ {run:threshold}, 2 min jog", 60, run_km=9),
    s("wed", "swim", "intervals", "8 x 200 @ {css:+2}, 20 s rest", 55, swim_m=2800),
    s("thu", "bike", "easy", "Endurance ride 60 min @ {ftp:65-72}", 60),
    s("thu", "run", "easy", "Easy run 6 km @ {run:easy}", 40, run_km=6),
    s("fri", "swim", "open_water", "Open water 1500 m with 6 x 1 min race effort", 40, swim_m=1500),
    s("fri", "run", "easy", "Easy run 5 km @ {run:easy}", 35, run_km=5),
    s("sat", "bike", "long", "Ride 3 h @ {ftp:65-72} with 45 min @ {ftp:75-80}", 180),
    s("sat", "run", "brick", "Run off the bike 4 km @ {run:race}", 25, run_km=4),
    s("sun", "run", "long", "Long run 12 km @ {run:easy}", 80, run_km=12),
]
SPECIAL[24] = [
    s("mon", "rest", "rest", "Rest", 0),
    s("tue", "bike", "intervals", "4 x 8 min @ {ftp:80-85}, 4 min easy", 70),
    s("tue", "run", "brick", "Run off the bike 3 km @ {run:race}", 20, run_km=3),
    s("wed", "run", "intervals", "4 x 1 km @ {run:threshold}, 90 s jog", 55, run_km=9),
    s("wed", "swim", "intervals", "6 x 200 @ {css:+2}, 20 s rest", 45, swim_m=2400),
    s("thu", "bike", "easy", "Easy ride 60 min @ {ftp:60-70}", 60),
    s("fri", "swim", "open_water", "Open water 1200 m, a few race-start efforts", 35, swim_m=1200),
    s("fri", "run", "easy", "Easy run 6 km @ {run:easy}", 40, run_km=6),
    s("sat", "bike", "long", "Ride 2 h @ {ftp:65-72} with 3 x 10 min @ {ftp:75-80}", 120),
    s("sat", "run", "brick", "Run off the bike 3 km @ {run:race}", 20, run_km=3),
    s("sun", "run", "long", "Long run 10 km @ {run:easy}", 65, run_km=10),
]
SPECIAL[25] = [
    s("mon", "rest", "rest", "Rest", 0),
    s("tue", "bike", "intervals", "45 min with 3 x 3 min @ {ftp:80-85}", 45),
    s("tue", "run", "brick", "Run off the bike 2 km @ {run:race}", 15, run_km=2),
    s("wed", "run", "easy", "Easy run 6 km with 4 x 20 s strides", 40, run_km=6),
    s("wed", "swim", "easy", "Swim 1500 with 4 x 100 @ {css:+2}", 35, swim_m=1500),
    s("thu", "rest", "rest", "Travel day. Rest, hydrate.", 0),
    s("fri", "swim", "open_water", "Open water 15 min on the course", 15, swim_m=700),
    s("fri", "run", "easy", "Shakeout run 3 km with strides", 20, run_km=3),
    s("sat", "bike", "easy", "Bike check: 20 min with 3 x 1 min @ {ftp:80-85}. Rack the bike.", 20),
    s("sun", "race", "race", "Race day: 1.9 km swim, 90 km bike @ {ftp:75-80}, 21.1 km run @ {run:race}", 359, run_km=21.1, swim_m=1900),
]


def main():
    path = ROOT / "plan" / "plan.json"
    old = json.loads(path.read_text()) if path.exists() else {}
    weeks = []
    for wk in range(1, 26):
        sessions = SPECIAL.get(wk) or standard_week(wk)
        weeks.append({"week": wk, "monday": (FIRST_MONDAY + timedelta(weeks=wk - 1)).isoformat(), "sessions": sessions})
    plan = {
        "name": "Ironman 70.3 Training Plan",
        "source": old.get("source", ""),
        "timezone": "America/Vancouver",
        "swaps": old.get("swaps", []),
        "done": old.get("done", []),
        "addons": old.get("addons", []),
        "tests": old.get("tests", []),
        "pauses": old.get("pauses", []),
        "edits": old.get("edits", {}),
        "race": old.get("race") or {
            "name": "Ironman 70.3",
            "date": "2027-06-27",
            "start": "2027-06-27T06:30:00-07:00",
            "target": "5:59:00",
            "legs": [
                {"key": "swim", "name": "Swim", "distance": "1.9 km", "target": "40:00", "note": "2:06/100 m"},
                {"key": "t1", "name": "T1", "distance": "", "target": "5:00"},
                {"key": "bike", "name": "Bike", "distance": "90 km", "target": "3:00:00", "note": "75–80% FTP, climbs capped at 85%"},
                {"key": "t2", "name": "T2", "distance": "", "target": "3:00"},
                {"key": "run", "name": "Run", "distance": "21.1 km", "target": "2:11:00", "note": "6:12/km"},
            ],
        },
        "athlete": old.get("athlete") or {
            "races_completed": 11,
            "max_hr": 190,
            "resting_hr": 55,
            "guesses": {"run_5k": "25:00", "ftp": None, "css": None,
                        "note": "First guesses from the Hyrox intervals until the week 3 tests are logged."},
        },
        "phases": PHASES,
        "weeks": weeks,
    }
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(plan, indent=1, ensure_ascii=False) + "\n")
    for w in weeks:
        mins = sum(x["minutes"] for x in w["sessions"])
        km = sum(x.get("run_km", 0) for x in w["sessions"])
        print(f"week {w['week']:2d} {w['monday']}  {mins / 60:5.1f} h  run {km:5.1f} km")


if __name__ == "__main__":
    main()
