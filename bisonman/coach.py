"""The daily coach: a morning review written by Claude, applied inside fixed limits.

Claude reads the published data, writes a review as JSON and sends it to the repo as a
`repository_dispatch` event. This module holds everything that isn't judgement: the digest
the review is written from, the limits, applying changes to the plan, and undo/OK answers.
How the review is written is in docs/coach.md.

    python -m bisonman.coach sync               # start a fresh Garmin sync and build
    python -m bisonman.coach digest             # what the coach reads
    python -m bisonman.coach check review.json  # would every change be accepted?
    python -m bisonman.coach send review.json   # check, then send
    python -m bisonman.coach answer undo c-20261223-ab12   # pass on an answer given in chat
    python -m bisonman.coach status             # what the live dashboard shows
    python -m bisonman.coach ingest event.json  # (workflow) store what was sent

Changes run before the rules in adapt.py, so those always have the last word.

On its own the coach may ease, shorten or swap days in the next 7 days, and only downwards.
Anything that adds work, moves a test or drops a session is a proposal: it does nothing
until Jeff OKs it, on the dashboard (a GitHub issue only the repo owner can open) or in chat.
"""
import copy
import hashlib
import json
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import mean, pstdev
from zoneinfo import ZoneInfo

from .plan import ROOT, expand_sessions, is_paused, load_plan, retitle, short

FILE = ROOT / "data" / "coach.json"
LIVE = "https://kupcak3d.github.io/Bisonman/data.json"
REPO = "Kupcak3d/Bisonman"

TEXTS = ("headline", "performance", "fatigue", "strain", "nutrition", "focus")
MAX_TEXT = 420
OWN_ACTIONS = {"ease", "shorten", "swap_days"}
OK_ACTIONS = OWN_ACTIONS | {"extend", "move", "skip"}
OWN_DAYS, OK_DAYS = 7, 14          # how far ahead a change may reach
MAX_CHANGES = 3                    # own changes per review
MAX_WEEK_CUT = 0.35                # share of a week's planned time the coach may cut by itself
MIN_SHARE = 0.5                    # shortest a session may become without being dropped
MAX_EXTEND = 1.2                   # longest an OK'd session may become
MAX_EXTEND_KM = 1.15
STALE_H = 2                        # data older than this needs a new sync before a review
ACWR_HOLD = 1.3                    # no added work above this load ratio
FIXED_KINDS = {"race", "rehearsal"}
EASY_TITLE = {"run": "Easy run {km} km @ {{run:easy}}", "bike": "Easy ride {min} min @ {{ftp:55-65}}",
              "swim": "Easy swim {m} with drills"}
EASY_MAX_MIN = 60


# ---------- store ----------

def content_id(prefix, day, item):
    """An id tied to the content, so an OK or undo can never land on something reworded later."""
    body = {k: v for k, v in item.items() if k != "id"}
    digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:4]
    return f"{prefix}-{day.replace('-', '')}-{digest}"


def clean_review(raw):
    """Keep only known fields and give changes and proposals their ids. ValueError if malformed."""
    if not isinstance(raw, dict):
        raise ValueError("a review must be an object")
    out = {"date": date.fromisoformat(str(raw.get("date"))).isoformat()}
    for k in TEXTS:
        v = raw.get(k)
        if not isinstance(v, str) or not v.strip():
            raise ValueError(f"{k} is missing")
        if len(v) > MAX_TEXT:
            raise ValueError(f"{k} is {len(v)} characters, the limit is {MAX_TEXT}")
        out[k] = v.strip()
    out["changes"] = [clean_change(c, out["date"]) for c in raw.get("changes") or []]
    out["proposals"] = []
    for p in raw.get("proposals") or []:
        q = {k: str(p.get(k) or "").strip()[:MAX_TEXT] for k in ("title", "reason")}
        if not all(q.values()):
            raise ValueError("a proposal needs a title and a reason")
        q["changes"] = [clean_change(c, out["date"], prefix="x") for c in p.get("changes") or []]
        q["id"] = content_id("p", out["date"], q)
        out["proposals"].append(q)
    return out


CHANGE_KEYS = ("action", "session", "was", "dates", "to", "title", "minutes", "run_km", "swim_m", "reason")


def clean_change(c, day, prefix="c"):
    out = {k: c[k] for k in CHANGE_KEYS if c.get(k) is not None}
    if out.get("action") not in OK_ACTIONS:
        raise ValueError(f"unknown action {out.get('action')!r}")
    if not isinstance(out.get("reason"), str) or not 0 < len(out["reason"]) <= MAX_TEXT:
        raise ValueError("every change needs a short reason")
    for k in ("minutes", "run_km", "swim_m"):
        if k in out and (isinstance(out[k], bool) or not isinstance(out[k], (int, float)) or out[k] <= 0):
            raise ValueError(f"{k} must be a positive number")
    if "title" in out and (not isinstance(out["title"], str) or len(out["title"]) > 160):
        raise ValueError("title must be text under 160 characters")
    out["id"] = content_id(prefix, day, out)
    return out


def merge(store, payload, now):
    """Add a sent review (replacing one for the same day) and any answers given in chat."""
    if payload.get("review"):
        r = clean_review(payload["review"])
        store.setdefault("reviews", {})[r["date"]] = {**r, "at": now}
    for a in payload.get("answers") or []:
        if a.get("answer") in ("ok", "no", "undo") and isinstance(a.get("id"), str):
            store.setdefault("answers", []).append({"id": a["id"], "answer": a["answer"], "at": now, "via": "chat"})
    return store


def answers(store, issues):
    """{id: newest answer} from the dashboard's issues and from chat."""
    rows = [*store.get("answers", []), *issues]
    return {a["id"]: a for a in sorted(rows, key=lambda a: datetime.fromisoformat(a["at"]))}


# ---------- limits ----------

class Refused(Exception):
    pass


def hard_clashes(sessions):
    """Hard sessions sharing a day plus hard days back to back."""
    days = [s["date"] for s in sessions if s["hard"]]
    uniq = set(days)
    return len(days) - len(uniq) + sum((date.fromisoformat(d) + timedelta(days=1)).isoformat() in uniq for d in uniq)


def in_window(d, start, days):
    return start <= d <= (date.fromisoformat(start) + timedelta(days=days)).isoformat()


def size_ok(c, s, lo, hi, hi_km):
    """The new size of a session, checked against `lo`..`hi` times its current size."""
    new = {}
    if not c.get("minutes"):
        raise Refused("minutes is needed")
    for key, top in (("minutes", hi), ("run_km", hi_km), ("swim_m", hi)):
        old = s.get(key) or 0
        if key != "minutes" and not old:
            continue
        if key not in c:
            raise Refused(f"{key} is needed too, it was {old}")
        if not old * lo - 1e-9 <= c[key] <= old * top + 1e-9:
            raise Refused(f"{key} {c[key]} is outside {round(old * lo, 1)}–{round(old * top, 1)}")
        new[key] = c[key]
    return new


def apply_change(c, sessions, made, approved, hold, today):
    """Apply one change in place and return what it did. Raises Refused (nothing changed)."""
    act = c["action"]
    if act not in (OK_ACTIONS if approved else OWN_ACTIONS):
        raise Refused(f"{act} needs Jeff's OK")
    days = OK_DAYS if approved else OWN_DAYS

    if act == "swap_days":
        pair = c.get("dates") or []
        if len(pair) != 2 or pair[0] == pair[1]:
            raise Refused("swap_days needs two different dates")
        a, b = sorted(pair)
        if not in_window(a, made, days) or not in_window(b, made, days):
            raise Refused(f"both days must be within {days} days of the review")
        moved = [s for s in sessions if s["date"] in (a, b)]
        if not moved or len({s["week"] for s in moved}) != 1:
            raise Refused("both days must be in the same training week")
        if any(s["kind"] in FIXED_KINDS | {"test"} for s in moved):
            raise Refused("tests, the rehearsal and the race can't be swapped")
        trial = [{**s, "date": {a: b, b: a}.get(s["date"], s["date"])} for s in sessions]
        if hard_clashes(trial) > hard_clashes(sessions):
            raise Refused("that would put hard days closer together")
        for s in moved:
            was = date.fromisoformat(s["date"])
            s["date"] = b if s["date"] == a else a
            if s["kind"] != "rest":
                s["moved"] = True
                s.setdefault("notes", []).append(f"Coach moved this from {short(was)}: {c['reason']}")
        return {"date": a, "last": b, "text": f"Swapped {short(date.fromisoformat(a))} and {short(date.fromisoformat(b))}", "cut": 0}

    s = next((s for s in sessions if s["id"] == c.get("session")), None)
    if not s:
        raise Refused(f"no session {c.get('session')}")
    if c.get("was") and c["was"] != s.get("plan_title", s["title"]):
        raise Refused("the plan has changed since this was written")
    if not in_window(s["date"], made, days):
        raise Refused(f"{s['date']} isn't within {days} days of the review")
    if s["kind"] in FIXED_KINDS or s["kind"] == "rest":
        raise Refused(f"a {s['kind']} day can't be changed")
    if s["kind"] == "test" and not approved:
        raise Refused("changing a test needs Jeff's OK")
    before = s["title"]
    minutes, name = s["minutes"], {"bike": "ride"}.get(s["sport"], s["sport"])

    if act == "ease":
        if s["sport"] not in EASY_TITLE:
            raise Refused(f"can't ease {s['sport']}")
        if not s["hard"] and s["kind"] != "long":
            raise Refused("it's already easy; shorten it instead")
        m = min(minutes, c.get("minutes") or EASY_MAX_MIN, EASY_MAX_MIN)
        scale = m / minutes
        km = min(round(s["run_km"] * scale), 8) if s["run_km"] else 0
        swim = int(round((s.get("swim_m") or 0) * scale, -2))
        s["title"] = EASY_TITLE[s["sport"]].format(km=km, min=int(m), m=swim)
        if s["hard"]:
            s["coach_eased"] = True
        s.update(minutes=int(m), run_km=km, kind="easy", hard=False)
        if s.get("swim_m"):
            s["swim_m"] = swim
        text = f"{name.capitalize()} made easy, {int(m)} min"
    elif act in ("shorten", "extend"):
        if act == "extend" and hold and s["date"] >= today:
            raise Refused(f"on hold: {hold}")
        new = size_ok(c, s, MIN_SHARE, 1, 1) if act == "shorten" else size_ok(c, s, 1, MAX_EXTEND, MAX_EXTEND_KM)
        if new["minutes"] == minutes:
            raise Refused("minutes didn't change")
        title = c.get("title") or retitle(before, {k: (s[k], v) for k, v in new.items()})
        if title == before:
            raise Refused("write a new title: the old one doesn't state its length")
        s.update(new, title=title)
        if act == "shorten":
            s["coach_cut"] = s.get("coach_cut", 1) * new["minutes"] / minutes
        text = f"{name.capitalize()} {'shortened' if act == 'shorten' else 'extended'}, {minutes} → {new['minutes']} min"
    elif act == "move":
        to = c.get("to") or ""
        try:
            target = date.fromisoformat(to)
        except ValueError:
            raise Refused("move needs a date in `to`") from None
        if to == s["date"] or not in_window(to, made, days):
            raise Refused(f"`to` must be another day within {days} days of the review")
        text = f"{name.capitalize()} moved from {short(date.fromisoformat(s['date']))} to {short(target)}"
        old, s["date"], s["moved"] = s["date"], to, True
        s.setdefault("notes", []).append(f"Coach: {c['reason']}")
        return {"date": min(old, to), "last": max(old, to), "text": text, "cut": 0}
    else:  # skip
        s.update(sport="rest", kind="rest", hard=False, minutes=0, run_km=0, title=f"Skipped: {before}")
        s.pop("swim_m", None)
        s.setdefault("notes", []).append(f"Coach: {c['reason']}")
        return {"date": s["date"], "last": s["date"], "text": f"{name.capitalize()} dropped", "cut": minutes}

    s.setdefault("original_title", before)
    s["adjusted"] = True
    s.setdefault("notes", []).append(f"Coach: {c['reason']}")
    return {"date": s["date"], "last": s["date"], "text": text, "cut": max(0, minutes - s["minutes"])}


def apply_within(c, sessions, pauses, *args):
    """apply_change on a copy, refusing anything that lands a session inside a pause."""
    trial = copy.deepcopy(sessions)
    did = apply_change(c, trial, *args)
    for s in trial:
        p = is_paused(s, pauses)
        if p:
            raise Refused(f"no {p['what']} sessions until {short(date.fromisoformat(p['to']))}")
    return trial, did


def apply_reviews(sessions, store, given, today, hold=None, pauses=()):
    """Apply every stored review in order. Edits `sessions` and returns the dashboard's coach block."""
    planned = {}
    for s in sessions:
        planned[s["week"]] = planned.get(s["week"], 0) + s["minutes"]
        s["plan_title"] = s["title"]
    week_of = {s["id"]: s["week"] for s in sessions}
    cut, log, proposals = {}, [], []
    t = today.isoformat()

    for day, r in sorted(store.get("reviews", {}).items()):
        for i, c in enumerate(r["changes"]):
            row = {"id": c["id"], "made": day, "reason": c["reason"], "action": c["action"]}
            log.append(row)
            if given.get(c["id"], {}).get("answer") in ("undo", "no"):
                trial = copy.deepcopy(sessions)
                try:
                    row.update(apply_change(c, trial, day, False, hold, t))
                except Refused:
                    row["text"] = c["action"]
                row["status"] = "undone"
                continue
            try:
                if i >= MAX_CHANGES:
                    raise Refused(f"over {MAX_CHANGES} changes in one review")
                trial, did = apply_within(c, sessions, pauses, day, False, hold, t)
                wk = week_of.get(c.get("session"))
                if did["cut"] and cut.get(wk, 0) + did["cut"] > MAX_WEEK_CUT * planned[wk]:
                    raise Refused(f"would cut over {round(MAX_WEEK_CUT * 100)}% of week {wk}; propose it instead")
                cut[wk] = cut.get(wk, 0) + did["cut"]
                sessions[:] = trial
                row.update(did, status="active")
            except Refused as e:
                row.update(status="refused", why=str(e), text=c["action"])
        for p in r["proposals"]:
            a = given.get(p["id"])
            row = {"id": p["id"], "made": day, "title": p["title"], "reason": p["reason"], "status": "open", "changes": []}
            proposals.append(row)
            if a and a["answer"] == "ok":
                row["status"] = "approved"
            elif a:
                row["status"] = "declined"
            elif (today - date.fromisoformat(day)).days >= OWN_DAYS:
                row["status"] = "expired"
            answered = a["at"][:10] if a else t
            trial = copy.deepcopy(sessions)
            try:
                for c in p["changes"]:
                    trial, did = apply_within(c, trial, pauses, day, True, hold, t)
                    if did["date"] < answered:
                        raise Refused("answered after the day had passed")
                    row["changes"].append({k: did[k] for k in ("date", "last", "text")})
                if row["status"] == "approved":
                    sessions[:] = trial
            except Refused as e:
                row["why"] = str(e)
                if row["status"] == "open":
                    row["status"] = "expired" if "passed" in str(e) else "blocked"
                elif row["status"] == "approved":
                    row["status"] = "blocked"

    sessions.sort(key=lambda s: (s["date"], s["id"]))
    for s in sessions:
        s.pop("plan_title", None)
    reviews = store.get("reviews", {})
    if not reviews:
        return None
    last = reviews[max(reviews)]
    recent = (today - timedelta(days=21)).isoformat()
    return {
        "review": {k: last[k] for k in ("date", "at", *TEXTS)},
        "changes": [c for c in log if c.get("last", c["made"]) >= recent],
        "proposals": [p for p in proposals if p["made"] >= recent],
        "store": {"reviews": reviews, "answers": list(given.values())},
    }


def plan_changes(block, today):
    """Rows for "Why the plan changed": the coach's active changes that still lie ahead."""
    if not block:
        return []
    ahead = [c for c in block["changes"] if c["status"] == "active" and c["last"] >= today.isoformat()]
    rows = [{"date": c["date"], "change": c["text"], "reason": c["reason"], "by": "coach", "id": c["id"]} for c in ahead]
    for p in block["proposals"]:
        if p["status"] == "approved":
            rows += [{"date": c["date"], "change": c["text"], "reason": f"You OK'd: {p['title']}", "by": "coach", "id": p["id"]}
                     for c in p["changes"] if c["last"] >= today.isoformat()]
    return rows


def pause_rows(pauses, today):
    """Rows for "Why the plan changed": pauses that haven't ended."""
    return [{"date": p["from"], "change": f"No {p['what']} sessions until {short(date.fromisoformat(p['to']))}",
             "reason": p["note"], "by": "you"} for p in pauses if p["to"] >= today.isoformat()]


def hold_reason(load_rows, flags, today):
    """Why no work may be added right now, or None."""
    acwr = load_rows[-1].get("acwr") if load_rows else None
    if acwr and acwr > ACWR_HOLD:
        return f"load ratio {acwr} is above {ACWR_HOLD}"
    low = {f["date"] for f in flags if f["low"]}
    if today.isoformat() in low and (today - timedelta(days=1)).isoformat() in low:
        return "two low-recovery days in a row"
    return None


# ---------- digest ----------

def avg(rows, key, digits=0):
    v = [r[key] for r in rows if r.get(key) is not None]
    return round(mean(v), digits or None) if v else None


def digest(d, now=None):
    """The live data boiled down to what a review needs, with the traps spelled out."""
    t = d["today"]
    ago = lambda n: (date.fromisoformat(t) - timedelta(days=n)).isoformat()
    ahead = (date.fromisoformat(t) + timedelta(days=OWN_DAYS)).isoformat()
    well, load = d["wellness"], d["load"]
    week, prior = well[-7:], well[:-7]
    traps = []
    built = datetime.fromisoformat(d["generated_at"])
    age = ((now or datetime.now(built.tzinfo)) - built).total_seconds() / 3600
    if age > STALE_H:
        traps.append(f"THIS DATA IS {age:.0f} HOURS OLD. Run `sync` and read it again in a few minutes before writing.")
    if not well or well[-1]["date"] != t or well[-1].get("sleep_score") is None:
        traps.append("LAST NIGHT'S SLEEP HASN'T SYNCED. Wait and try again before judging recovery.")
    untested = [x["name"] for x in d["tests"] if x["source"] in (None, "guess")]
    if untested:
        traps.append(f"Not tested yet: {', '.join(untested)}. Targets and the projection are placeholders, not performance.")

    food = []
    for r in [r for r in d["nutrition"]["days"] if ago(7) <= r["date"] <= t]:
        i = r.get("intake")
        flag = ("nothing logged" if not i else "today, still in progress" if r["date"] == t
                else "probably incomplete" if i.get("kcal", 0) < 0.6 * r.get("kcal_goal", 0) else "")
        food.append({"date": r["date"], "ate": i, "goal": {k: r.get(k) for k in ("kcal_goal", "carbs_g", "protein_g", "fat_g")}, "flag": flag})
    logged = [r["ate"] for r in food if r["ate"]]
    if logged and not any("fat_g" in a for a in logged):
        traps.append("No fat arrives from the phone. That's a sync gap, not a low-fat diet.")
    if any(r["flag"] in ("probably incomplete", "nothing logged") for r in food):
        traps.append("Some food days are missing or incomplete. Don't read them as undereating.")

    week_load = [r["load"] for r in load[-8:-1]]
    sd = pstdev(week_load) if len(week_load) > 1 else 0
    now, then = load[-1], load[-8] if len(load) > 7 else load[0]
    runs = [{"date": a["date"], "km": a["distance_km"], "pace_s_km": round(a["moving_s"] / a["distance_km"]),
             "hr": a["avg_hr"], "m_per_beat": round(a["distance_km"] * 1000 / (a["moving_s"] / 60 * a["avg_hr"]), 2)}
            for a in d["recent_activities"] if "Run" in a["sport"] and a["distance_km"] >= 3 and a.get("avg_hr")]
    block = d.get("coach") or {}
    keep = ("id", "date", "sport", "kind", "title", "original_title", "minutes", "run_km", "swim_m", "hard", "status", "adjusted")
    return {
        "today": t, "generated_at": d["generated_at"], "read_this_first": traps,
        "fatigue": {"last_7_days": week,
                    "average_7d": {k: avg(week, k) for k in ("hrv", "resting_hr", "sleep_score", "sleep_h", "readiness")},
                    "average_before": {k: avg(prior, k) for k in ("hrv", "resting_hr", "sleep_score", "sleep_h", "readiness")},
                    "low_days": [f for f in d["readiness"] if f["low"]]},
        "strain": {"now": now, "fitness_change_7d": round(now["ctl"] - then["ctl"], 1),
                   "load_7d": round(sum(week_load)), "monotony_7d": round(mean(week_load) / sd, 2) if sd else None},
        "performance": {"tests": d["tests"], "projection": {k: d["projection"][k] for k in ("total", "target", "delta_s")},
                        "legs": [{k: l[k] for k in ("name", "estimate", "target", "basis")} for l in d["projection"]["legs"]],
                        "vo2max": d["vo2max"]["estimate"][-6:], "runs": runs},
        "nutrition": food,
        "done_vs_planned": [s for s in ({k: x.get(k) for k in ("date", "sport", "title", "status", "fit", "minutes", "actual_min", "run_km", "actual_km")}
                                         for x in d["sessions"] if ago(10) <= x["date"] <= t and x["kind"] != "rest")],
        "week": next((w for w in reversed(d["weeks"]) if w["start"] <= t), None),
        "alerts": d["alerts"], "rule_changes": [c for c in d["changes"] if c.get("by") not in ("coach", "you")],
        "pauses": [c for c in d["changes"] if c.get("by") == "you"],
        "next_days": [{k: s[k] for k in keep if k in s} for s in d["sessions"] if t <= s["date"] <= ahead],
        "past_reviews": [{k: r[k] for k in ("date", *TEXTS)} for _, r in sorted((block.get("store") or {}).get("reviews", {}).items())[-5:]],
        "past_changes": block.get("changes", []), "past_proposals": block.get("proposals", []),
    }


def check(raw, d, plan=None):
    """(review ready to send, problems) by replaying the build with this review added."""
    review = clean_review(raw)
    problems = [] if review["date"] == d["today"] else [f"date must be {d['today']}, the dashboard's today"]
    plan = plan or load_plan()
    sessions = expand_sessions(plan)
    titles = {s["id"]: s["title"] for s in sessions}
    for c in [*raw.get("changes", []), *(c for p in raw.get("proposals", []) for c in p.get("changes", []))]:
        if c.get("session") in titles:
            c["was"] = titles[c["session"]]  # lets the build notice if the plan is edited later
    review = clean_review(raw)
    done = {s["id"]: s["date"] for s in d["sessions"] if s["status"] == "done"}
    for c in [*review["changes"], *(c for p in review["proposals"] for c in p["changes"])]:
        if c.get("session") in done or set(c.get("dates", [])) & set(done.values()):
            problems.append(f"{c['action']}: that session is already done")
    old = (d.get("coach") or {}).get("store") or {}
    store = {"reviews": {**old.get("reviews", {}), review["date"]: review | {"at": d["generated_at"]}}}
    today = date.fromisoformat(d["today"])
    block = apply_reviews(sessions, store, answers(old, []), today, hold_reason(d["load"], d["readiness"], today),
                          plan.get("pauses", []))
    mine = [x for x in [*block["changes"], *block["proposals"]] if x["made"] == review["date"]]
    problems += [f"{x.get('title') or x['action']}: {x['why']}" for x in mine if x["status"] in ("refused", "blocked")]
    return review, problems


# ---------- command line ----------

def fetch_live():
    import requests
    r = requests.get(LIVE, params={"t": int(datetime.now().timestamp())}, timeout=30)
    r.raise_for_status()
    return r.json()


def dispatch(payload):
    body = json.dumps({"event_type": "coach", "client_payload": payload})
    subprocess.run(["gh", "api", "-X", "POST", f"repos/{REPO}/dispatches", "--input", "-"], input=body, text=True, check=True)


def ingest(event_path, file=FILE):
    payload = json.loads(Path(event_path).read_text()).get("client_payload") or {}
    store = json.loads(file.read_text()) if file.exists() else {}
    now = datetime.now(ZoneInfo(load_plan()["timezone"])).isoformat(timespec="seconds")
    merge(store, payload, now)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(store, indent=1, sort_keys=True) + "\n")
    print(f"coach: {len(store.get('reviews', {}))} reviews, {len(store.get('answers', []))} chat answers stored")


def main(argv):
    cmd, args = (argv[0] if argv else ""), argv[1:]
    if cmd == "sync":
        subprocess.run(["gh", "api", "-X", "POST", f"repos/{REPO}/actions/workflows/update.yml/dispatches", "-f", "ref=main"], check=True)
        print("started, about 3 minutes")
    elif cmd == "digest":
        print(json.dumps(digest(fetch_live()), indent=1, ensure_ascii=False))
    elif cmd in ("check", "send") and args:
        review, problems = check(json.loads(Path(args[0]).read_text()), fetch_live())
        if problems:
            sys.exit("Not sent. Fix these:\n- " + "\n- ".join(problems))
        if cmd == "send":
            dispatch({"review": review})
        print("sent" if cmd == "send" else "ok", *(x["id"] for x in review["changes"] + review["proposals"]))
    elif cmd == "answer" and len(args) == 2 and args[0] in ("ok", "no", "undo"):
        dispatch({"answers": [{"answer": args[0], "id": args[1]}]})
        print("sent")
    elif cmd == "status":
        b = fetch_live().get("coach") or {}
        print(json.dumps({k: b.get(k) for k in ("review", "changes", "proposals")}, indent=1, ensure_ascii=False))
    elif cmd == "ingest" and args:
        ingest(args[0])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
