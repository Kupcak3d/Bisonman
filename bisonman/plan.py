"""Load plan/plan.json and expand it into dated sessions."""
import json
import re
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DAY_OFFSET = {"mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6}
HARD_KINDS = {"intervals", "tempo", "test", "race", "rehearsal"}
SPORTS = ("swim", "bike", "run")


def parse_time(s):
    """'5:05' -> 305 seconds, '1:20:00' -> 4800."""
    secs = 0
    for part in str(s).split(":"):
        secs = secs * 60 + float(part)
    return int(round(secs))


def fmt_time(secs):
    secs = int(round(secs))
    h, rem = divmod(secs, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def retitle(title, sizes):
    """Put a session's new size in its title, however the title states it ("9 km", "90 min", "2 h",
    "3:30", "1500"). `sizes` is {"minutes" | "run_km" | "swim_m": (old, new)}."""
    def forms(key, v):
        if key == "run_km":
            return [f"{v:g} km"]
        if key == "swim_m":
            return [f"{v:g}"]
        h, m = divmod(int(v), 60)
        return [f"{h}:{m:02d}", f"{int(v)} min"] + ([f"{h} h"] if not m else [])
    for key, (old, new) in sizes.items():
        for i, text in enumerate(forms(key, old)):
            hit = re.search(rf"(?<![\d:.]){re.escape(text)}(?![\d:])", title)
            if hit:
                out = forms(key, new)
                title = title[:hit.start()] + (out[i] if i < len(out) else out[0]) + title[hit.end():]
                break
    return title


def load_plan(path=None):
    return json.loads(Path(path or ROOT / "plan" / "plan.json").read_text())


def phase_for(plan, week):
    for p in plan["phases"]:
        if week in p["weeks"]:
            return p["name"]
    return None


def short(d):
    return f"{d:%a} {d:%b} {d.day}"


def apply_swaps(plan, sessions):
    """Swap the sessions on each pair of dates in plan["swaps"] (either day may be empty)."""
    for sw in plan.get("swaps", []):
        a, b = sw["dates"]
        for s in sessions:
            if s["date"] in (a, b):
                orig = date.fromisoformat(s["date"])
                s["date"] = b if s["date"] == a else a
                s.setdefault("notes", []).append(f"Moved from {short(orig)}" + (f": {sw['note']}" if sw.get("note") else ""))
                s["moved"] = True


def apply_addons(plan, sessions):
    """Add each plan["addons"] note to sessions of its kinds or sports, from its start date on."""
    for ad in plan.get("addons", []):
        for s in sessions:
            if (s["kind"] in ad.get("kinds", []) or s["sport"] in ad.get("sports", [])) and s["date"] >= ad.get("from", ""):
                s.setdefault("notes", []).append(ad["note"])


def apply_done(plan, sessions):
    """Mark sessions in plan["done"] as completed: {"date", optional "sport", optional "note"}.

    For workouts the watch feed missed.
    """
    for d in plan.get("done", []):
        for s in sessions:
            if s["date"] != d["date"] or s["kind"] == "rest" or (d.get("sport") and d["sport"] != s["sport"]):
                continue
            s["completed"] = True
            if d.get("note"):
                s.setdefault("notes", []).append(d["note"])


def is_paused(s, pauses):
    """The pause covering this session, or None. A pause names a sport or a kind ("swim", "brick")."""
    return next((p for p in pauses if p["what"] in (s["sport"], s["kind"]) and p["from"] <= s["date"] <= p["to"]), None)


def apply_edits(plan, sessions):
    """Overwrite fields of single sessions from plan["edits"]: {session id: {"title": ..., ...}}."""
    for s in sessions:
        s.update(plan.get("edits", {}).get(s["id"], {}))
        s["hard"] = s["kind"] in HARD_KINDS


def expand_sessions(plan):
    """Every planned session with a concrete date, after swaps, sorted by date."""
    out = []
    for wk in plan["weeks"]:
        mon = date.fromisoformat(wk["monday"])
        for i, s in enumerate(wk["sessions"]):
            d = mon + timedelta(days=DAY_OFFSET[s["day"]])
            out.append({
                **s,
                "id": f"{d.isoformat()}-{i}",
                "date": d.isoformat(),
                "week": wk["week"],
                "phase": phase_for(plan, wk["week"]),
                "hard": s["kind"] in HARD_KINDS,
                "run_km": s.get("run_km", 0),
            })
    apply_edits(plan, out)
    apply_addons(plan, out)
    apply_swaps(plan, out)
    apply_done(plan, out)
    # Ids are set before this, so taking sessions out never renumbers the others.
    out = [s for s in out if not is_paused(s, plan.get("pauses", []))]
    return sorted(out, key=lambda s: (s["date"], s["id"]))


def week_bounds(plan):
    """[(week, monday, sunday)]."""
    res = []
    for wk in plan["weeks"]:
        mon = date.fromisoformat(wk["monday"])
        res.append((wk["week"], mon, mon + timedelta(days=6)))
    return res


def session_sports(s):
    """Which disciplines a session involves (a rehearsal or the race is all three)."""
    if s["sport"] in ("brick", "race"):
        return ["swim", "bike", "run"] if s.get("swim_m") else ["bike", "run"]
    return [s["sport"]] if s["sport"] in SPORTS else []
