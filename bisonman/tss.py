"""Training Stress Score per workout and per planned session.

TSS = hours x IF^2 x 100, where IF (intensity factor) is effort relative to threshold,
so an hour flat out at threshold scores 100. Each sport uses the best signal it has:

  bike  power: IF = normalized power / FTP (average power x 1.05 if there's no NP)
  run   pace:  IF = threshold pace / pace, threshold = 5 km pace + 12 s/km
  swim  pace:  IF = CSS / pace per 100 m, and IF^3 (water resistance rises steeply)
  any   heart rate when the above is missing: IF = heart-rate reserve / 0.85
  else  a flat rate per hour by sport

Pace-based run TSS reads hills as easy and the run IF is capped, so treat it as a
guide. Indoor rides without power and pool swims without a CSS test fall back to HR.
"""
from .adapt import group_of
from .plan import parse_time

THRESHOLD_HRR = 0.85         # heart-rate reserve at threshold
RUN_THRESHOLD_OFFSET = 12    # s/km slower than 5 km pace
IF_CAP = 1.2
NO_DATA_PER_HOUR = {"run": 60, "bike": 50, "swim": 55, "strength": 30}
WALK_PER_HOUR = 15

# Planned sessions: intensity factor by kind (run legs of bricks are near race pace).
PLANNED_IF = {"easy": 0.68, "long": 0.72, "open_water": 0.75, "brick": 0.80, "rehearsal": 0.80,
              "race": 0.82, "tempo": 0.82, "intervals": 0.85, "test": 0.92, "strength": 0.55, "rest": 0}


def thresholds(tests, z):
    """What the TSS formulas need, from real tests only (not the starting guesses)."""
    real = {k: t for k, t in tests.items() if t.get("source") != "guess"}
    run = parse_time(real["run_5k"]["value"]) / 5 + RUN_THRESHOLD_OFFSET if "run_5k" in real else None
    return {"run_pace": run, "ftp": z["ftp"] if "ftp" in real else None, "css": z["css"] if "css" in real else None}


def activity_tss(a, th, max_hr, rest_hr):
    """(tss, method) for one activity."""
    hours = (a.get("moving_s") or 0) / 3600
    if hours <= 0:
        return 0.0, "none"
    g = group_of(a)
    if g == "bike" and th["ftp"] and (a.get("norm_power") or a.get("avg_power")):
        np_ = a.get("norm_power") or a["avg_power"] * 1.05
        return hours * min(IF_CAP, np_ / th["ftp"]) ** 2 * 100, "power"
    if g == "run" and th["run_pace"] and a.get("distance_km", 0) >= 1 and a["sport"] != "VirtualRun":
        pace = a["moving_s"] / a["distance_km"]
        return hours * min(IF_CAP, th["run_pace"] / pace) ** 2 * 100, "pace"
    if g == "swim" and th["css"] and a.get("distance_km", 0) >= 0.4:
        pace = a["moving_s"] / (a["distance_km"] * 10)
        return hours * min(IF_CAP, th["css"] / pace) ** 3 * 100, "pace"
    if a.get("avg_hr") and max_hr > rest_hr:
        hrr = max(0.0, (a["avg_hr"] - rest_hr) / (max_hr - rest_hr))
        return hours * min(IF_CAP, hrr / THRESHOLD_HRR) ** 2 * 100, "heart rate"
    if a["sport"] == "Walk":
        return hours * WALK_PER_HOUR, "duration"
    return hours * NO_DATA_PER_HOUR.get(g, 40), "duration"


def daily_tss(activities, th, max_hr, rest_hr):
    """{date: tss}, and tags each activity with its tss and method."""
    by_day = {}
    for a in activities:
        tss, method = activity_tss(a, th, max_hr, rest_hr)
        a["tss"], a["tss_method"] = round(tss), method
        by_day[a["date"]] = by_day.get(a["date"], 0.0) + tss
    return by_day


def planned_tss(s):
    return s["minutes"] / 60 * PLANNED_IF.get(s["kind"], 0.7) ** 2 * 100

