import json
from datetime import date, datetime

from bisonman import nutrition as n


PAYLOAD = """Dietary Energy|2026-12-14T08:00:00-08:00|300|kcal
Dietary Energy|2026-12-19T08:00:00-08:00|600|kcal
Dietary Energy|2026-12-19T19:00:00-08:00|1,450.4|kcal
Protein|2026-12-19T08:00:00-08:00|40|g
Protein|2026-12-19T19:00:00-08:00|62,5|g
Carbohydrates|2026-12-19T19:00:00-08:00|310|g
Total Fat|2026-12-19T19:00:00-08:00|70|g
Saturated Fat|2026-12-19T19:00:00-08:00|20|g
Dietary Energy|2026-12-20T12:00:00-08:00|8368|kJ
Body Mass|2026-12-18T07:00:00-08:00|180|lb
Body Mass|2026-12-20T07:00:00-08:00|80.5|kg
garbage line
Protein|not a date|10|g"""


def test_samples_sum_per_day_with_unit_conversion():
    store = n.merge({}, n.parse_samples(PAYLOAD), now=datetime(2026, 12, 20, 21))
    assert store["days"]["2026-12-19"] == {"kcal": 2050, "protein_g": 102, "carbs_g": 310, "fat_g": 70}
    assert store["days"]["2026-12-20"] == {"kcal": 2000}
    assert store["weight"]["kg"] == 80.5


def test_oldest_day_in_window_only_fills_a_gap():
    store = {"days": {"2026-12-14": {"kcal": 2500}, "2026-12-19": {"kcal": 1}}}
    n.merge(store, n.parse_samples(PAYLOAD))
    assert store["days"]["2026-12-14"] == {"kcal": 2500}  # partial window edge kept old total
    assert store["days"]["2026-12-19"]["kcal"] == 2050      # newer days replaced


def test_yesterday_updates_when_only_two_days_are_sent():
    store = {"days": {"2026-12-21": {"kcal": 1849}}}
    text = "Dietary Energy|2026-12-21T20:00|2500|kcal\nDietary Energy|2026-12-22T08:00|400|kcal"
    n.merge(store, n.parse_samples(text))
    assert store["days"]["2026-12-21"] == {"kcal": 2500}


def test_ingest_reads_repository_dispatch_event(tmp_path):
    ev = tmp_path / "event.json"
    ev.write_text(json.dumps({"action": "nutrition", "client_payload": {"samples": PAYLOAD}}))
    out = tmp_path / "nutrition.json"
    n.ingest(ev, out)
    assert json.loads(out.read_text())["days"]["2026-12-19"]["carbs_g"] == 310


def test_carbs_rise_with_training_time():
    assert n.carb_band(0) == (3, 4)
    assert n.carb_band(45) == (4, 5)
    assert n.carb_band(90) == (5, 7)
    assert n.carb_band(90, hard=True) == (6, 8)
    assert n.carb_band(240) == (8, 10)


def test_session_fuel_only_for_long_sessions():
    assert n.session_fuel({"sport": "run", "kind": "easy", "minutes": 45}) is None
    f = n.session_fuel({"sport": "bike", "kind": "long", "minutes": 90})
    assert f["carbs_g_h"] == [30, 60] and f["total_g"] == [45, 90]
    assert n.session_fuel({"sport": "bike", "kind": "long", "minutes": 180})["carbs_g_h"] == [60, 90]


def test_reference_weight_adjusts_only_heavier_builds():
    assert n.reference_weight(70, 180) == 70
    assert n.reference_weight(70, None) == 70
    ideal = 50 + 2.3 * (190 / 2.54 - 60)
    assert round(n.reference_weight(120, 190), 1) == round(ideal + 0.4 * (120 - ideal), 1)


def test_grams_stay_off_until_opted_in():
    store = {"weight": {"kg": 80, "at": "x"}}
    s = n.summary(store, [], [], {"athlete": {}}, date(2026, 12, 21))
    assert not s["has_weight"] and "carbs_g" not in s["days"][0]


def test_summary_targets_in_grams_once_weight_is_known(monkeypatch):
    monkeypatch.delenv("HEIGHT_CM", raising=False)
    plan = {"athlete": {"fuel_in_grams": True}}
    sessions = [{"date": "2026-12-22", "sport": "bike", "kind": "long", "minutes": 180, "hard": False}]
    acts = [{"date": "2026-12-19", "moving_s": 3600}]
    s = n.summary({"days": {"2026-12-19": {"carbs_g": 400}}}, sessions, acts, plan, date(2026, 12, 21))
    assert not s["has_weight"] and "carbs_g" not in s["days"][0]
    s = n.summary({"days": {"2026-12-19": {"carbs_g": 400}}, "weight": {"kg": 80, "at": "x"}},
                  sessions, acts, plan, date(2026, 12, 21))
    day = {r["date"]: r for r in s["days"]}
    assert day["2026-12-19"]["minutes"] == 60 and day["2026-12-19"]["carbs_g"] == [400, 560]
    assert day["2026-12-22"]["carbs_g"] == [640, 800]
    assert s["carb_days_hit"] == [1, 1]
    assert "kg" not in json.dumps(s).replace("g_kg", "")  # body weight isn't published


def test_bracketed_tokens_and_plain_dates_parse():
    text = ("[ Dietary Calories ]|[ 2026-12-21T12:31:00-05:00 ]|[ 540 ]|[Cal]\n"
            "[ Protein ]|[ Dec 21, 2026 at 1:05 PM ]|[ 63 ]|[g]\n"
            "Carbohydrates|21 Dec 2026 at 13:05|80|g")
    rows = n.parse_samples(text)
    assert [(k, d, v) for k, d, _, v in rows] == [
        ("kcal", "2026-12-21", 540), ("protein_g", "2026-12-21", 63), ("carbs_g", "2026-12-21", 80)]


def test_kcal_goal_follows_macros_unless_fixed():
    row = {"carbs_g": [400, 560], "protein_g": [130, 160]}
    assert n.kcal_goal(row, 80) == round((4 * 480 + 4 * 145 + 9 * 80) / 50) * 50
    assert n.kcal_goal(row, 80, fixed=2900) == 2900


def test_fixed_protein_goal_comes_out_of_fat(monkeypatch):
    monkeypatch.delenv("HEIGHT_CM", raising=False)
    sessions = [{"date": "2026-12-22", "sport": "run", "kind": "easy", "minutes": 60, "hard": False}]
    base = {"fuel_in_grams": True, "weight_kg": 80}
    a = n.summary({}, sessions, [], {"athlete": base}, date(2026, 12, 21))["days"][15]
    b = n.summary({}, sessions, [], {"athlete": dict(base, protein_goal_g=200)}, date(2026, 12, 21))["days"][15]
    assert b["protein_g"] == [190, 210] and b["kcal_goal"] == a["kcal_goal"] and b["carbs_g"] == a["carbs_g"]
    assert b["fat_g"] == round(80 - 4 * (200 - 145) / 9)
