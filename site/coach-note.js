// Coach K.O's note, shared by the dashboard and Bernie's world: the headline in her
// speech bubble, and the full breakdown that opens when the bubble is clicked.
// coachNote(data, bubbleEl, detailsEl, onToggle) fills both; onToggle gets true or false.
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const parseDate = (s) => new Date(s + "T12:00:00");
  const shortDate = (s) => { const d = parseDate(s); return `${DOW[d.getDay()]} ${d.toLocaleString("en", { month: "short" })} ${d.getDate()}`; };
  const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  // Answers go through a GitHub issue, which only counts when the repo owner opens it.
  const coachLink = (d, answer, id, label, what) => d.repo
    ? `<a class="coach-act" target="_blank" rel="noopener" href="https://github.com/${esc(d.repo)}/issues/new?template=coach.yml&title=${
        encodeURIComponent(`Coach: ${answer} ${what}`)}&answer=${encodeURIComponent(`${answer} ${id}`)}">${label}</a>` : "";

  window.coachNote = (d, say, more, onToggle) => {
    const c = d.coach;
    if (!c) {
      say.innerHTML = `<p class="coach-bubble"><small class="coach-who">Coach K.O</small>I check your numbers every morning. My first note will show up here.</p>`;
      return;
    }
    const r = c.review, isToday = r.date === d.today;
    const rows = [["Performance", r.performance], ["Fatigue", r.fatigue], ["Strain", r.strain], ["Nutrition", r.nutrition]];
    const changes = c.changes.filter((x) => (x.status === "active" && x.last >= d.today) || (x.status === "undone" && x.made === r.date));
    const open = c.proposals.filter((p) => p.status === "open" || (p.status === "blocked" && p.made >= addDays(d.today, -7)));
    const nChanged = changes.filter((x) => x.status === "active").length, nAsk = open.filter((p) => p.status === "open").length;
    say.innerHTML = `<button class="coach-bubble" type="button" aria-expanded="false" aria-controls="${more.id}">
      <small class="coach-who">Coach K.O <span>${isToday ? "Today" : `From ${shortDate(r.date)}`}</span></small>
      <span class="coach-headline">${esc(r.headline)}</span>
      <span class="coach-foot">${nAsk ? `<span class="coach-tag ask">${nAsk} need${nAsk === 1 ? "s" : ""} your OK</span>` : ""}${
        nChanged ? `<span class="coach-tag">${nChanged} plan change${nChanged === 1 ? "" : "s"}</span>` : ""}<span class="coach-toggle">Full breakdown</span></span></button>`;
    more.innerHTML = `<p class="coach-focus"><b>${isToday ? "Today" : "Focus"}</b> ${esc(r.focus)}</p>
      <dl class="coach-rows">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      ${open.length ? `<h3>Needs your OK</h3><ul class="changes">${open.map((p) => `<li><b>${esc(p.title)}</b> ${
        p.status === "blocked" ? `<span class="muted">not possible right now: ${esc(p.why)}</span>`
          : `${coachLink(d, "ok", p.id, "OK", p.title)} ${coachLink(d, "no", p.id, "No thanks", p.title)}`}<small>${esc(p.reason)}</small>${
        p.changes.map((x) => `<small>${shortDate(x.date)}: ${esc(x.text)}</small>`).join("")}</li>`).join("")}</ul>` : ""}
      ${changes.length ? `<h3>Changed in your plan</h3><ul class="changes">${changes.map((x) => `<li class="${x.status}"><b>${shortDate(x.date)}:</b> ${esc(x.text)} ${
        x.status === "undone" ? `<span class="muted">undone</span>` : coachLink(d, "undo", x.id, "Undo", x.text)}<small>${esc(x.reason)}</small></li>`).join("")}</ul>` : ""}`;
    const btn = say.querySelector("button");
    btn.addEventListener("click", () => {
      const show = more.hidden;
      more.hidden = !show;
      btn.setAttribute("aria-expanded", show);
      btn.querySelector(".coach-toggle").textContent = show ? "Close" : "Full breakdown";
      onToggle?.(show);
    });
  };
})();
