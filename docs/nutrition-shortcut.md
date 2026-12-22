# Send MacroFactor's numbers to the dashboard with an iOS Shortcut

MacroFactor writes your food totals and weigh-ins to Apple Health. A Shortcut on your iPhone
reads the last 7 days from Health and sends them to this repo, which rebuilds the dashboard's
**Fueling** card. Sending a whole week each time means a missed night fixes itself.

Setup takes about 15 minutes. You need: your iPhone, the Shortcuts app, and a GitHub token.

## 1. Let MacroFactor write to Apple Health

In MacroFactor's settings, open the Apple Health integration and turn on writing **nutrition**
(energy, protein, carbs, fat) and **weight**. Check the Health app afterwards: Browse →
Nutrition → Protein should show MacroFactor as a source.

## 2. Make a GitHub token that can only poke this repo

1. Open <https://github.com/settings/personal-access-tokens/new> (fine-grained token).
2. **Name:** `Bisonman shortcut`. **Expiration:** custom, pick a date after race day, such as Jul 31 2027.
3. **Repository access:** Only select repositories → `Kupcak3d/Bisonman`.
4. **Permissions → Repository permissions → Contents:** Read and write. Leave everything else at No access.
5. Generate, and copy the token (starts with `github_pat_`). You'll paste it into the Shortcut once.

Keep the token in the Shortcut only. Don't share the Shortcut with anyone, since the token is inside it.

## 3. Build the Shortcut

Shortcuts app → **+** → name it **Bisonman fuel sync**. Add these actions in order (search
for each name in the action list):

**Read Health (5 actions + 5 "Add to Variable")**

1. **Find Health Samples** → tap *Type* → **Dietary Energy**. Tap *Add Filter* → **Start Date** · *is in the last* · **7 days**. Leave *Limit* off.
2. **Add to Variable** → variable name **Samples**.
3. Long-press the Find action → **Duplicate**, drag the copy below step 2, change *Type* to **Protein**. Add another **Add to Variable** → **Samples** after it.
4. Do the same for **Carbohydrates**, **Total Fat** and **Weight** (Body Mass). You end up with five Find / Add to Variable pairs.

**Turn the samples into text**

5. **Repeat with Each** → item in **Samples**.
6. Inside the repeat, add **Text**. Don't type the words "Repeat Item" — each part is a blue
   variable token you insert. Build the line like this:
   - Tap in the text field. In the bar above the keyboard, tap **Repeat Item**. A blue
     *Repeat Item* token appears. Tap the token and pick **Type**.
   - Type a `|` (vertical bar).
   - Insert **Repeat Item** again, tap it, pick **Start Date**, set *Date Format* to
     **ISO 8601** and turn on *Include ISO 8601 Time*.
   - Type `|`, insert **Repeat Item** → **Value**, type `|`, insert **Repeat Item** → **Unit**.

   Done right, it shows four blue tokens with three `|` between them, and no square brackets.

7. After **End Repeat** (and before step 8), add **Combine Text** → *Repeat Results* with **New Lines**.

**Send it**

8. **Get Contents of URL**
   - URL: `https://api.github.com/repos/Kupcak3d/Bisonman/dispatches`
   - Tap *Show More*. **Method:** POST
   - **Headers** (tap *Add new header* exactly three times; delete any empty Key/Text row, since a blank header breaks the request):
     - `Authorization` → `Bearer github_pat_…your token…`
     - `Accept` → `application/vnd.github+json`
     - `X-GitHub-Api-Version` → `2022-11-28`
   - **Request Body:** JSON, with two fields:
     - `event_type` (Text) → `nutrition`
     - `client_payload` (Dictionary) → tap it (it says *0 items*), tap *Add new field* → **Text**, key `samples`, and for the value pick the **Combined Text** variable. It should then say *1 item*.

Steps 7 and 8 go **after** End Repeat, not inside the loop. If they're inside, the Shortcut
sends one request per sample and you'll see the same reply many times.

That's it. GitHub replies with an empty body (HTTP 204) when it works, so there's nothing to show.

**First run:** tap ▶. iOS asks to let the Shortcut read Health data: allow all five types. Then
open <https://github.com/Kupcak3d/Bisonman/actions>: a new *Update dashboard* run triggered by
`repository_dispatch` should appear within a few seconds, and the Fueling card fills in a
couple of minutes later. If nothing appears, add a **Show Result** action after step 8 to see
GitHub's reply:

| Reply | Fix |
|---|---|
| 401 "Requires authentication" | The Authorization header isn't being sent: check it's under Headers, spelled `Authorization`, value `Bearer github_pat_…` |
| 401 "Bad credentials" | The token is wrong or expired: paste it again |
| 404 | The token can't see the repo, or lacks *Contents: Read and write* |
| 422 "event type is not a permitted key" | The body key must be `event_type`, with an underscore |
| 422 about `client_payload` | `client_payload` must be a **Dictionary**, with `samples` (Text) inside it |

## 4. Run it automatically

Health data is locked while your phone is locked, so trigger it when the phone is in use:

1. Shortcuts → **Automation** → **+** → **App** → choose **MacroFactor** → tick **Is Closed** (untick *Is Opened*) → **Run Immediately** → pick **Bisonman fuel sync**.
2. Optional backup: another automation, **Time of Day** → 9:00 PM daily → **Run Immediately** → same shortcut. It may skip on nights the phone is locked at 9; the app trigger covers those.

Each run starts a dashboard rebuild (about two minutes). If several runs queue up, GitHub keeps
only the newest, which already holds the whole week.

## What the dashboard does with it

- Food totals are summed per day and kept in `data/nutrition.json` in the Actions cache with
  the rest of the synced data. Nothing is committed to the repo.
- Targets show in g/kg by default, because the dashboard page is public and gram targets give
  away body weight. To show grams, set `"fuel_in_grams": true` under `athlete` in
  `plan/plan.json`. Grams then use your latest weigh-in from Apple Health, or `athlete.weight_kg`
  until one arrives.
- Optional: set `athlete.height_cm` (or a `HEIGHT_CM` repo secret to keep it out of the repo). For heavier builds, per-kg guidance written for lean endurance athletes
  overshoots, so above 120% of ideal body weight the targets use an adjusted weight: ideal
  (Devine formula) plus 40% of the difference.
- Daily carb target by training time that day (a hard session moves up a band):
  rest 3–4 g/kg · under 1 h 4–5 · 1–2 h 5–7 · 2–3 h 6–8 · 3 h+ 8–10. Protein 1.6–2.0 g/kg every day.
- Calorie goal: the middle of the carb and protein ranges at 4 kcal/g plus fat at 1 g/kg (9 kcal/g).
  To use a fixed number instead (such as MacroFactor's target), set `athlete.kcal_goal` in `plan/plan.json`.
- `athlete.protein_goal_g` sets a fixed protein goal (±10 g). The extra calories come out of fat,
  so the calorie and carb goals stay the same.
- Sessions of 75 min or more get in-session fueling: 30–60 g carbs/h, or 60–90 g/h for 2.5 h+,
  bricks and races. Use the long rides to train your gut up to race day's 80–90 g/h.
