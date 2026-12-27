"use strict";
// Month price calendar: cheapest fare for every departure day of a month, filled in week by week.
// Google no longer serves a calendar grid, so each day is a real search (cached on the server).

const calState = { month: null, prices: {}, loading: false, req: 0 };

function monthStart(iso) { return iso.slice(0, 8) + "01"; }

async function openPriceCalendar() {
  if (!state.params) return;
  calState.month = monthStart(state.params.depart);
  calState.prices = {};
  const body = openModal("Price calendar", `<div id="calBody"></div>`, { wide: true, onClose: () => { calState.req++; } });
  body.addEventListener("click", e => {
    const nav = e.target.closest("[data-cal]");
    if (nav) {
      const d = new Date(calState.month + "T12:00");
      d.setMonth(d.getMonth() + (nav.dataset.cal === "next" ? 1 : -1));
      calState.month = iso(d).slice(0, 8) + "01";
      fillCalendar();
      return;
    }
    const day = e.target.closest(".cal-day[data-d]:not(.past)");
    if (day) {
      const p = state.params, len = p.return_date ? (Date.parse(p.return_date) - Date.parse(p.depart)) / 864e5 : null;
      $("#depart").value = day.dataset.d;
      if (len != null) { $("#ret").value = addDays(day.dataset.d, len); $("#ret").min = day.dataset.d; }
      closeModal();
      runSearch();
    }
  });
  fillCalendar();
}

function drawCalendar() {
  const box = $("#calBody");
  if (!box) return;
  const first = new Date(calState.month + "T12:00");
  const year = first.getFullYear(), month = first.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;  // weeks start on Monday
  const p = state.params;
  const monthPrices = Object.entries(calState.prices).filter(([d]) => d.startsWith(calState.month.slice(0, 7))).map(([, v]) => v).filter(v => v != null);
  const lo = monthPrices.length ? Math.min(...monthPrices) : null, hi = monthPrices.length ? Math.max(...monthPrices) : null;
  const band = v => v == null || lo == null || hi === lo ? "" : v <= lo + (hi - lo) / 3 ? "low" : v >= hi - (hi - lo) / 3 ? "high" : "mid";
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<div class="cal-day empty"></div>`);
  for (let n = 1; n <= days; n++) {
    const d = `${year}-${String(month + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
    const v = calState.prices[d];
    const past = d < today();
    const loading = !past && !(d in calState.prices);
    cells.push(`<button type="button" class="cal-day ${past ? "past" : ""} ${band(v)} ${d === p.depart ? "cur" : ""} ${v != null && v === lo ? "best" : ""}" data-d="${d}" ${past ? "disabled" : ""}>
      <span class="cal-n">${n}</span><span class="cal-p">${past ? "" : loading ? '<span class="dot-load"></span>' : v == null ? "—" : money(v, true)}</span></button>`);
  }
  const filled = monthPrices.length, total = days - Object.keys(calState.prices).filter(d => d.startsWith(calState.month.slice(0, 7)) && d < today()).length;
  box.innerHTML = `
    <div class="cal-head">
      <button type="button" class="btn small-btn" data-cal="prev" ${calState.month <= monthStart(today()) ? "disabled" : ""}>‹</button>
      <h3>${first.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h3>
      <button type="button" class="btn small-btn" data-cal="next">›</button>
    </div>
    <p class="muted small cal-sub">Cheapest ${p.return_date ? "round trip" : "one-way fare"} ${p.origin} → ${p.destination} for each departure day${p.return_date ? ", same trip length" : ""}.
      ${calState.loading ? "Filling in the month…" : lo != null ? `Cheapest: <b class="down">${money(lo)}</b>. Click a day to search it.` : ""}</p>
    <div class="cal-grid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(w => `<div class="cal-w">${w}</div>`).join("")}${cells.join("")}</div>
    <div class="cal-legend small"><span class="lg low"></span>Cheaper <span class="lg mid"></span>Average <span class="lg high"></span>Pricier</div>`;
  void filled; void total;
}

async function fillCalendar() {
  const id = ++calState.req;
  const first = new Date(calState.month + "T12:00");
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  calState.loading = true;
  drawCalendar();
  // Week chunks: each /api/dates call covers 7 days (±3 around its centre).
  for (let centre = 4; centre <= days + 3; centre += 7) {
    if (id !== calState.req) return;
    const d = new Date(first); d.setDate(centre);
    const c = iso(d);
    const lastOfWeek = addDays(c, 3);
    if (lastOfWeek < today()) continue;
    try {
      const extra = { days: 3, ...(flexOpts.stops !== "any" ? { max_stops: flexOpts.stops } : {}) };
      const r = await api("/api/dates", { ...state.params, depart: c < today() ? today() : c,
        ...(state.params.return_date ? { return_date: addDays(c < today() ? today() : c, (Date.parse(state.params.return_date) - Date.parse(state.params.depart)) / 864e5) } : {}) }, extra);
      if (id !== calState.req) return;
      r.dates.forEach(x => { calState.prices[x.depart] = x.price; });
    } catch { /* leave those days empty */ }
    drawCalendar();
  }
  calState.loading = false;
  drawCalendar();
}
