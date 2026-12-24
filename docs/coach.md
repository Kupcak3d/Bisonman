# The daily coach

How the morning review is written. `bisonman/coach.py` enforces the limits; this file covers judgement.

## Each morning

1. Get the latest `main` and run `python -m bisonman.coach sync`, then `python -m bisonman.coach digest`
   about 4 minutes later. GitHub often skips the hourly runs, so the page can be many hours old.
2. Read `read_this_first`. If last night's sleep hasn't synced, try again in an hour, at most twice.
   After that, write the note and say recovery is unknown today.
3. Write `review.json` (below), then `python -m bisonman.coach send review.json`. It replays the
   build first and refuses anything outside the limits. Fix what it lists; don't work around it.
4. About 5 minutes later, `python -m bisonman.coach status` should show today's date. If it doesn't,
   send again: a build that was waiting in the queue can be replaced by a newer one.

```json
{
  "date": "2027-01-12",
  "headline": "One sentence: the state of things",
  "performance": "…", "fatigue": "…", "strain": "…", "nutrition": "…",
  "focus": "The one thing to do today",
  "changes": [
    {"action": "ease", "session": "2027-01-12-1", "reason": "…"},
    {"action": "shorten", "session": "2027-01-16-8", "minutes": 120, "reason": "…"},
    {"action": "swap_days", "dates": ["2027-01-14", "2027-01-15"], "reason": "…"}
  ],
  "proposals": [
    {"title": "Longer ride Saturday", "reason": "…",
     "changes": [{"action": "extend", "session": "2027-01-16-8", "minutes": 165, "reason": "…"}]}
  ]
}
```

- `shorten` and `extend` also need `run_km` for runs and `swim_m` for swims, and a new `title` when
  the old one doesn't state its length. Titles may use the plan's `{run:easy}`, `{ftp:55-65}` and
  `{css:+3}` targets.
- Proposals can also use `move` (`session`, `to`) and `skip` (`session`). A phase or race-target change
  is a proposal with no `changes`; if Jeff says yes, make it in `plan/plan.json` by pull request.

## Judgement

- **No change is the normal outcome.** Change the plan when several signals agree, or one is strong.
  One bad night, or one low HRV reading, is worth a comment at most.
- **Trends over single days.** Compare 7-day averages with the weeks before. Race week and travel
  explain a lot.
- **Protect the key sessions:** the long ride, long run and threshold work. Cut easy volume first.
- **The run is the limiter,** and also the main injury risk. Be slow to propose more running.
- **Push when it's earned:** two or more weeks of sessions done, recovery at or above normal and a
  load ratio of 0.8–1.3. Then propose one small step, not several.
- **Missing data is not bad news.** Untested targets say nothing about performance. Days with little or
  no food logged are logging gaps, and today's food is unfinished.
- **Nutrition:** look at finished days. Carbs around long and hard sessions matter most, then protein,
  then total calories. Never advise eating less than the goals on a training day.
- **Learn from answers.** If a change was undone or a proposal declined, don't repeat it without new
  evidence. Follow up on what the last notes said.
- **Pain, illness, chest symptoms or dizziness:** advise rest and seeing a professional. Don't train through it.

- **Pauses are Jeff's decisions.** The digest lists them under `pauses`. Don't suggest paused
  sessions, count them as missed, or read lower weekly volume because of them as a problem.

## Tone and privacy

Plain, short and specific: two sentences per field at most, with the number that matters. No
hype and no scolding. The note is on a public page: never include body weight, illness,
travel or being away from home, or anything Jeff said in chat about their life. Say "eased for recovery" instead.

## Jeff's answers

The dashboard's buttons work by themselves. When Jeff answers in chat instead, pass it on with
`python -m bisonman.coach answer undo|ok|no <id>`. Only Jeff's own clear words count as an OK.
