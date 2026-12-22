"""Test results and VO2 max readings logged as GitHub issues.

Labels: `test-log` (5 km run, FTP, swim CSS), `vo2max-log`, and `coach` (undo a coach change,
or OK/decline a suggestion). Only issues opened by
the repo owner count, since anyone can open an issue on a public repo.
"""
import os
import re
from datetime import datetime
from zoneinfo import ZoneInfo

import requests

from .plan import fmt_time, load_plan, parse_time

TEST_KINDS = {"5 km run": "run_5k", "bike ftp": "ftp", "swim css": "css"}
TIME = r"\d{1,2}:\d{2}(?::\d{2})?"


def parse_issue_body(body):
    """Issue forms render as '### Label\\n\\nvalue' blocks."""
    fields = {}
    for m in re.finditer(r"^### (.+?)\s*\n+(.*?)(?=^### |\Z)", body or "", re.S | re.M):
        val = m.group(2).strip()
        fields[m.group(1).strip().lower()] = None if val == "_No response_" else val
    return fields


def parse_result(kind, text):
    """Normalise a typed result: 5 km '24:10', FTP '250' or '250 W', CSS '1:52'
    or the two test swims '7:20 / 3:30' (400 m and 200 m), which give
    CSS = (400 time - 200 time) / 2 per 100 m."""
    text = (text or "").strip()
    if kind == "ftp":
        m = re.fullmatch(r"(\d{2,3})\s*(w|watts)?", text, re.I)
        return int(m.group(1)) if m else None
    times = re.findall(TIME, text)
    if kind == "run_5k" and len(times) == 1:
        return times[0]
    if kind == "css":
        if len(times) == 2:
            t400, t200 = sorted((parse_time(t) for t in times), reverse=True)
            return fmt_time((t400 - t200) / 2) if t400 > t200 else None
        if len(times) == 1:
            return times[0]
    return None


def to_test(issue):
    f = parse_issue_body(issue.get("body"))
    kind = TEST_KINDS.get((f.get("test") or "").strip().lower())
    value = parse_result(kind, f.get("result")) if kind else None
    if value is None:
        return None
    return {"issue": issue["number"], "kind": kind, "value": value,
            "date": (f.get("date") or issue["created_at"][:10]).strip()}


def to_vo2(issue):
    f = parse_issue_body(issue.get("body"))
    m = re.fullmatch(r"\d{2}(\.\d)?", (f.get("vo2 max") or "").strip())
    if not m:
        return None
    return {"issue": issue["number"], "date": (f.get("date") or issue["created_at"][:10]).strip(),
            "value": float(m.group(0))}


def to_coach(issue):
    """{"id", "answer", "at"} from a `coach` issue whose answer reads "undo c-20261223-ab12"."""
    f = parse_issue_body(issue.get("body"))
    m = re.fullmatch(r"(ok|no|undo) ([cp]-\d{8}-[0-9a-f]{4})", (f.get("answer") or "").strip().lower())
    if not m:
        return None
    at = datetime.fromisoformat(issue["created_at"].replace("Z", "+00:00")).astimezone(ZoneInfo(load_plan()["timezone"]))
    return {"issue": issue["number"], "id": m.group(2), "answer": m.group(1), "date": at.date().isoformat(),
            "at": at.isoformat(timespec="seconds"), "via": "dashboard"}


def fetch_issues(label):
    """The repo owner's issues with `label`, or None without GitHub credentials."""
    repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_TOKEN")
    if not repo or not token:
        print(f"logs: no GITHUB_REPOSITORY/GITHUB_TOKEN, using cached {label} only")
        return None
    owner = os.environ.get("GITHUB_REPOSITORY_OWNER", repo.split("/")[0]).lower()
    issues, page = [], 1
    while True:
        r = requests.get(f"https://api.github.com/repos/{repo}/issues",
                         headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
                         params={"labels": label, "state": "all", "per_page": 100, "page": page}, timeout=30)
        r.raise_for_status()
        batch = r.json()
        if not batch:
            break
        issues.extend(i for i in batch if (i.get("user") or {}).get("login", "").lower() == owner)
        page += 1
    return issues


def fetch(label, parse):
    issues = fetch_issues(label)
    if issues is None:
        return None
    rows = [r for r in map(parse, issues) if r]
    print(f"logs: {len(rows)} {label} entries")
    return sorted(rows, key=lambda r: (r["date"], r["issue"]))


def fetch_tests():
    return fetch("test-log", to_test)


def fetch_vo2max():
    return fetch("vo2max-log", to_vo2)


def fetch_coach():
    return fetch("coach", to_coach)
