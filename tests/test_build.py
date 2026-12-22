from datetime import date

from bisonman.build import with_readiness


def test_readiness_filled_from_recovery_metrics():
    well = {f"2026-10-{d:02d}": {"date": f"2026-10-{d:02d}", "hrv": 50, "resting_hr": 50,
                                  "sleep_score": 80, "body_battery_high": 90, "readiness": None}
            for d in range(20, 31)}
    rows = with_readiness(well, date(2026, 10, 25))
    assert [r["date"] for r in rows][0] == "2026-10-25"
    assert all(isinstance(r["readiness"], int) and 0 <= r["readiness"] <= 100 for r in rows)
    assert well["2026-10-30"]["readiness"] is None  # cached data left untouched


def test_garmin_readiness_kept_and_no_data_stays_empty():
    well = {"2026-10-30": {"date": "2026-10-30", "readiness": 62},
            "2026-10-31": {"date": "2026-10-31", "readiness": None}}
    rows = with_readiness(well, date(2026, 10, 1))
    assert rows[0]["readiness"] == 62
    assert rows[1]["readiness"] is None


def test_undated_wellness_rows_are_skipped():
    from bisonman import garmin
    rows = {}
    garmin.merge(rows, [{"calendarDate": None, "restingHeartRate": 50},
                        {"calendarDate": "2026-11-01", "restingHeartRate": 48}], ["resting_hr"], "test")
    assert list(rows) == ["2026-11-01"]
    # Older caches already hold a "None" key; it must not break the build.
    well = {"None": {"date": "None"}, "2026-11-01": {"date": "2026-11-01", "resting_hr": 48}}
    assert [r["date"] for r in with_readiness(well, date(2026, 10, 1))] == ["2026-11-01"]


def test_widget_feed_keeps_the_next_eight_days():
    from bisonman.build import widget_feed
    out = {"generated_at": "2026-12-22T04:00-08:00", "today": "2026-12-22",
           "avatar": {"mood": "ready", "mood_label": "Ready", "action": "ride", "session": "Spin",
                      "hard": False, "lines": ["Hi"], "gear": []},
           "plan": {"race": {"name": "70.3", "date": "2027-06-27", "target": "5:59:00", "legs": []}},
           "sessions": [{"date": f"2026-12-{d}", "sport": "run", "kind": "easy", "title": "Run",
                         "minutes": 30, "hard": False, "status": "upcoming", "week": 1, "activities": []}
                        for d in range(21, 32)]}
    feed = widget_feed(out, date(2026, 12, 22))
    assert [s["date"] for s in feed["sessions"]][0] == "2026-12-22"
    assert feed["sessions"][-1]["date"] == "2026-12-29"
    assert "activities" not in feed["sessions"][0] and "gear" not in feed["avatar"]
    assert feed["nutrition"] == {"days": []}
    out["nutrition"] = {"days": [{"date": "2026-12-21"}, {"date": "2026-12-22", "kcal_goal": 2800}]}
    assert widget_feed(out, date(2026, 12, 22))["nutrition"]["days"] == [{"date": "2026-12-22", "kcal_goal": 2800}]


def test_widget_feed_carries_the_coach_headline():
    from bisonman.build import coach_note
    assert coach_note(None) is None
    assert coach_note({"review": {"date": "2026-12-22", "headline": "Easy day, legs are tired.", "focus": "x"}}) == \
        {"date": "2026-12-22", "headline": "Easy day, legs are tired."}
