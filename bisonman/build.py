"""Sync data sources, adapt the plan, and write site/data.json.

    python -m bisonman.build            # sync + build
    python -m bisonman.build --offline  # rebuild from cached data only
"""
import argparse
import json
import os
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from . import coach, garmin, logs, nutrition, strava, targets, vo2
from .adapt import adapt, readiness_flags
from .avatar import avatar, readiness_score
from .load import forecast, series
from .tss import daily_tss, planned_tss, thresholds
from .plan import ROOT, expand_sessions, load_plan

DATA = ROOT / "data"


def read_json(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1, sort_keys=True) + "\n")


def with_readiness(well, since):
    """Wellness rows from `since` on, with a 0-100 readiness score filled in.

    Garmin's Personal API has no Training Readiness, so `readiness` is always empty.
    Fill it from HRV, resting HR, sleep score and Body Battery (the same score the
    avatar uses). Only the published copy gets it; plan adaptation keeps its own
    HRV/RHR/sleep rules.
    """
    rows = []
    for d in sorted(well):
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) or d < since.isoformat():
            continue  # skips junk keys such as "None" left in older caches
        row = dict(well[d])
        if row.get("readiness") is None:
            score, _ = readiness_score(well, date.fromisoformat(d))
            row["readiness"] = None if score is None else round(score)
        rows.append(row)
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--today", help="override today's date (YYYY-MM-DD) for testing")
    args = ap.parse_args(argv)

    plan = load_plan()
    tz = ZoneInfo(plan["timezone"])
    today = date.fromisoformat(args.today) if args.today else datetime.now(tz).date()
    sessions = expand_sessions(plan)
    plan_start = date.fromisoformat(sessions[0]["date"])
    history_start = plan_start - timedelta(days=60)

    acts = read_json(DATA / "activities.json", {})
    well = read_json(DATA / "wellness.json", {})
    test_logs = read_json(DATA / "test_logs.json", [])
    vo2_logs = read_json(DATA / "vo2max_logs.json", [])
    coach_store = read_json(DATA / "coach.json", {})
    coach_answers = read_json(DATA / "coach_answers.json", [])
    food = read_json(DATA / "nutrition.json", {})
    if not args.offline:
        use_strava = bool(os.environ.get("STRAVA_REFRESH_TOKEN"))
        if use_strava:
            acts = {k: a for k, a in acts.items() if a.get("source") == "strava"}
            acts = strava.sync(acts, history_start.isoformat())
        try:
            with garmin.client_session() as client:
                if client:
                    well = garmin.sync(client, well, today)
                    if not use_strava:
                        # Garmin is the activity source unless Strava is configured.
                        acts = {k: a for k, a in acts.items() if a.get("source") == "garmin"}
                        acts = garmin.sync_activities(client, acts, history_start, today)
        except Exception as e:
            print(f"garmin: sync failed, keeping cached data: {e}")
        test_logs = logs.fetch_tests() or test_logs
        vo2_logs = logs.fetch_vo2max() or vo2_logs
        fresh = logs.fetch_coach()
        coach_answers = coach_answers if fresh is None else fresh
        write_json(DATA / "coach_answers.json", coach_answers)
        write_json(DATA / "activities.json", acts)
        write_json(DATA / "wellness.json", well)
        write_json(DATA / "test_logs.json", test_logs)
        write_json(DATA / "vo2max_logs.json", vo2_logs)

    activities = without_duplicates(sorted(acts.values(), key=lambda a: a["start"]))
    athlete = plan["athlete"]
    rest_hrs = [w["resting_hr"] for w in well.values() if w.get("resting_hr")]
    rest_hr = round(sum(rest_hrs[-14:]) / len(rest_hrs[-14:])) if rest_hrs else athlete["resting_hr"]
    tests = targets.latest_tests(plan, test_logs)
    z = targets.zones(plan, tests)
    th = thresholds(tests, z)
    tss_by_day = daily_tss(activities, th, athlete["max_hr"], rest_hr)
    load_rows = series(tss_by_day, history_start, today)
    # The coach's changes go first so the safety rules in adapt() have the last word.
    hold = coach.hold_reason(load_rows, readiness_flags(well, today), today)
    coach_block = coach.apply_reviews(sessions, coach_store, coach.answers(coach_store, coach_answers), today, hold,
                                      plan.get("pauses", []))
    result = adapt(plan, sessions, activities, well, tests, z, load_rows, today)
    result["changes"] = coach.pause_rows(plan.get("pauses", []), today) + coach.plan_changes(coach_block, today) + result["changes"]
    load_plan_rows = plan_load(result, activities, load_rows, today)
    for s in result["sessions"]:
        for k in ("title", "original_title"):
            if s.get(k):
                s[k] = targets.render(s[k], z)
        fuel = nutrition.session_fuel(s)
        if fuel:
            s["fuel"] = fuel
    history_days = (today - date.fromisoformat(activities[0]["date"])).days if activities else 0
    recent = [a for a in activities if a["date"] >= (today - timedelta(days=21)).isoformat()]
    out = {
        "generated_at": datetime.now(tz).isoformat(timespec="minutes"),
        "today": today.isoformat(),
        "plan": {k: plan[k] for k in ("name", "source", "race", "phases")},
        "repo": os.environ.get("GITHUB_REPOSITORY"),
        "sources": {"activities": activities[-1]["source"] if activities else None,
                    "garmin": bool(well), "tests": len(test_logs)},
        **result,
        "coach": coach_block,
        "tests": targets.describe(plan, tests, z),
        "avatar": avatar(plan, result["sessions"], well, load_rows, history_days, today),
        "load": load_rows[-56:],
        "load_forecast": load_plan_rows,
        "load_basis": {"tss_methods": tss_methods(activities, today), "thresholds": th},
        "wellness": with_readiness(well, today - timedelta(days=28)),
        "vo2max": vo2.summary(activities, vo2_logs, athlete["max_hr"], rest_hr, today),
        "nutrition": nutrition.summary(food, result["sessions"], activities, plan, today),
        "recent_activities": sorted(recent, key=lambda a: a["start"], reverse=True)[:15],
    }
    write_json(ROOT / "site" / "data.json", out)
    write_json(ROOT / "site" / "widget.json", widget_feed(out, today))
    print(f"built site/data.json for {today}: {len(result['changes'])} changes, {len(result['alerts'])} alerts")


WIDGET_KEYS = ("date", "sport", "kind", "title", "minutes", "hard", "status", "week", "phase", "run_km", "swim_m", "fuel")


def widget_feed(out, today):
    """A small copy of data.json for the iPhone widget: Bernie's mood, the next 8 days of
    sessions and today's nutrition row (same shapes as data.json, so the widget reads either)."""
    end = (today + timedelta(days=7)).isoformat()
    a = out["avatar"]
    return {
        "generated_at": out["generated_at"],
        "today": out["today"],
        "avatar": {k: a[k] for k in ("mood", "mood_label", "action", "session", "hard", "lines")},
        "plan": {"race": {k: out["plan"]["race"][k] for k in ("name", "date", "target")}},
        "sessions": [{k: s[k] for k in WIDGET_KEYS if k in s} for s in out["sessions"]
                     if today.isoformat() <= s["date"] <= end],
        "nutrition": {"days": [r for r in (out.get("nutrition") or {}).get("days", []) if r["date"] == today.isoformat()]},
        "coach": coach_note(out.get("coach")),
    }


def coach_note(block):
    """Coach K.O's one-sentence note for the widget, or None before her first review."""
    review = (block or {}).get("review") or {}
    return {"date": review["date"], "headline": review["headline"]} if review.get("headline") and review.get("date") else None


def plan_load(result, activities, load_rows, today):
    """Planned TSS on every session and week, actual TSS per week, and the fitness
    forecast from today to race day if the rest of the plan is done as written."""
    sessions = result["sessions"]
    planned = {}
    for s in sessions:
        s["planned_tss"] = round(planned_tss(s))
        if s["date"] > today.isoformat() or (s["date"] == today.isoformat() and s["status"] != "done"):
            planned[s["date"]] = planned.get(s["date"], 0) + s["planned_tss"]
    for w in result["weeks"]:
        end = (date.fromisoformat(w["start"]) + timedelta(days=6)).isoformat()
        w["planned_tss"] = sum(s["planned_tss"] for s in sessions if s["week"] == w["week"])
        w["actual_tss"] = (sum(a["tss"] for a in activities if w["start"] <= a["date"] <= end)
                           if w["start"] <= today.isoformat() else None)
    if len(load_rows) < 2 or not sessions:
        return []
    # Today counts what's already done plus what's still planned.
    planned[today.isoformat()] = planned.get(today.isoformat(), 0) + load_rows[-1]["load"]
    return forecast(load_rows[-2], planned, today, date.fromisoformat(sessions[-1]["date"]))


def tss_methods(activities, today, days=42):
    """How the last 6 weeks' TSS was worked out: counts per method."""
    since = (today - timedelta(days=days)).isoformat()
    out = {}
    for a in activities:
        if a["date"] >= since:
            out[a["tss_method"]] = out.get(a["tss_method"], 0) + 1
    return out


def without_duplicates(activities):
    """Drop a multisport parent (and transitions) when its legs are listed on their own,
    so a race or rehearsal isn't counted twice."""
    by_day = {}
    for a in activities:
        by_day.setdefault(a["date"], []).append(a)
    keep = []
    for a in activities:
        if a["sport"] == "Transition":
            continue
        if a["sport"] == "Multisport" and any(x["sport"] not in ("Multisport", "Transition") for x in by_day[a["date"]]):
            continue
        keep.append(a)
    return keep


if __name__ == "__main__":
    main()
