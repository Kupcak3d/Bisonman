from datetime import date, timedelta

from bisonman import targets
from bisonman.adapt import adapt
from bisonman.load import daily_loads, series
from bisonman.plan import expand_sessions, load_plan

PLAN = {**load_plan(), "done": [], "swaps": [], "tests": [], "pauses": [], "edits": {}}  # fixtures independent of hand edits


def run(activities, wellness=None, tests=(), today="2027-04-14", plan=PLAN):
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


def steady_history(until="2027-04-07", days=40):
    end = date.fromisoformat(until)
    return [act((end - timedelta(days=i)).isoformat()) for i in range(0, days, 2)]


def by(res, d, sport):
    return next(s for s in res["sessions"] if s["date"] == d and s["sport"] == sport)


def test_plan_shape_matches_the_brief():
    sessions = expand_sessions(PLAN)
    assert sessions[0]["date"] == "2027-01-04"
    race = [s for s in sessions if s["kind"] == "race"]
    assert [s["date"] for s in race] == ["2027-06-27"]
    rehearsal = next(s for s in sessions if s["kind"] == "rehearsal")
    assert rehearsal["date"] == "2027-05-29"
    tests = sorted({s["week"] for s in sessions if s["kind"] == "test" and s["sport"] == "run"})
    assert tests == [3, 10, 17]
    weekly_km = {}
    weekly_h = {}
    for s in sessions:
        weekly_km[s["week"]] = weekly_km.get(s["week"], 0) + s["run_km"]
        weekly_h[s["week"]] = weekly_h.get(s["week"], 0) + s["minutes"] / 60
    assert 52 <= max(weekly_km.values()) <= 60
    assert 15 <= max(weekly_h.values()) <= 16.5
    assert max(s["run_km"] for s in sessions if s["kind"] == "long" and s["sport"] == "run") == 19
    runs_wk15 = [s for s in sessions if s["week"] == 15 and s["sport"] == "run" and s["kind"] != "brick"]
    assert len(runs_wk15) == 4


def test_sessions_match_activities_by_sport():
    acts = steady_history() + [act("2027-04-13", sport="Ride", km=40, secs=5400)]
    res = run(acts, today="2027-04-14")
    assert by(res, "2027-04-13", "bike")["status"] == "done"
    assert by(res, "2027-04-13", "run")["status"] == "missed"   # brick run skipped
    assert by(res, "2027-04-14", "swim")["status"] == "today"


def test_two_low_days_swaps_next_hard_session():
    w = {"2027-04-13": {"readiness": 30}, "2027-04-14": {"readiness": 25}}
    res = run(steady_history(), w, today="2027-04-14")
    wed = by(res, "2027-04-14", "run")
    assert wed["kind"] == "easy" and wed["original_title"].startswith("25 min")
    assert any(a["level"] == "serious" for a in res["alerts"])


def test_one_low_day_only_warns():
    w = {"2027-04-14": {"readiness": 25}}
    res = run(steady_history(), w, today="2027-04-14")
    wed = by(res, "2027-04-14", "run")
    assert wed["kind"] == "intervals" and wed["notes"]


def test_load_spike_trims_long_run_and_ride():
    acts = steady_history("2027-03-20") + [act(f"2027-04-{d:02d}", km=22) for d in range(8, 15)]
    res = run(acts, today="2027-04-14")
    sun, sat = by(res, "2027-04-18", "run"), by(res, "2027-04-17", "bike")
    assert sun["run_km"] == 14 and sun["title"].startswith("Long run 14 km")
    assert sat["minutes"] == 170 and sat["title"].startswith("Long ride 2:50")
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
    res = run(steady_history(), today="2027-04-14")
    p = res["projection"]
    assert p["total"] == "5:59:00" and all(l["delta_s"] == 0 for l in p["legs"])
    tests = [{"kind": "run_5k", "value": "25:00", "date": "2026-12-30"},
             {"kind": "ftp", "value": 250, "date": "2026-12-29"},
             {"kind": "css", "value": "2:00", "date": "2026-12-31"}]
    ride = act("2027-04-10", sport="Ride", km=80, secs=3 * 3600, power=170)
    res = run(steady_history() + [ride], tests=tests, today="2027-04-14")
    legs = {l["key"]: l for l in res["projection"]["legs"]}
    assert legs["swim"]["estimate"] == "39:54"                     # (2:00 + 6 s) x 19
    assert legs["run"]["estimate"] == "2:03:04"                    # Riegel + 7%
    assert "W" in legs["bike"]["basis"] and legs["bike"]["estimate_s"] < 3 * 3600 * 90 / 80
    indoor = act("2027-04-11", sport="VirtualRide", km=120, secs=3 * 3600)
    res = run(steady_history() + [indoor], tests=tests, today="2027-04-14")
    assert next(l for l in res["projection"]["legs"] if l["key"] == "bike")["estimate"] == "3:00:00"


def test_weekly_volume_by_sport():
    acts = [act("2027-04-05", km=10, secs=3600), act("2027-04-06", sport="Swim", km=2, secs=1800),
            act("2027-04-07", sport="VirtualRide", km=30, secs=3600)]
    res = run(acts, today="2027-04-14")
    wk = next(w for w in res["weeks"] if w["week"] == 14)
    assert wk["actual_h"] == {"swim": 0.5, "bike": 1.0, "run": 1.0} and wk["actual_km"] == 10
    assert wk["planned_km"] == 32 and wk["planned_h"]["bike"] > 4


def test_swaps_and_done_entries():
    plan = {**PLAN, "swaps": [{"dates": ["2027-04-17", "2027-04-18"], "note": "Rain Saturday"}],
            "done": [{"date": "2027-04-13", "sport": "bike", "note": "Trainer ride, watch died"}]}
    res = run(steady_history(), today="2027-04-14", plan=plan)
    sat_run = [s for s in res["sessions"] if s["date"] == "2027-04-17" and s["sport"] == "run"]
    assert sat_run[0]["kind"] == "long" and sat_run[0]["moved"]
    tue_bike = by(res, "2027-04-13", "bike")
    assert tue_bike["status"] == "done" and "Trainer ride, watch died" in tue_bike["notes"]


def test_easy_runs_too_fast_warn():
    acts = steady_history("2027-03-29") + [act(d, km=8, secs=8 * 300) for d in ("2027-04-01", "2027-04-02", "2027-04-04")]
    tests = [{"kind": "run_5k", "value": "25:00", "date": "2026-12-30"}]
    res = run(acts, tests=tests, today="2027-04-05")
    assert any("Easy runs are averaging 5:00/km" in a["text"] for a in res["alerts"])


def test_hrv_drop_and_poor_sleep_count_as_low_recovery():
    base = {f"2027-04-{d:02d}": {"hrv": 60, "resting_hr": 50} for d in range(6, 13)}
    base["2027-04-13"] = {"hrv": 48, "resting_hr": 50}
    base["2027-04-14"] = {"hrv": 59, "resting_hr": 50, "sleep_score": 41}
    res = run(steady_history(), base, today="2027-04-14")
    assert by(res, "2027-04-14", "run")["kind"] == "easy"
    assert any("HRV 48" in r for f in res["readiness"] for r in f["reasons"])


def test_planned_vs_done_flags_short_over_and_extra():
    acts = [act("2027-04-13", sport="Ride", km=30, secs=50 * 60),      # 50 of 95 min -> short
            act("2027-04-13", km=2, secs=700),                         # brick 2 of 2 km
            act("2027-04-12", km=6, secs=2200),                        # a run on strength day: not planned
            act("2027-04-12", sport="WeightTraining", km=0, secs=2400),
            act("2027-04-14", km=14, secs=14 * 330)]                   # 14 of 10 km -> over
    res = run(acts, today="2027-04-14")
    assert by(res, "2027-04-13", "bike")["fit"] == "short" and by(res, "2027-04-13", "bike")["actual_min"] == 50
    assert "fit" not in by(res, "2027-04-13", "run")
    assert by(res, "2027-04-14", "run")["fit"] == "over"
    wk = next(w for w in res["weeks"] if w["week"] == 15)
    c = wk["compliance"]
    assert c["bike"] == {"due": 1, "done": 1, "missed": 0, "short": 1, "over": 0}
    assert c["run"]["done"] == 2 and c["run"]["over"] == 1
    assert c["swim"]["due"] == 0                                       # today's swim isn't due yet
    assert [(e["date"], e["sport"]) for e in wk["extra"]] == [("2027-04-12", "run")]
    assert "compliance" not in next(w for w in res["weeks"] if w["week"] == 16)


def test_tss_from_power_pace_swim_and_heart_rate():
    from bisonman.tss import activity_tss, planned_tss, thresholds
    tests = targets.latest_tests(PLAN, [{"kind": "run_5k", "value": "25:00", "date": "2026-12-30"},
                                        {"kind": "ftp", "value": 250, "date": "2026-12-29"},
                                        {"kind": "css", "value": "2:00", "date": "2026-12-31"}])
    th = thresholds(tests, targets.zones(PLAN, tests))
    assert th == {"run_pace": 312, "ftp": 250, "css": 120}
    ride = {"sport": "Ride", "moving_s": 3600, "norm_power": 250, "distance_km": 30}
    assert activity_tss(ride, th, 190, 55) == (100.0, "power")      # an hour at FTP
    run_ = {"sport": "Run", "moving_s": 3600, "distance_km": 3600 / 312}
    assert round(activity_tss(run_, th, 190, 55)[0]) == 100
    swim = {"sport": "Swim", "moving_s": 1800, "distance_km": 1.5}  # 2:00/100 m = CSS
    assert activity_tss(swim, th, 190, 55) == (50.0, "pace")
    no_power = {"sport": "VirtualRide", "moving_s": 3600, "avg_hr": 55 + 0.85 * 135, "distance_km": 0}
    tss, how = activity_tss(no_power, th, 190, 55)
    assert how == "heart rate" and round(tss) == 100
    # guesses don't count as tests
    assert thresholds(targets.latest_tests(PLAN, []), targets.zones(PLAN, {}))["run_pace"] is None
    assert round(planned_tss({"minutes": 60, "kind": "intervals"})) == 72


def test_load_forecast_runs_to_race_day():
    from bisonman.load import forecast
    rows = forecast({"atl": 80, "ctl": 70}, {"2027-06-26": 30, "2027-06-27": 400}, date(2027, 6, 20), date(2027, 6, 27))
    assert rows[0]["tsb"] == -10 and rows[-1]["date"] == "2027-06-27"
    assert rows[-1]["tsb"] > rows[0]["tsb"]                         # resting before the race freshens form
