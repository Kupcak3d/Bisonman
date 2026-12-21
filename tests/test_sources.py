from datetime import date

from bisonman import garmin, logs, vo2
from bisonman.build import without_duplicates


def test_personal_api_mapping():
    class Fake:
        def get_daily_summaries(self, s, e):
            return [{"calendarDate": "2026-10-22", "heartRate": {"minValue": 45, "restingValue": 49},
                     "bodyBattery": {"minValue": 20, "maxValue": 88}, "stress": {"avgLevel": 31}}]

        def get_daily_sleep_summaries(self, s, e):
            return {"dailySleepSummaries": [{"calendarDate": "2026-10-22", "sleepTimeSeconds": 27000,
                                              "sleepScores": {"overall": {"value": 81}}}]}

        def get_daily_hrv_summaries(self, s, e):
            return {"hrvSummaries": [{"calendarDate": "2026-10-22", "lastNightAvg": 58, "status": "balanced"}]}

    r = garmin.fetch(Fake(), date(2026, 10, 20), date(2026, 10, 22))["2026-10-22"]
    assert (r["resting_hr"], r["body_battery_high"], r["sleep_score"], r["sleep_h"], r["hrv"], r["hrv_status"]) == \
        (49, 88, 81, 7.5, 58, "BALANCED")


def test_garmin_activities_cover_all_three_sports():
    seen = {}

    class Fake:
        def search_activities(self, start, limit, start_date, end_date):
            seen["end"] = end_date
            return [{"activityId": 1, "startTimeLocal": "2027-01-05 06:00:00", "activityType": {"typeKey": "lap_swimming"},
                     "distance": 2500.0, "movingDuration": 2900.0},
                    {"activityId": 2, "startTimeLocal": "2027-01-05 18:00:00", "activityType": {"typeKey": "road_biking"},
                     "distance": 60000.0, "duration": 7200.0, "avgPower": 182.4, "normPower": 195.1},
                    {"activityId": 3, "startTimeLocal": "2027-01-06 07:00:00", "activityType": {"typeKey": "indoor_cycling"},
                     "distance": 0, "duration": 3600.0},
                    {"activityId": 4, "startTimeLocal": "2027-01-07 07:00:00", "activityType": {"typeKey": "open_water_swimming"},
                     "distance": 1900.0, "duration": 2400.0}]

    acts = garmin.sync_activities(Fake(), {}, date(2026, 11, 1), date(2027, 1, 7))
    assert seen["end"] == date(2027, 1, 8)     # evening workouts land on tomorrow's UTC date
    assert (acts["g1"]["sport"], acts["g1"]["distance_km"]) == ("Swim", 2.5)
    assert (acts["g2"]["sport"], acts["g2"]["avg_power"], acts["g2"]["norm_power"]) == ("Ride", 182, 195)
    assert acts["g3"]["sport"] == "VirtualRide"
    assert acts["g4"]["sport"] == "Swim" and acts["g4"]["open_water"]


def test_multisport_parent_dropped_when_legs_listed():
    a = lambda i, sport: {"id": i, "date": "2027-05-29", "start": "2027-05-29T07:00", "sport": sport}
    kept = without_duplicates([a(1, "Multisport"), a(2, "Swim"), a(3, "Transition"), a(4, "Ride"), a(5, "Run")])
    assert [x["id"] for x in kept] == [2, 4, 5]
    assert [x["id"] for x in without_duplicates([a(1, "Multisport")])] == [1]


def test_test_issue_parsing():
    issue = lambda n, test, result, d="_No response_": {
        "number": n, "created_at": "2027-01-02T00:00:00Z",
        "body": f"### Test\n\n{test}\n\n### Result\n\n{result}\n\n### Date\n\n{d}\n\n### Notes\n\n_No response_"}
    assert logs.to_test(issue(1, "5 km run", "23:40", "2026-12-30")) == \
        {"issue": 1, "kind": "run_5k", "value": "23:40", "date": "2026-12-30"}
    assert logs.to_test(issue(2, "Bike FTP", "245 W"))["value"] == 245
    assert logs.to_test(issue(3, "Swim CSS", "7:20 / 3:25"))["value"] == "1:58"   # (440 - 205) / 2
    assert logs.to_test(issue(4, "Swim CSS", "1:58"))["value"] == "1:58"
    assert logs.to_test(issue(5, "Bike FTP", "lots")) is None


def test_vo2max_form_parsing():
    issue = lambda n, body: {"number": n, "body": body, "created_at": "2026-10-27T00:00:00Z"}
    assert logs.to_vo2(issue(2, "### VO2 max\n\n52.4\n\n### Date\n\n_No response_")) == \
        {"issue": 2, "date": "2026-10-27", "value": 52.4}
    assert logs.to_vo2(issue(3, "### VO2 max\n\nfifty\n\n### Date\n\n_No response_")) is None


def test_vo2max_estimate_ignores_rides_and_swims():
    def easy(d, sport="Run", km=8):
        return {"date": d, "start": d + "T07:00", "sport": sport, "distance_km": km, "moving_s": 390 * km, "avg_hr": 145}

    acts = [easy(f"2026-10-{d:02d}") for d in (1, 5, 9)] + [easy("2026-10-10", "Ride", 40), easy("2026-10-11", "Swim", 2)]
    out = vo2.summary(acts, [], 190, 55, date(2026, 10, 27))
    assert len(out["estimate"]) == 3
