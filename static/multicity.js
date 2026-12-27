"use strict";
// Multi-city trips (e.g. Cairo → Dubai → Istanbul → Cairo). Each leg is searched as a one-way
// flight and priced as a separate ticket; Google doesn't return true multi-city fares to us.

const mcState = { legs: [], results: [], chosen: [], loading: false };

function mcDefaultLegs() {
  const from = codeOf($("#from")) || "CAI", to = codeOf($("#to")) || "DXB";
  const d0 = $("#depart").value || addDays(today(), 14);
  return [{ from, to, date: d0 }, { from: to, to: "IST", date: addDays(d0, 4) }];
}

function openMultiCity() {
  if (!mcState.legs.length) mcState.legs = mcDefaultLegs();
  const body = openModal("Multi-city trip", `<div id="mcBody"></div>`, { wide: true });
  body.addEventListener("click", onMcClick);
  body.addEventListener("change", onMcChange);
  drawMc();
}

function drawMc() {
  const box = $("#mcBody");
  if (!box) return;
  const total = mcState.chosen.reduce((s, f) => s + (f?.price || 0), 0);
  box.innerHTML = `
    <p class="muted small">Each leg is a separate one-way ticket. Passengers, cabin and currency come from the main search.</p>
    <div class="mc-legs">${mcState.legs.map((l, i) => `
      <div class="mc-leg" data-i="${i}">
        <span class="mc-n">${i + 1}</span>
        <label class="tf"><span>From</span><span class="field ac tf-ac"><input data-mc="from" value="${esc(airportLabel(l.from))}" data-code="${esc(l.from)}"><ul class="ac-list" hidden></ul></span></label>
        <label class="tf"><span>To</span><span class="field ac tf-ac"><input data-mc="to" value="${esc(airportLabel(l.to))}" data-code="${esc(l.to)}"><ul class="ac-list" hidden></ul></span></label>
        <label class="tf"><span>Date</span><input type="date" data-mc="date" value="${esc(l.date)}" min="${today()}"></label>
        ${mcState.legs.length > 2 ? `<button type="button" class="text-btn danger" data-mca="rm">✕</button>` : "<span></span>"}
      </div>`).join("")}</div>
    <div class="mc-actions">
      ${mcState.legs.length < 5 ? `<button type="button" class="btn small-btn" data-mca="add">+ Add leg</button>` : ""}
      <button type="button" class="btn primary" data-mca="search">${mcState.loading ? "Searching…" : "Search all legs"}</button>
    </div>
    ${mcState.results.length ? `<div class="mc-results">${mcState.results.map((r, i) => `
      <section class="mc-res">
        <h3>${i + 1}. ${esc(airportLabel(mcState.legs[i].from))} → ${esc(airportLabel(mcState.legs[i].to))} · ${niceDate(mcState.legs[i].date)}</h3>
        ${r.error ? `<p class="up small">${esc(r.error)}</p>` : !r.flights.length ? `<p class="muted small">No flights found.</p>` : r.flights.slice(0, 5).map((f, j) => `
          <label class="mc-opt ${mcState.chosen[i]?.id === f.id ? "on" : ""}">
            <input type="radio" name="mc${i}" data-pick="${i}:${j}" ${mcState.chosen[i]?.id === f.id ? "checked" : ""}>
            <span class="mc-t">${clock(f.departure)} – ${clock(f.arrival)}${dayDiff(f.departure, f.arrival) > 0 ? "<sup>+1</sup>" : ""}</span>
            <span class="muted small">${esc(f.airlines.join(", "))} · ${f.stops ? f.stops + " stop" + (f.stops > 1 ? "s" : "") : "Nonstop"} · ${dur(f.minutes)}</span>
            <b>${money(f.price)}</b>
          </label>`).join("")}
      </section>`).join("")}</div>
      <div class="q-totals mc-total"><div class="q-sell"><span>Total for all legs</span><b>${money(total)}</b></div>
        <div class="mc-final">
          ${agent.enabled ? `<button type="button" class="btn" data-mca="quote">Add to quote</button>` : ""}
          ${mcState.chosen.filter(Boolean).map((f, i) => `<a class="btn small-btn" target="_blank" rel="noopener" href="${esc(f.booking_url || "#")}">Book leg ${i + 1} ↗</a>`).join("")}
        </div></div>` : ""}`;
  box.querySelectorAll('input[data-mc="from"], input[data-mc="to"]').forEach(setupAutocomplete);
}

function readMcLegs() {
  $$("#mcBody .mc-leg").forEach(row => {
    const l = mcState.legs[+row.dataset.i];
    l.from = codeOf(row.querySelector('[data-mc="from"]')) || l.from;
    l.to = codeOf(row.querySelector('[data-mc="to"]')) || l.to;
    l.date = row.querySelector('[data-mc="date"]').value || l.date;
  });
}

async function onMcClick(e) {
  const b = e.target.closest("[data-mca]");
  if (!b) return;
  readMcLegs();
  const a = b.dataset.mca;
  if (a === "add") { const last = mcState.legs[mcState.legs.length - 1]; mcState.legs.push({ from: last.to, to: mcState.legs[0].from, date: addDays(last.date, 3) }); drawMc(); }
  if (a === "rm") { mcState.legs.splice(+b.closest(".mc-leg").dataset.i, 1); mcState.results = []; mcState.chosen = []; drawMc(); }
  if (a === "search") {
    mcState.loading = true; mcState.results = []; mcState.chosen = []; drawMc();
    const base = readForm() || { adults: 1, children: 0, infants_in_seat: 0, infants_on_lap: 0, seat: "economy", currency: $("#currency").value };
    mcState.results = await Promise.all(mcState.legs.map(async l => {
      try {
        const { return_date, origin_extra, destination_extra, ...oneWay } = base;  // each leg is a one-way search
        const r = await api("/api/flights", { ...oneWay, origin: l.from, destination: l.to, depart: l.date });
        void return_date; void origin_extra; void destination_extra;
        return { flights: r.flights.sort((x, y) => (y.best - x.best) || x.price - y.price) };
      } catch (err) { return { flights: [], error: err.message }; }
    }));
    mcState.chosen = mcState.results.map(r => r.flights[0] || null);
    mcState.loading = false; drawMc();
  }
  if (a === "quote") {
    const n = Object.values(pax).reduce((s, x) => s + x, 0);
    mcState.chosen.forEach((f, i) => {
      if (!f) return;
      const l = mcState.legs[i];
      addQuoteItem({ type: "flight", title: `Flight ${l.from} → ${l.to}, ${niceDate(f.departure)}`,
        details: `${f.airlines.join(", ")} ${f.legs.map(x => x.flight_number).join(", ")} · ${clock(f.departure)}–${clock(f.arrival)} · ${n} passenger${n > 1 ? "s" : ""}`,
        cost: f.price, qty: 1 }, { title: `Multi-city ${mcState.legs.map(x => x.from).join(" → ")} → ${mcState.legs[mcState.legs.length - 1].to}` });
    });
  }
}

function onMcChange(e) {
  const pick = e.target.dataset.pick;
  if (pick) {
    const [i, j] = pick.split(":").map(Number);
    mcState.chosen[i] = mcState.results[i].flights[j];
    readMcLegs(); drawMc();
  }
}
