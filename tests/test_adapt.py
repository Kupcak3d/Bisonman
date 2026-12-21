from datetime import date, timedelta

from bisonman import targets
from bisonman.adapt import adapt
from bisonman.load import daily_loads, series
from bisonman.plan import expand_sessions, load_plan

PLAN = {**load_plan(), "done": [], "swaps": [], "tests": []}  # fixtures independent of hand edits


def run(activities, wellness=None, tests=(), today="2027-03-17", plan=PLAN):
    t = date.fromisoformat(today)
    rows = series(daily_loads(activities, 190, 55), t - timedelta(days=60), t)
    latest = targets.latest_tests(plan, list(tests))
    z = targets.zones(plan, latest)
    return adapt(plan, expand_sessions(plan), activities, wellness or {}, latest, z, rows, t)


def act(d, km=8, secs=None, sport="Run", power=None, i=[0]):
    i[0] += 1
    return {"id": i[0], "date": d, "start": d + "T07:00:00", "sport": sport, "name": "",
            "distance_km": km, "moving_s": secs or int(km * 380), "avg_hr": 140,
            "max_hr": 160, "avg_power": power, "suffer_score": None}


def steady_history(until="2027-03-10", days=40):
    end = date.fromisoformat(until)
    return [act((end - timedelta(days=i)).isoformat()) for i in range(0, days, 2)]


def by(res, d, sport):
    return next(s for s in res["sessions"] if s["date"] == d and s["sport"] == sport)


def test_plan_shape_matches_the_brief():
    sessions = expand_sessions(PLAN)
    assert sessions[0]["date"] == "2026-12-21"
    race = [s for s in sessions if s["kind"] == "race"]
    assert [s["date"] for s in race] == ["2027-06-27"]
    rehearsal = next(s for s in sessions if s["kind"] == "rehearsal")
    assert rehearsal["date"] == "2027-05-29"
    tests = sorted({s["week"] for s in sessions if s["kind"] == "test" and s["sport"] == "run"})
    assert tests == [2, 10, 18]
    weekly_km = {}
    weekly_h = {}
    for s in sessions:
        weekly_km[s["week"]] = weekly_km.get(s["week"], 0) + s["run_km"]
        weekly_h[s["week"]] = weekly_h.get(s["week"], 0) + s["minutes"] / 60
    assert 55 <= max(weekly_km.values()) <= 60
    assert 15 <= max(weekly_h.values()) <= 16.5
    assert max(s["run_km"] for s in sessions if s["kind"] == "long" and s["sport"] == "run") == 21
    runs_wk15 = [s for s in sessions if s["week"] == 15 and s["sport"] == "run" and s["kind"] != "brick"]
    assert len(runs_wk15) == 4


def test_sessions_match_activities_by_sport():
    acts = steady_history() + [act("2027-03-16", sport="Ride", km=40, secs=5400)]
    res = run(acts, today="2027-03-17")
    assert by(res, "2027-03-16", "bike")["status"] == "done"
    assert by(res, "2027-03-16", "run")["status"] == "missed"   # brick run skipped
    assert by(res, "2027-03-17", "swim")["status"] == "today"


def test_two_low_days_swaps_next_hard_session():
    w = {"2027-03-16": {"readiness": 30}, "2027-03-17": {"readiness": 25}}
    res = run(steady_history(), w, today="2027-03-17")
    wed = by(res, "2027-03-17", "run")
    assert wed["kind"] == "easy" and wed["original_title"].startswith("25 min")
    assert any(a["level"] == "serious" for a in res["alerts"])


def test_one_low_day_only_warns():
    w = {"2027-03-17": {"readiness": 25}}
    res = run(steady_history(), w, today="2027-03-17")
    wed = by(res, "2027-03-17", "run")
    assert wed["kind"] == "intervals" and wed["notes"]


def test_load_spike_trims_long_run_and_ride():
    acts = steady_history("2027-02-20") + [act(f"2027-03-{d}", km=22) for d in range(11, 18)]
    res = run(acts, today="2027-03-17")
    sun, sat = by(res, "2027-03-21", "run"), by(res, "2027-03-20", "bike")
    assert sun["run_km"] == 14 and sun["title"].startswith("Long run 14 km")
    assert sat["minutes"] == 180 and sat["title"].startswith("Long ride 3:00")
    assert any("Load spike" in a["text"] for a in res["alerts"])


def test_tests_set_zones_and_render_titles():
    tests = [{"kind": "run_5k", "value": "22:30", "date": "2026-12-30"},
             {"kind": "ftp", "value": 250, "date": "2026-12-29"},
             {"kind": "css", "value": "1:50", "date": "2026-12-31"}]
    z = targets.zones(PLAN, targets.latest_tests(PLAN, tests))
    assert targets.render("5 x 1 km @ {run:threshold}", z) == "5 x 1 km @ 4:40–4:45/km"
    assert targets.render("2 x 20 min @ {ftp:88-92}", z) == "2 x 20 min @ 220–230 W"
    assert targets.render("8 x 200 @ {css:+2}", z) == "8 x 200 @ 1:52/100 m"
    bare = targets.zones(PLAN, {})
    assert targets.render("{ftp:75-80} then {css:+3} then {run:tempo}", bare) == "75–80% FTP then CSS +3 s then tempo pace"
    assert targets.render("{run:race}", bare) == "6:06–6:13/km"


def test_projection_uses_tests_and_long_rides():
    res = run(steady_history(), today="2027-03-17")
    p = res["projection"]
    assert p["total"] == "5:59:00" and all(l["delta_s"] == 0 for l in p["legs"])
    tests = [{"kind": "run_5k", "value": "25:00", "date": "2026-12-30"},
             {"kind": "ftp", "value": 250, "date": "2026-12-29"},
             {"kind": "css", "value": "2:00", "date": "2026-12-31"}]
    ride = act("2027-03-13", sport="Ride", km=80, secs=3 * 3600, power=170)
    res = run(steady_history() + [ride], tests=tests, today="2027-03-17")
    legs = {l["key"]: l for l in res["projection"]["legs"]}
    assert legs["swim"]["estimate"] == "39:54"                     # (2:00 + 6 s) x 19
    assert legs["run"]["estimate"] == "2:03:04"                    # Riegel + 7%
    assert "W" in legs["bike"]["basis"] and legs["bike"]["estimate_s"] < 3 * 3600 * 90 / 80
    indoor = act("2027-03-14", sport="VirtualRide", km=120, secs=3 * 3600)
    res = run(steady_history() + [indoor], tests=tests, today="2027-03-17")
    assert next(l for l in res["projection"]["legs"] if l["key"] == "bike")["estimate"] == "3:00:00"


def test_weekly_volume_by_sport():
    acts = [act("2027-03-08", km=10, secs=3600), act("2027-03-09", sport="Swim", km=2, secs=1800),
            act("2027-03-10", sport="VirtualRide", km=30, secs=3600)]
    res = run(acts, today="2027-03-17")
    wk = next(w for w in res["weeks"] if w["week"] == 12)
    assert wk["actual_h"] == {"swim": 0.5, "bike": 1.0, "run": 1.0} and wk["actual_km"] == 10
    assert wk["planned_km"] == 47 and wk["planned_h"]["bike"] > 5


def test_swaps_and_done_entries():
    plan = {**PLAN, "swaps": [{"dates": ["2027-03-20", "2027-03-21"], "note": "Rain Saturday"}],
            "done": [{"date": "2027-03-16", "sport": "bike", "note": "Trainer ride, watch died"}]}
    res = run(steady_history(), today="2027-03-17", plan=plan)
    sat_run = [s for s in res["sessions"] if s["date"] == "2027-03-20" and s["sport"] == "run"]
    assert sat_run[0]["kind"] == "long" and sat_run[0]["moved"]
    tue_bike = by(res, "2027-03-16", "bike")
    assert tue_bike["status"] == "done" and "Trainer ride, watch died" in tue_bike["notes"]


def test_easy_runs_too_fast_warn():
    acts = steady_history("2027-03-01") + [act(d, km=8, secs=8 * 300) for d in ("2027-03-04", "2027-03-05", "2027-03-07")]
    tests = [{"kind": "run_5k", "value": "25:00", "date": "2026-12-30"}]
    res = run(acts, tests=tests, today="2027-03-08")
    assert any("Easy runs are averaging 5:00/km" in a["text"] for a in res["alerts"])


def test_hrv_drop_and_poor_sleep_count_as_low_recovery():
    base = {f"2027-03-{d}": {"hrv": 60, "resting_hr": 50} for d in range(9, 16)}
    base["2027-03-16"] = {"hrv": 48, "resting_hr": 50}
    base["2027-03-17"] = {"hrv": 59, "resting_hr": 50, "sleep_score": 41}
    res = run(steady_history(), base, today="2027-03-17")
    assert by(res, "2027-03-17", "run")["kind"] == "easy"
    assert any("HRV 48" in r for f in res["readiness"] for r in f["reasons"])
