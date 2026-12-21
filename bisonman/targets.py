"""Training targets from the latest tests, and filling them into session titles.

Three tests set every target in the plan:
  run_5k  5 km time -> run paces (easy, tempo, threshold, VO2)
  ftp     bike FTP in watts -> watts for every %FTP target
  css     swim critical swim speed per 100 m -> swim paces

Tests come from plan["tests"] (hand-edited) and `test-log` issues. Until a test is
logged, the plan's athlete.guesses stand in.
"""
import re

from .plan import fmt_time, parse_time

# Run paces as seconds per km relative to 5 km pace: (faster end, slower end).
RUN_ZONES = {
    "easy": (75, 105),
    "tempo": (30, 40),
    "threshold": (10, 15),
    "vo2": (-5, 0),
}
RUN_ZONE_NAMES = {"easy": "easy", "tempo": "tempo", "threshold": "threshold", "vo2": "VO2", "race": "race pace"}
TOKEN = re.compile(r"\{(run|ftp|css):([^}]+)\}")


def latest_tests(plan, logs):
    """{kind: {"value", "date", "source"}} using the newest entry of each kind."""
    out = {}
    guesses = plan["athlete"].get("guesses", {})
    for kind in ("run_5k", "ftp", "css"):
        if guesses.get(kind):
            out[kind] = {"value": guesses[kind], "date": None, "source": "guess"}
    rows = [dict(t, source="plan") for t in plan.get("tests", [])] + [dict(t, source="issue") for t in logs]
    for t in sorted(rows, key=lambda t: t["date"]):
        out[t["kind"]] = {"value": t["value"], "date": t["date"], "source": t["source"]}
    return out


def race_run_pace(plan):
    leg = next(l for l in plan["race"]["legs"] if l["key"] == "run")
    return parse_time(leg["target"]) / 21.1


def zones(plan, tests):
    z = {"run": {}, "ftp": None, "css": None}
    if tests.get("run_5k"):
        p = parse_time(tests["run_5k"]["value"]) / 5
        z["run"] = {k: (p + a, p + b) for k, (a, b) in RUN_ZONES.items()}
    race = race_run_pace(plan)
    z["run"]["race"] = (race - 7, race)
    if tests.get("ftp"):
        z["ftp"] = int(tests["ftp"]["value"])
    if tests.get("css"):
        z["css"] = parse_time(tests["css"]["value"])
    return z


def pace_range(a, b):
    return f"{fmt_time(a)}–{fmt_time(b)}/km" if round(a) != round(b) else f"{fmt_time(a)}/km"


def render(text, z):
    """Replace target tokens in a title with numbers (or a plain description if no test yet)."""
    def sub(m):
        kind, arg = m.group(1), m.group(2)
        if kind == "run":
            r = z["run"].get(arg)
            return pace_range(*r) if r else f"{RUN_ZONE_NAMES.get(arg, arg)} pace"
        if kind == "ftp":
            lo, _, hi = arg.partition("-")
            lo, hi = int(lo), int(hi or lo)
            pct = f"{lo}–{hi}% FTP" if hi != lo else f"{lo}% FTP"
            if not z["ftp"]:
                return pct
            return f"{round(z['ftp'] * lo / 100)}–{round(z['ftp'] * hi / 100)} W"
        if kind == "css":
            off = int(arg)
            if not z["css"]:
                return f"CSS {'+' if off >= 0 else '−'}{abs(off)} s"
            return f"{fmt_time(z['css'] + off)}/100 m"
        return m.group(0)
    return TOKEN.sub(sub, text)


def describe(plan, tests, z):
    """Rows for the dashboard's targets card."""
    rows = []
    t = tests.get("run_5k")
    if t:
        rows.append({"key": "run_5k", "name": "5 km run", "value": t["value"], "date": t["date"], "source": t["source"],
                     "sets": "Easy " + pace_range(*z["run"]["easy"]) + " · threshold " + pace_range(*z["run"]["threshold"])})
    else:
        rows.append({"key": "run_5k", "name": "5 km run", "value": None, "date": None, "source": None, "sets": "Run paces"})
    t = tests.get("ftp")
    rows.append({"key": "ftp", "name": "Bike FTP", "value": f"{t['value']} W" if t else None,
                 "date": t and t["date"], "source": t and t["source"],
                 "sets": f"Race {round(z['ftp'] * 0.75)}–{round(z['ftp'] * 0.80)} W" if z["ftp"] else "Watts for every %FTP target"})
    t = tests.get("css")
    rows.append({"key": "css", "name": "Swim CSS", "value": f"{fmt_time(z['css'])}/100 m" if z["css"] else None,
                 "date": t and t["date"], "source": t and t["source"],
                 "sets": "Swim paces" if not z["css"] else f"Sets at {fmt_time(z['css'] + 2)}/100 m"})
    return rows
