import copy
from datetime import date, datetime

import pytest

from bisonman import coach, logs
from bisonman.adapt import apply_load, apply_readiness
from bisonman.plan import expand_sessions, load_plan, retitle

PLAN = {**load_plan(), "done": [], "swaps": [], "tests": [], "addons": [], "pauses": [], "edits": {}}
DAY = "2027-03-29"  # Monday of week 13
TEXT = {k: "Fine." for k in coach.TEXTS}


def sess(d, sport, sessions=None):
    return next(s for s in sessions or expand_sessions(PLAN) if s["date"] == d and s["sport"] == sport)


def run(changes=(), proposals=(), given=None, today=DAY, hold=None, day=DAY):
    store = coach.merge({}, {"review": {"date": day, **TEXT, "changes": list(changes), "proposals": list(proposals)}}, day + "T06:00:00-08:00")
    sessions = expand_sessions(PLAN)
    given = given(store["reviews"][day]) if given else {}
    return sessions, coach.apply_reviews(sessions, store, given, date.fromisoformat(today), hold)


def says(answer, key="changes", at=DAY):
    return lambda r: {x["id"]: {"id": x["id"], "answer": answer, "at": at + "T07:00:00-08:00"} for x in r[key]}


BIKE, LONG = "2027-03-30-1", "2027-04-03-9"
EASE = {"action": "ease", "session": BIKE, "reason": "Low HRV"}


def test_ids_point_at_the_sessions_these_tests_use():
    assert sess("2027-03-30", "bike")["id"] == BIKE and sess("2027-03-30", "bike")["hard"]
    assert sess("2027-04-03", "bike")["id"] == LONG and sess("2027-04-03", "bike")["minutes"] == 210


def test_ease_makes_a_hard_session_easy_and_can_be_undone():
    sessions, block = run([EASE])
    s = sess("2027-03-30", "bike", sessions)
    assert (s["kind"], s["hard"], s["minutes"]) == ("easy", False, 60)
    assert s["original_title"].startswith("5 x 5 min") and s["notes"] == ["Coach: Low HRV"]
    assert block["changes"][0]["status"] == "active"
    assert coach.plan_changes(block, date(2027, 3, 29))[0]["by"] == "coach"
    sessions, block = run([EASE], given=says("undo"))
    assert sess("2027-03-30", "bike", sessions)["hard"]
    assert block["changes"][0]["status"] == "undone" and coach.plan_changes(block, date(2027, 3, 29)) == []


def test_shorten_rewrites_the_title_and_never_adds():
    sessions, _ = run([{"action": "shorten", "session": LONG, "minutes": 180, "reason": "Load"}])
    s = sess("2027-04-03", "bike", sessions)
    assert s["minutes"] == 180 and s["title"].startswith("Long ride 3:00 @")
    for minutes in (240, 60):
        sessions, block = run([{"action": "shorten", "session": LONG, "minutes": minutes, "reason": "x"}])
        assert block["changes"][0]["status"] == "refused" and sess("2027-04-03", "bike", sessions)["minutes"] == 210


@pytest.mark.parametrize("change", [
    {"action": "extend", "session": LONG, "minutes": 230},
    {"action": "skip", "session": LONG},
    {"action": "move", "session": LONG, "to": "2027-04-04"},
    {"action": "ease", "session": "2027-04-06-1"},                # 8 days out
    {"action": "swap_days", "dates": ["2027-04-04", "2027-04-05"]},  # across weeks
    {"action": "ease", "session": BIKE, "was": "Some older title"},
])
def test_own_changes_outside_the_limits_are_refused(change):
    before = expand_sessions(PLAN)
    sessions, block = run([{**change, "reason": "x"}])
    assert block["changes"][0]["status"] == "refused"
    assert sessions == before


def test_tests_and_race_are_protected():
    t = next(s for s in expand_sessions(PLAN) if s["kind"] == "test")
    _, block = run([{"action": "ease", "session": t["id"], "reason": "x"}], day="2027-01-18", today="2027-01-18")
    assert "OK" in block["changes"][0]["why"]
    race = next(s for s in expand_sessions(PLAN) if s["kind"] == "race")
    skip = {"title": "Skip", "reason": "x", "changes": [{"action": "skip", "session": race["id"], "reason": "x"}]}
    _, block = run(proposals=[skip], given=says("ok", "proposals", "2027-06-21"), day="2027-06-21", today="2027-06-21")
    assert block["proposals"][0]["status"] == "blocked"


def test_swap_days_moves_whole_days_but_not_hard_days_together():
    sessions, block = run([{"action": "swap_days", "dates": ["2027-04-01", "2027-04-02"], "reason": "x"}])
    assert block["changes"][0]["status"] == "active"
    assert sess("2027-04-01", "swim", sessions)["moved"]
    s = expand_sessions(PLAN)
    for x in s:
        x["hard"] = x["date"] in ("2027-03-30", "2027-04-02")
    c = coach.clean_change({"action": "swap_days", "dates": ["2027-03-31", "2027-04-02"], "reason": "x"}, DAY)
    with pytest.raises(coach.Refused, match="closer"):
        coach.apply_change(c, s, DAY, False, None, DAY)


def test_weekly_cut_and_change_count_are_capped():
    ids = [s["id"] for s in expand_sessions(PLAN) if s["week"] == 13 and s["sport"] == "bike"]
    easy = [{"action": "ease", "session": LONG, "reason": "x"}]
    _, block = run(easy + [EASE, {"action": "shorten", "session": ids[1], "minutes": 45, "title": "Ride 45 min", "reason": "x"}])
    total = sum(s["minutes"] for s in expand_sessions(PLAN) if s["week"] == 13)
    assert sum(c["cut"] for c in block["changes"] if c["status"] == "active") <= coach.MAX_WEEK_CUT * total
    _, block = run([{"action": "shorten", "session": LONG, "minutes": 205 - i, "reason": "x"} for i in range(4)])
    assert [c["status"] for c in block["changes"]] == ["active"] * 3 + ["refused"]


MORE = {"title": "Longer ride", "reason": "Going well", "changes": [{"action": "extend", "session": LONG, "minutes": 240, "reason": "x"}]}


def test_proposals_do_nothing_until_ok_and_respect_the_hold():
    sessions, block = run(proposals=[MORE])
    assert block["proposals"][0]["status"] == "open" and sess("2027-04-03", "bike", sessions)["minutes"] == 210
    ok = says("ok", "proposals")
    sessions, block = run(proposals=[MORE], given=ok)
    assert block["proposals"][0]["status"] == "approved" and sess("2027-04-03", "bike", sessions)["minutes"] == 240
    sessions, block = run(proposals=[MORE], given=ok, hold="load ratio 1.4")
    assert block["proposals"][0]["status"] == "blocked" and sess("2027-04-03", "bike", sessions)["minutes"] == 210
    sessions, _ = run(proposals=[MORE], given=says("ok", "proposals", "2027-04-04"), today="2027-04-04")
    assert sess("2027-04-03", "bike", sessions)["minutes"] == 210  # OK'd too late


def test_an_ok_only_covers_the_exact_content():
    a = coach.clean_review({"date": DAY, **TEXT, "proposals": [MORE]})["proposals"][0]["id"]
    other = copy.deepcopy(MORE)
    other["changes"][0]["minutes"] = 250
    assert coach.clean_review({"date": DAY, **TEXT, "proposals": [other]})["proposals"][0]["id"] != a


def test_hold_reasons():
    t = date(2027, 3, 29)
    assert "1.4" in coach.hold_reason([{"acwr": 1.4}], [], t)
    low = [{"date": "2027-03-28", "low": True}, {"date": "2027-03-29", "low": True}]
    assert coach.hold_reason([{"acwr": 1.0}], low, t) and not coach.hold_reason([{"acwr": 1.0}], low[:1], t)


def test_safety_rules_run_on_top_without_doubling_up():
    today = date(2027, 3, 30)
    sessions, _ = run([EASE, {"action": "shorten", "session": LONG, "minutes": 190, "reason": "x"}])
    for s in sessions:
        s["status"] = "upcoming"
        s.setdefault("notes", [])
    flags = [{"date": d, "low": True, "reasons": ["HRV"]} for d in ("2027-03-29", "2027-03-30")]
    changes = []
    apply_readiness(sessions, flags, today, changes, [])
    assert changes == []  # the coach already eased Tuesday, so Wednesday's intervals stay
    apply_load(sessions, [{"acwr": 1.6}], today, 60, changes, [])
    ride = sess("2027-04-03", "bike", sessions)
    assert ride["minutes"] == 170 and "2:50" in ride["title"]  # 80% of the planned 210, not of 190


def test_coach_issue_answers():
    issue = {"number": 5, "created_at": "2027-03-29T06:30:00Z", "body": "### Answer\n\nundo c-20270329-ab12"}
    assert logs.to_coach(issue)["id"] == "c-20270329-ab12"
    assert logs.to_coach(issue)["date"] == "2027-03-28"  # Vancouver
    assert logs.to_coach({**issue, "body": "### Answer\n\ndrop table"}) is None
    newest = coach.answers({"answers": [{"id": "x", "answer": "ok", "at": "2027-03-29T09:00:00-07:00"}]},
                           [{"id": "x", "answer": "no", "at": "2027-03-29T08:30:00-08:00"}])
    assert newest["x"]["answer"] == "no"  # 16:30 UTC beats 16:00 UTC


def test_pauses_take_sessions_out_and_the_coach_cannot_bring_them_back():
    pause = [{"what": "swim", "from": "2027-03-29", "to": "2027-04-01", "note": "x"},
             {"what": "brick", "from": "2027-03-29", "to": "2027-04-04", "note": "x"}]
    full, plan = expand_sessions(PLAN), {**PLAN, "pauses": pause}
    sessions = expand_sessions(plan)
    gone = {s["id"] for s in full} - {s["id"] for s in sessions}
    assert gone and all(s["sport"] == "swim" or s["kind"] == "brick" for s in full if s["id"] in gone)
    assert sess("2027-04-02", "swim", sessions)["id"] == sess("2027-04-02", "swim", full)["id"]
    swap = {"action": "swap_days", "dates": ["2027-04-01", "2027-04-02"], "reason": "x"}
    store = coach.merge({}, {"review": {"date": DAY, **TEXT, "changes": [swap]}}, DAY + "T06:00:00-08:00")
    block = coach.apply_reviews(sessions, store, {}, date(2027, 3, 29), None, pause)
    assert block["changes"][0]["why"] == "no swim sessions until Thu Apr 1"
    assert sess("2027-04-02", "swim", sessions)


def test_edits_change_one_session():
    sessions = expand_sessions({**PLAN, "edits": {BIKE: {"kind": "easy", "title": "Spin", "minutes": 40}}})
    s = sess("2027-03-30", "bike", sessions)
    assert (s["title"], s["minutes"], s["hard"]) == ("Spin", 40, False)


def test_digest_flags_old_data():
    row = {"date": "2027-03-29", "load": 10, "ctl": 20, "atl": 20, "tsb": 0, "acwr": 1}
    d = {"today": DAY, "generated_at": "2027-03-29T20:15-08:00", "wellness": [{"date": DAY, "sleep_score": 80}],
         "load": [row] * 10, "tests": [], "nutrition": {"days": []}, "recent_activities": [], "readiness": [],
         "projection": {"total": "", "target": "", "delta_s": 0, "legs": []}, "vo2max": {"estimate": []},
         "sessions": [], "weeks": [], "alerts": [], "changes": []}
    old = coach.digest(d, datetime.fromisoformat("2027-03-30T05:41-08:00"))["read_this_first"]
    assert "9 HOURS OLD" in old[0]
    assert coach.digest(d, datetime.fromisoformat("2027-03-29T20:45-08:00"))["read_this_first"] == []


def test_malformed_reviews_are_rejected():
    for bad in ({"date": "soon"}, {"headline": ""}, {"fatigue": "x" * 500}, {"changes": [{"action": "explode", "reason": "x"}]}):
        with pytest.raises(ValueError):
            coach.clean_review({"date": DAY, **TEXT, **bad})


def test_retitle_handles_each_way_a_title_states_its_length():
    assert retitle("Endurance ride 2 h @ x", {"minutes": (120, 90)}) == "Endurance ride 1:30 @ x"
    assert retitle("Ride 90 min with 3 x 15 min", {"minutes": (90, 75)}) == "Ride 75 min with 3 x 15 min"
    assert retitle("Long run 17 km @ y", {"minutes": (110, 90), "run_km": (17, 14)}) == "Long run 14 km @ y"
    assert retitle("Easy swim 1500, drills", {"minutes": (35, 25), "swim_m": (1500, 1100)}) == "Easy swim 1100, drills"
