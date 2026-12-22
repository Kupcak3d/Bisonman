"""Turn the static plan plus what actually happened into an adjusted plan.

Each change records its reason so the dashboard can show why a session moved.
"""
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from .plan import fmt_time, parse_time, retitle, session_sports, week_bounds
from .targets import race_run_pace

SPORT_GROUPS = {
    "run": {"Run", "TrailRun", "VirtualRun"},
    "bike": {"Ride", "VirtualRide", "MountainBikeRide", "GravelRide", "EBikeRide"},
    "swim": {"Swim"},
    "strength": {"WeightTraining", "Workout", "Crossfit", "Yoga", "Pilates"},
}
INDOOR_BIKE = {"VirtualRide"}
LOW_READINESS = 40
RHR_ELEVATED = 5             # bpm over the 7-day baseline
HRV_DROP = 0.85              # last-night HRV below 85% of the 7-day baseline
SLEEP_POOR = 50              # Garmin sleep score
ACWR_HIGH, ACWR_CAUTION = 1.5, 1.3
LOAD_TRIM = 0.8

# Race projection
RIEGEL = 1.06                # 5 km -> half marathon
OFF_BIKE = 1.07              # a 70.3 run is ~7% slower than an open half
SWIM_RACE_OFFSET = 6         # s/100 m slower than CSS over 1.9 km
RACE_POWER = 0.775           # share of FTP on race day (75-80%)


def group_of(a):
    return next((g for g, sports in SPORT_GROUPS.items() if a["sport"] in sports), None)


# ---------- session status ----------

def match_status(sessions, activities, today):
    by_day = defaultdict(list)
    for a in activities:
        by_day[a["date"]].append(a)
    for s in sessions:
        sports = session_sports(s) or (["strength"] if s["sport"] == "strength" else [])
        acts = [a for a in by_day.get(s["date"], []) if group_of(a) in sports or a["sport"] == "Multisport"]
        s["activities"] = [a["id"] for a in acts]
        d = s["date"]
        if s["kind"] == "rest":
            s["status"] = "rest"
        elif s.get("completed") or acts:
            s["status"] = "done"
            if acts and not s.get("completed"):
                compare(s, acts)
        elif d < today.isoformat():
            s["status"] = "missed" if activities else "no_data"
        elif d == today.isoformat():
            s["status"] = "today"
        else:
            s["status"] = "upcoming"
        s.setdefault("notes", [])
    return by_day


SHORT, OVER = 0.8, 1.25         # done time vs planned time
MIN_PLANNED_MIN = 20


def compare(s, acts):
    """Actual time (and run km) against the plan: flags `short` or `over` (km for runs, time otherwise)."""
    s["actual_min"] = round(sum(a["moving_s"] for a in acts) / 60)
    if s["sport"] == "run":
        s["actual_km"] = round(sum(a["distance_km"] for a in acts if group_of(a) == "run"), 1)
    if s["minutes"] < MIN_PLANNED_MIN or s["kind"] == "test":
        return
    # Runs are planned in km, so judge them on distance; everything else on time.
    ratio = s["actual_km"] / s["run_km"] if s["sport"] == "run" and s["run_km"] else s["actual_min"] / s["minutes"]
    if ratio < SHORT:
        s["fit"] = "short"
    elif ratio > OVER:
        s["fit"] = "over"


def unplanned(sessions, activities):
    """Workouts that matched no session (a run on a swim-only day, an extra ride)."""
    used = {i for s in sessions for i in s.get("activities", [])}
    first = sessions[0]["date"] if sessions else ""
    return [a for a in activities if a["id"] not in used and a["date"] >= first
            and group_of(a) in ("swim", "bike", "run", "strength")]


def compliance(sessions, activities, week, today):
    """Sessions due, done, short, over and missed, by sport, for one week (or all weeks with week=None)."""
    out = {}
    for sp in ("swim", "bike", "run", "strength"):
        mine = [s for s in sessions if (week is None or s["week"] == week) and s["date"] <= today.isoformat()
                and s["kind"] != "rest" and (s["sport"] == sp or (s["sport"] in ("brick", "race") and sp in session_sports(s)))]
        due = [s for s in mine if s["date"] < today.isoformat() or s["status"] == "done"]
        out[sp] = {"due": len(due), "done": sum(s["status"] == "done" for s in due),
                   "missed": sum(s["status"] == "missed" for s in due),
                   "short": sum(s.get("fit") == "short" for s in due), "over": sum(s.get("fit") == "over" for s in due)}
    return out


# ---------- readiness ----------

def readiness_flags(wellness, today, days=14):
    """Per-day low-recovery flag with the reasons behind it."""
    out = []
    for i in range(days - 1, -1, -1):
        d = today - timedelta(days=i)
        w = wellness.get(d.isoformat())
        if not w:
            continue
        reasons = []
        if w.get("readiness") is not None and w["readiness"] < LOW_READINESS:
            reasons.append(f"training readiness {w['readiness']}")
        if (w.get("hrv_status") or "").upper() in {"LOW", "POOR"}:
            reasons.append(f"HRV status {w['hrv_status'].lower()}")
        base = [wellness[x]["resting_hr"] for x in
                ((d - timedelta(days=k)).isoformat() for k in range(1, 8))
                if x in wellness and wellness[x].get("resting_hr")]
        if w.get("resting_hr") and len(base) >= 4 and w["resting_hr"] >= sum(base) / len(base) + RHR_ELEVATED:
            reasons.append(f"resting HR {w['resting_hr']} (baseline {round(sum(base) / len(base))})")
        hrv_base = [wellness[x]["hrv"] for x in
                    ((d - timedelta(days=k)).isoformat() for k in range(1, 8))
                    if x in wellness and wellness[x].get("hrv")]
        if w.get("hrv") and len(hrv_base) >= 4 and w["hrv"] < HRV_DROP * sum(hrv_base) / len(hrv_base):
            reasons.append(f"HRV {w['hrv']} ms (baseline {round(sum(hrv_base) / len(hrv_base))})")
        if w.get("sleep_score") is not None and w["sleep_score"] < SLEEP_POOR:
            reasons.append(f"sleep score {w['sleep_score']}")
        out.append({"date": d.isoformat(), "low": bool(reasons), "reasons": reasons})
    return out


EASY_SWAP = {
    "run": lambda s: (f"Easy run {min(s['run_km'] or 8, 8)} km @ {{run:easy}}", min(s["run_km"] or 8, 8)),
    "bike": lambda s: ("Easy ride 60 min @ {ftp:55-65}", 0),
    "swim": lambda s: ("Easy swim 2000 with drills", 0),
}


def apply_readiness(sessions, flags, today, changes, alerts):
    by_date = {f["date"]: f for f in flags}
    t, y = by_date.get(today.isoformat()), by_date.get((today - timedelta(days=1)).isoformat())
    if not t or not t["low"]:
        return
    window = {(today + timedelta(days=i)).isoformat() for i in range(3)}
    nxt = next((s for s in sessions if s["date"] in window and (s["hard"] or s.get("coach_eased"))
                and s["sport"] in EASY_SWAP and s["status"] in ("today", "upcoming")), None)
    if nxt and nxt.get("coach_eased"):
        nxt = None  # the coach already eased the next hard session; don't take the one after it too
    if y and y["low"]:
        alerts.append({"level": "serious", "text": "Two low-recovery days in a row: " + "; ".join(t["reasons"])})
        if nxt:
            title, km = EASY_SWAP[nxt["sport"]](nxt)
            nxt.setdefault("original_title", nxt["title"])
            nxt["title"], nxt["run_km"] = title, km
            nxt["kind"], nxt["hard"], nxt["adjusted"] = "easy", False, True
            if nxt["sport"] == "bike":
                nxt["minutes"] = 60
            note = "Swapped to easy: two low-recovery days running"
            if "test" in nxt["original_title"].lower():
                note += ". Do the test in a few days, once recovery is back."
            nxt["notes"].append(note)
            changes.append({"date": nxt["date"], "session": nxt["original_title"],
                            "change": f"Swapped for an easy {nxt['sport']}",
                            "reason": "Low recovery two days running: " + "; ".join(t["reasons"])})
    else:
        alerts.append({"level": "warning", "text": "Low recovery today: " + "; ".join(t["reasons"])})
        if nxt:
            nxt["notes"].append("Recovery is low today. Hold the bottom of every target and cut the last rep if HR drifts.")


# ---------- load ----------

def apply_load(sessions, load_rows, today, history_days, changes, alerts):
    if not load_rows or history_days < 21:
        return
    acwr = load_rows[-1].get("acwr")
    if acwr is None:
        return
    if acwr > ACWR_HIGH:
        alerts.append({"level": "serious", "text": f"Load spike: acute:chronic ratio {acwr} (keep under {ACWR_CAUTION})."})
        end = (today + timedelta(days=7)).isoformat()
        for s in sessions:
            if s["kind"] != "long" or not today.isoformat() < s["date"] <= end:
                continue
            trim = LOAD_TRIM / s.get("coach_cut", 1)  # what the coach already cut counts
            if trim >= 1:
                continue
            if s["sport"] == "run":
                new = round(s["run_km"] * trim)
                change = f"Long run {s['run_km']} → {new} km"
                s["title"] = retitle(s["title"], {"run_km": (s["run_km"], new)})
                s["minutes"] = round(s["minutes"] * new / s["run_km"])
                s["run_km"] = new
            elif s["sport"] == "bike":
                new = int(5 * round(s["minutes"] * trim / 5))
                change = f"Long ride {fmt_time(s['minutes'] * 60)[:-3]} → {fmt_time(new * 60)[:-3]}"
                s["title"] = retitle(s["title"], {"minutes": (s["minutes"], new)})
                s["minutes"] = new
            else:
                continue
            s["notes"].append(f"{change} (load spike)")
            s["adjusted"] = True
            changes.append({"date": s["date"], "session": s["title"], "change": change,
                            "reason": f"Acute:chronic load ratio {acwr} is above {ACWR_HIGH}"})
    elif acwr > ACWR_CAUTION:
        alerts.append({"level": "warning", "text": f"Load is climbing fast (acute:chronic {acwr}). Keep easy days truly easy."})


# ---------- easy pace, missed sessions, volume ----------

def check_easy_pace(sessions, by_day, alerts, z):
    easy = z["run"].get("easy")
    paces = []
    for s in sessions:
        if s["sport"] == "run" and s["kind"] in ("long", "easy") and s["status"] == "done":
            runs = [a for a in by_day[s["date"]] if a["sport"] in SPORT_GROUPS["run"] and a["distance_km"] >= 3]
            if runs:
                p = sum(a["moving_s"] for a in runs) / sum(a["distance_km"] for a in runs)
                s["actual_pace"] = fmt_time(p)
                paces.append(p)
    recent = paces[-3:]
    if easy and len(recent) == 3 and sum(recent) / 3 < easy[0] - 10:
        alerts.append({"level": "warning", "text": f"Easy runs are averaging {fmt_time(sum(recent) / 3)}/km. "
                       f"Slow to {fmt_time(easy[0])}–{fmt_time(easy[1])}/km: the run gets faster from volume you can recover from."})


def check_missed(sessions, today, alerts):
    for s in sessions:
        if s["status"] == "missed" and s["hard"] and (today - date.fromisoformat(s["date"])).days <= 3:
            alerts.append({"level": "warning", "text": f"Missed {s['sport']}: {s['title']} ({s['date']}). Don't stack it onto the next "
                           "hard day; carry on with the plan as written."})


def weekly_volume(plan, sessions, activities, today, alerts):
    rows = []
    for wk, mon, sun in week_bounds(plan):
        lo, hi = mon.isoformat(), sun.isoformat()
        mine = [s for s in sessions if s["week"] == wk]
        acts = [a for a in activities if lo <= a["date"] <= hi]
        planned = defaultdict(float)
        for s in mine:
            sports = session_sports(s)
            for sp in sports:
                planned[sp] += s["minutes"] / 60 / len(sports)
        actual = defaultdict(float)
        for a in acts:
            g = group_of(a)
            if g in ("swim", "bike", "run"):
                actual[g] += a["moving_s"] / 3600
        row = {"week": wk, "start": lo, "complete": sun < today,
               "planned_km": round(sum(s["run_km"] for s in mine), 1),
               "actual_km": round(sum(a["distance_km"] for a in acts if group_of(a) == "run"), 1) if mon <= today else None,
               "planned_h": {k: round(planned[k], 2) for k in ("swim", "bike", "run")},
               "actual_h": {k: round(actual[k], 2) for k in ("swim", "bike", "run")} if mon <= today else None}
        rows.append(row)
    done = [r for r in rows if r["complete"]]
    if done and activities:
        last = done[-1]
        ratio = last["actual_km"] / last["planned_km"] if last["planned_km"] else 1
        if ratio < 0.8:
            alerts.append({"level": "warning", "text": f"Week {last['week']} ran {last['actual_km']} of {last['planned_km']} km. "
                           "Don't add the missing km to this week; resume the planned ramp."})
        elif ratio > 1.15:
            alerts.append({"level": "warning", "text": f"Week {last['week']} ran {last['actual_km']} km vs {last['planned_km']} planned. "
                           "Extra km raise injury risk more than they help."})
    return rows


# ---------- race projection ----------

def leg(plan, key):
    return next(l for l in plan["race"]["legs"] if l["key"] == key)


def project_swim(plan, z, activities, today):
    if z["css"]:
        pace = z["css"] + SWIM_RACE_OFFSET
        return pace * 19, f"CSS {fmt_time(z['css'])}/100 m + {SWIM_RACE_OFFSET} s for 1.9 km"
    since = (today - timedelta(days=42)).isoformat()
    swims = [a for a in activities if a["sport"] == "Swim" and a["date"] >= since and a["distance_km"] >= 1.0]
    if len(swims) >= 2:
        pace = median(a["moving_s"] / (a["distance_km"] * 10) for a in swims[-3:])
        return pace * 19, f"recent swims, {fmt_time(pace)}/100 m"
    return parse_time(leg(plan, "swim")["target"]), "no swim test yet, using target"


def project_bike(plan, z, activities, today):
    """Speed of recent long outdoor rides, scaled to race power (speed ~ power^(1/3))."""
    since = (today - timedelta(days=42)).isoformat()
    rides = [a for a in activities if a["sport"] in SPORT_GROUPS["bike"] - INDOOR_BIKE and a["date"] >= since
             and a["moving_s"] >= 90 * 60 and a["distance_km"] >= 30]
    if not rides:
        return parse_time(leg(plan, "bike")["target"]), "no long outdoor rides in 6 weeks, using target"
    speeds = []
    for a in rides[-3:]:
        v = a["distance_km"] / (a["moving_s"] / 3600)
        if z["ftp"] and a.get("avg_power"):
            v *= (RACE_POWER * z["ftp"] / a["avg_power"]) ** (1 / 3)
        speeds.append(v)
    v = median(speeds)
    scaled = z["ftp"] and any(a.get("avg_power") for a in rides[-3:])
    return 90 / v * 3600, f"long rides, {v:.1f} km/h" + (f" at {round(RACE_POWER * z['ftp'])} W" if scaled else "")


def project_run(plan, tests):
    t = tests.get("run_5k")
    if t and t["source"] != "guess":
        half = parse_time(t["value"]) * (21.1 / 5) ** RIEGEL * OFF_BIKE
        return half, f"5 km {t['value']} ({t['date']}), +{round((OFF_BIKE - 1) * 100)}% off the bike"
    return race_run_pace(plan) * 21.1, "no 5 km test yet, using target"


def projection(plan, z, tests, activities, today):
    est = {
        "swim": project_swim(plan, z, activities, today),
        "t1": (parse_time(leg(plan, "t1")["target"]), "target"),
        "bike": project_bike(plan, z, activities, today),
        "t2": (parse_time(leg(plan, "t2")["target"]), "target"),
        "run": project_run(plan, tests),
    }
    rows = []
    for l in plan["race"]["legs"]:
        secs, basis = est[l["key"]]
        target = parse_time(l["target"])
        rows.append({**l, "estimate_s": round(secs), "estimate": fmt_time(secs), "basis": basis,
                     "delta_s": round(secs - target)})
    total = sum(r["estimate_s"] for r in rows)
    target = parse_time(plan["race"]["target"])
    run = next(r for r in rows if r["key"] == "run")
    return {"total": fmt_time(total), "total_s": total, "target": plan["race"]["target"], "delta_s": total - target,
            "run_pace": fmt_time(run["estimate_s"] / 21.1), "legs": rows}


# ---------- entry point ----------

def adapt(plan, sessions, activities, wellness, tests, z, load_rows, today):
    changes, alerts = [], []
    by_day = match_status(sessions, activities, today)
    flags = readiness_flags(wellness, today)
    apply_readiness(sessions, flags, today, changes, alerts)
    days = (today - date.fromisoformat(min(a["date"] for a in activities))).days if activities else 0
    apply_load(sessions, load_rows, today, days, changes, alerts)
    check_easy_pace(sessions, by_day, alerts, z)
    check_missed(sessions, today, alerts)
    weeks = weekly_volume(plan, sessions, activities, today, alerts)
    extra = unplanned(sessions, activities)
    for w in weeks:
        if w["start"] <= today.isoformat():
            w["compliance"] = compliance(sessions, activities, w["week"], today)
            w["extra"] = [{"date": a["date"], "sport": group_of(a), "name": a.get("name") or "",
                           "minutes": round(a["moving_s"] / 60)} for a in extra
                          if w["start"] <= a["date"] <= (date.fromisoformat(w["start"]) + timedelta(days=6)).isoformat()]
    return {
        "compliance": compliance(sessions, activities, None, today),
        "sessions": sessions, "changes": changes, "alerts": alerts, "readiness": flags, "weeks": weeks,
        "projection": projection(plan, z, tests, activities, today),
    }
