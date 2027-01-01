from datetime import date, timedelta

from bisonman.avatar import avatar

from .test_adapt import PLAN, act, run as adapt_run


def bison(today, activities=(), wellness=None):
    t = date.fromisoformat(today)
    res = adapt_run(list(activities), wellness, today=today)
    from bisonman.load import daily_loads, series
    rows = series(daily_loads(list(activities), 190, 55), t - timedelta(days=60), t)
    days = (t - date.fromisoformat(min(a["date"] for a in activities))).days if activities else 0
    return avatar(PLAN, res["sessions"], wellness or {}, rows, days, t)


def test_actions_follow_the_day():
    assert bison("2027-01-18")["action"] == "rest"              # the day before the FTP test
    assert bison("2027-04-13")["action"] == "brick"             # bike intervals + run off the bike
    assert bison("2027-04-14")["action"] == "sprint"            # run quality beats the swim set
    assert bison("2027-04-16")["action"] == "jog"
    assert bison("2027-06-27")["action"] == "race"


def test_done_day_recovers():
    acts = [act("2027-04-16", sport="Swim", km=3), act("2027-04-16", km=7)]
    assert bison("2027-04-16", acts)["action"] == "recover"


def test_gear_unlocks_by_week():
    gear = {g["key"]: g for g in bison("2027-04-14")["gear"]}
    assert gear["cap"]["earned"] is True     # week 15, no activity data yet so nothing counts as missed
    assert gear["bib"]["note"] == "Unlocks week 18"
    gear = {g["key"]: g for g in bison("2027-01-05")["gear"]}
    assert gear["cap"]["note"] == "Unlocks week 3"


def test_no_data_defaults_to_ready():
    a = bison("2027-04-14")
    assert a["mood"] == "ready" and a["score"] is None
    assert any("No Garmin data" in line for line in a["lines"])


def test_medals_count_past_races():
    assert bison("2027-01-04")["medals"] == PLAN["athlete"]["races_completed"] == 11
