"""Fueling targets from the plan, and food intake sent from Apple Health by an iOS Shortcut.

The Shortcut (see docs/nutrition-shortcut.md) reads the last 7 days of Dietary Energy,
Protein, Carbohydrates, Total Fat and Body Mass from Apple Health, where MacroFactor
writes them, and sends them to the repo as a `repository_dispatch` event:

    {"event_type": "nutrition", "client_payload": {"samples": "<one sample per line>"}}

Each line is `Type|Start date (ISO 8601)|Value|Unit`, e.g.
`Protein|2026-12-20T12:31:00-08:00|42.5|g`. The workflow runs

    python -m bisonman.nutrition "$GITHUB_EVENT_PATH"

which sums samples per day into data/nutrition.json (kept in the Actions cache with the
rest of the synced data, not committed). Sending a week each time means a missed night
fills itself in the next time the Shortcut runs.

Targets follow common endurance guidance (e.g. the IOC and ACSM position stands):
daily carbs scale with the day's training time, protein stays at ~1.8 g/kg, and sessions
of 75 min or more get an in-session carb target per hour.
"""
import json
import os
import re
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
FILE = DATA / "nutrition.json"

# Daily carbohydrate, g per kg of body weight, by minutes of training that day: (min, low, high).
CARB_BANDS = [
    (0, 3, 4),      # rest day
    (1, 4, 5),      # under an hour, easy
    (60, 5, 7),     # about an hour
    (120, 6, 8),    # 2–3 hours
    (180, 8, 10),   # 3+ hours: long ride, brick, rehearsal
]
PROTEIN_G_KG = (1.6, 2.0)
FAT_G_KG = 1.0  # for the calorie goal: fat at ~1 g/kg on top of the carb and protein goals
KCAL_PER_KJ = 1 / 4.184
KG_PER_LB = 0.45359237


def carb_band(minutes, hard=False):
    """(low, high) g/kg of carbs for a day with this much training. A hard session moves
    the day up one band (it burns more carbohydrate per minute)."""
    i = max(i for i, (m, _, _) in enumerate(CARB_BANDS) if minutes >= m)
    if hard and minutes > 0:
        i = min(i + 1, len(CARB_BANDS) - 1)
    return CARB_BANDS[i][1:]


def session_fuel(s):
    """In-session fueling for one session, or None when water is enough (under 75 min)."""
    m = s.get("minutes") or 0
    if s.get("kind") == "rest" or m < 75:
        return None
    long = m >= 150 or s.get("sport") in ("brick", "race")
    lo, hi = (60, 90) if long else (30, 60)
    hours = m / 60
    fluid = "500–750 ml/h, with sodium" if long else "500–750 ml/h"
    return {
        "carbs_g_h": [lo, hi],
        "total_g": [round(lo * hours / 5) * 5, round(hi * hours / 5) * 5],
        "text": f"Fuel {lo}–{hi} g carbs/h (~{round(lo * hours / 5) * 5}–{round(hi * hours / 5) * 5} g), {fluid}",
    }


# ---------- ingest ----------

def _kind(type_name, unit):
    t = type_name.lower()
    u = unit.lower().strip()
    if "energy" in t or "calor" in t or u in ("kcal", "cal", "kj"):
        return "kcal"
    if "protein" in t:
        return "protein_g"
    if "carb" in t:
        return "carbs_g"
    if "fat" in t and not any(w in t for w in ("saturated", "mono", "poly", "body")):
        return "fat_g"
    if "mass" in t or "weight" in t or u in ("kg", "lb", "lbs"):
        return "weight_kg"
    return None


def _number(s):
    s = s.strip().replace("\u00a0", "").replace(" ", "")
    if "," in s and "." not in s and re.fullmatch(r"-?\d+,\d{1,2}", s):
        s = s.replace(",", ".")  # decimal comma, e.g. 42,5
    return float(s.replace(",", ""))


MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def _date(when):
    """YYYY-MM-DD from an ISO 8601 date, or from Shortcuts' default "Dec 21, 2026 at 3:52 PM"
    / "21 Dec 2026" styles."""
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", when)
    if m:
        return m.group(0)
    m = re.search(r"([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})", when) or None
    if m and m.group(1).lower() in MONTHS:
        return f"{m.group(3)}-{MONTHS[m.group(1).lower()]:02d}-{int(m.group(2)):02d}"
    m = re.search(r"(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})", when)
    if m and m.group(2).lower() in MONTHS:
        return f"{m.group(3)}-{MONTHS[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
    return None


def parse_samples(text):
    """Lines of `Type|ISO date|Value|Unit` -> list of (kind, date, datetime-ish str, value in
    standard units). Lines that don't parse are skipped."""
    out = []
    for line in str(text).splitlines():
        # Shortcuts users often keep the guide's [ ] around each token; drop them.
        parts = [p.strip().strip("[]").strip() for p in line.split("|")]
        if len(parts) < 3:
            continue
        type_name, when, value = parts[:3]
        unit = parts[3] if len(parts) > 3 else ""
        kind = _kind(type_name, unit)
        d = _date(when)
        if not kind or not d:
            continue
        try:
            v = _number(value)
        except ValueError:
            continue
        u = unit.lower().strip()
        if kind == "kcal" and u == "kj":
            v *= KCAL_PER_KJ
        if kind == "weight_kg" and u in ("lb", "lbs"):
            v *= KG_PER_LB
        if v < 0 or v > 100000:
            continue
        out.append((kind, d, d + when[len(d):] if when.startswith(d) else d + "T" + when, v))
    return out


def merge(store, samples, now=None):
    """Sum samples per day into store["days"]; keep the newest body weight in store["weight"].

    Days in the payload replace what's stored, except a day 6+ days before the newest:
    the Shortcut's "last 7 days" window may start partway through it, so it only fills a gap."""
    days = store.setdefault("days", {})
    sums = {}
    for kind, d, when, v in samples:
        if kind == "weight_kg":
            if not store.get("weight") or when >= store["weight"]["at"]:
                store["weight"] = {"at": when, "date": d, "kg": round(v, 1)}
            continue
        row = sums.setdefault(d, {})
        row[kind] = row.get(kind, 0) + v
    if not sums:
        return store
    oldest, newest = min(sums), max(sums)
    # Only a day at the very edge of the 7-day window can be cut off partway.
    edge = (date.fromisoformat(newest) - date.fromisoformat(oldest)).days >= 6
    for d, row in sums.items():
        if d == oldest and edge and d in days:
            continue
        days[d] = {k: round(v) for k, v in row.items()}
    store["updated_at"] = (now or datetime.now()).isoformat(timespec="minutes")
    return store


def ingest(event_path, file=FILE):
    event = json.loads(Path(event_path).read_text())
    payload = event.get("client_payload") or {}
    raw = payload.get("samples", "")
    samples = parse_samples(raw)
    lines = [l for l in str(raw).splitlines() if l.strip()]
    # Logs are public, so describe the payload's shape, never its numbers or dates.
    print(f"nutrition: payload keys {sorted(payload)}, samples is {type(raw).__name__}, {len(lines)} lines")
    if lines and len(samples) < len(lines):
        first = lines[0].split("|")
        print(f"nutrition: {len(lines) - len(samples)} lines skipped; first line has {len(first)} parts, "
              f"type {first[0][:30]!r}, unit {first[3][:10] if len(first) > 3 else None!r}, "
              f"date readable {bool(len(first) > 1 and _date(first[1]))}")
    store = json.loads(file.read_text()) if file.exists() else {}
    merge(store, samples)
    for d in sorted(store.get("days", {}))[-3:]:
        print(f"nutrition: {d} -> {store['days'][d]}")
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(store, indent=1, sort_keys=True) + "\n")
    print(f"nutrition: {len(samples)} samples, {len(store.get('days', {}))} days stored")


# ---------- summary for the dashboard ----------

def kcal_goal(row, w, fixed=None):
    """A day's calorie goal. A fixed athlete.kcal_goal wins; otherwise it's built from the
    macro goals so the three agree: 4 kcal/g for the middle of the carb and protein
    ranges, plus 9 kcal/g for fat at FAT_G_KG per kg."""
    if fixed:
        return int(fixed)
    mid = lambda r: (r[0] + r[1]) / 2
    return round((4 * mid(row["carbs_g"]) + 4 * mid(row["protein_g"]) + 9 * FAT_G_KG * w) / 50) * 50

def reference_weight(kg, height_cm):
    """The weight that g/kg targets multiply. For a heavier build, per-kg guidance
    (written for lean endurance athletes) overshoots, so above 120% of ideal body
    weight use the adjusted body weight: ideal + 40% of the excess. Ideal weight is
    the Devine formula (50 kg + 2.3 kg per inch over 5 ft). Without a height, the
    measured weight is used."""
    if not kg or not height_cm:
        return kg
    ideal = 50 + 2.3 * (height_cm / 2.54 - 60)
    return ideal + 0.4 * (kg - ideal) if kg > ideal * 1.2 else kg


def summary(store, sessions, activities, plan, today, back=14, ahead=7):
    """Daily targets and intake from `back` days ago to `ahead` days out.

    Gram targets are published only when plan["athlete"]["fuel_in_grams"] is true,
    since the dashboard is public and grams give away body weight. Weight comes from
    Apple Health (MacroFactor's weigh-ins), else athlete.weight_kg; height from
    athlete.height_cm (or a HEIGHT_CM secret), which switches heavier builds to an
    adjusted reference weight."""
    w = None
    if plan["athlete"].get("fuel_in_grams"):
        a = plan["athlete"]
        h = float(os.environ.get("HEIGHT_CM") or a.get("height_cm") or 0) or None
        w = reference_weight((store.get("weight") or {}).get("kg") or a.get("weight_kg"), h)
    days_in = store.get("days", {})
    moved = {}
    for a in activities:
        moved[a["date"]] = moved.get(a["date"], 0) + (a.get("moving_s") or 0) / 60
    planned, hard = {}, {}
    for s in sessions:
        if s.get("kind") == "rest":
            continue
        planned[s["date"]] = planned.get(s["date"], 0) + (s.get("minutes") or 0)
        hard[s["date"]] = hard.get(s["date"], False) or bool(s.get("hard"))
    rows = []
    for i in range(-back, ahead + 1):
        d = (today + timedelta(days=i)).isoformat()
        if i < 0:
            minutes = round(moved.get(d, 0))
        elif i == 0:
            minutes = round(max(moved.get(d, 0), planned.get(d, 0)))
        else:
            minutes = planned.get(d, 0)
        lo, hi = carb_band(minutes, hard.get(d, False))
        row = {"date": d, "minutes": minutes, "carbs_g_kg": [lo, hi], "protein_g_kg": list(PROTEIN_G_KG)}
        if w:
            row["carbs_g"] = [round(lo * w / 10) * 10, round(hi * w / 10) * 10]
            row["protein_g"] = [round(PROTEIN_G_KG[0] * w / 5) * 5, round(PROTEIN_G_KG[1] * w / 5) * 5]
            row["kcal_goal"] = kcal_goal(row, w, plan["athlete"].get("kcal_goal"))
            row["fat_g"] = round(FAT_G_KG * w)
            fixed_p = plan["athlete"].get("protein_goal_g")
            if fixed_p:
                # A fixed protein goal trades calories with fat, so calories and carbs don't move.
                extra = fixed_p - (row["protein_g"][0] + row["protein_g"][1]) / 2
                row["protein_g"] = [fixed_p - 10, fixed_p + 10]
                row["fat_g"] = max(0, round(FAT_G_KG * w - 4 * extra / 9))
        if d in days_in and i <= 0:
            row["intake"] = days_in[d]
        rows.append(row)
    logged = [r for r in rows if r.get("intake")]
    hit = [r for r in logged[-7:] if w and r["intake"].get("carbs_g") is not None
           and r["intake"]["carbs_g"] >= r["carbs_g"][0] * 0.9]
    return {
        "days": rows,
        "has_weight": bool(w),
        "updated_at": store.get("updated_at"),
        "logged_days": len(logged),
        "carb_days_hit": [len(hit), len(logged[-7:])] if w else None,
    }


if __name__ == "__main__":
    ingest(sys.argv[1])
