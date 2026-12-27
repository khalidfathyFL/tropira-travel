"use strict";
// My trips: trips saved from the Review step, stored in this browser / app (localStorage).

const TRIPS_KEY = "tropira.trips";

function loadTrips() {
  try { return JSON.parse(localStorage.getItem(TRIPS_KEY) || "[]"); } catch { return []; }
}
function storeTrips(list) {
  try { localStorage.setItem(TRIPS_KEY, JSON.stringify(list)); } catch { /* storage blocked */ }
  drawTripsCount();
}
function drawTripsCount() {
  const n = loadTrips().length;
  $("#tripsCount").hidden = !n;
  $("#tripsCount").textContent = n;
}

function toast(msg) {
  let el = $("#toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove("show"), 2600);
}

const slimFlight = f => f && {
  departure: f.departure, arrival: f.arrival, airlines: f.airlines, stops: f.stops, minutes: f.minutes, price: f.price,
  legs: f.legs.map(l => ({ from: l.from, to: l.to, departure: l.departure, arrival: l.arrival, flight_number: l.flight_number })),
};

function saveCurrentTrip() {
  const p = state.params;
  const h = hotelState.chosen, s = h ? stayFor() : null;
  const trip = {
    id: Date.now().toString(36),
    saved: new Date().toISOString(),
    params: p,
    pax: { ...pax },
    out: slimFlight(state.chosenOut),
    ret: slimFlight(state.chosenRet),
    hotel: h ? { name: h.hotel.name, stars: h.hotel.stars, address: h.detail?.address || null, phone: h.detail?.phone || null,
      price: h.hotel.price, checkIn: s.checkIn, checkOut: s.checkOut } : null,
  };
  const list = loadTrips().filter(t => !(t.params && JSON.stringify(t.params) === JSON.stringify(p) && t.out?.departure === trip.out?.departure));
  list.unshift(trip);
  storeTrips(list.slice(0, 50));
  toast("Saved to My trips ★");
}

function tripLine(f) {
  return `${clock(f.departure)} – ${clock(f.arrival)} · ${f.legs[0].from}–${f.legs[f.legs.length - 1].to} · ${f.legs.map(l => l.flight_number).join(", ")}`;
}

function tripShareText(t) {
  const lines = [`My Tropira trip: ${airportLabel(t.params.origin)} → ${airportLabel(t.params.destination)}`, ""];
  lines.push(`Departing ${niceDate(t.out.departure)}: ${tripLine(t.out)}`);
  if (t.ret) lines.push(`Returning ${niceDate(t.ret.departure)}: ${tripLine(t.ret)}`);
  if (t.hotel) lines.push("", `Hotel: ${t.hotel.name} · ${niceDate(t.hotel.checkIn)} – ${niceDate(t.hotel.checkOut)}`);
  return lines.join("\n");
}

function renderTrips() {
  drawTripsCount();
  const list = loadTrips();
  if (!list.length) {
    $("#tripsList").innerHTML = `<div class="empty-tab card"><img src="static/logo-mark.svg" alt="">
      <h3>No saved trips yet</h3><p class="muted">Search flights, pick your departing and return flights, then press <b>★ Save trip</b> on the Review step.</p>
      <button type="button" class="btn primary" data-go-flights>Search flights</button></div>`;
    return;
  }
  $("#tripsList").innerHTML = `<div class="trips">${list.map(t => {
    const p = t.params, past = p.depart < today();
    return `<article class="trip card ${past ? "past" : ""}" data-id="${esc(t.id)}">
      <div class="trip-head">
        <div>
          <h3>${esc(airportLabel(p.origin))} → ${esc(airportLabel(p.destination))}</h3>
          <div class="muted small">${p.return_date ? "Round trip" : "One way"} · ${niceDate(p.depart)}${p.return_date ? ` – ${niceDate(p.return_date)}` : ""} · ${SEATS[p.seat] || esc(p.seat)}${past ? " · <b>past trip</b>" : ""}</div>
        </div>
        <div class="trip-price">${money((t.ret || t.out).price, false, p.currency)}<span class="muted small">price seen</span></div>
      </div>
      <ul class="trip-legs">
        <li><span class="t-label">Departing</span>${esc(tripLine(t.out))}</li>
        ${t.ret ? `<li><span class="t-label">Returning</span>${esc(tripLine(t.ret))}</li>` : ""}
        ${t.hotel ? `<li><span class="t-label">Hotel</span>${esc(t.hotel.name)}${t.hotel.stars ? ` ${"★".repeat(t.hotel.stars)}` : ""} · ${niceDate(t.hotel.checkIn)} – ${niceDate(t.hotel.checkOut)}</li>` : ""}
      </ul>
      <div class="trip-actions">
        <button type="button" class="btn small-btn primary" data-t="open">Check today's prices</button>
        <a class="btn small-btn" target="_blank" rel="noopener" href="https://wa.me/${esc(CO.whatsapp)}?text=${encodeURIComponent("Hello Tropira, I'd like to book this trip:\n\n" + tripShareText(t))}">Book with Tropira</a>
        <button type="button" class="btn small-btn" data-t="share">Copy</button>
        <button type="button" class="text-btn danger" data-t="delete">Delete</button>
      </div>
    </article>`;
  }).join("")}</div>`;
}

$("#tripsList").addEventListener("click", e => {
  if (e.target.closest("[data-go-flights]")) return switchTab("flights");
  const b = e.target.closest("[data-t]");
  if (!b) return;
  const id = b.closest(".trip").dataset.id;
  const t = loadTrips().find(x => x.id === id);
  if (!t) return;
  if (b.dataset.t === "delete") { storeTrips(loadTrips().filter(x => x.id !== id)); renderTrips(); toast("Trip deleted"); }
  if (b.dataset.t === "share") navigator.clipboard.writeText(tripShareText(t)).then(() => toast("Trip copied"), () => toast("Couldn't copy"));
  if (b.dataset.t === "open") {
    const p = t.params;
    const q = new URLSearchParams({ from: p.origin, to: p.destination, d: p.depart, a: p.adults, cls: p.seat, cur: p.currency });
    if (p.return_date) q.set("r", p.return_date);
    if (p.children) q.set("c", p.children);
    location.href = location.pathname + "?" + q;
  }
});

$("#chosen").addEventListener("click", e => {
  if (e.target.closest("[data-save-trip]")) saveCurrentTrip();
  if (e.target.closest("[data-trip-quote]")) quoteCurrentTrip();
});

// Review step -> quote: one flight item (whole party) and the hotel if one is chosen.
function quoteCurrentTrip() {
  const p = state.params, out = state.chosenOut, ret = state.chosenRet;
  const n = Object.values(pax).reduce((s, x) => s + x, 0);
  const legLine = f => `${f.legs.map(l => l.flight_number).join(", ")} ${clock(f.departure)}–${clock(f.arrival)}`;
  const dest = AIRPORTS.find(a => a.code === p.destination)?.city || p.destination;
  addQuoteItem({ type: "flight",
    title: `Flights ${p.origin} ${ret ? "⇄" : "→"} ${p.destination} · ${SEATS[p.seat]}`,
    details: `${niceDate(out.departure)}: ${legLine(out)}${ret ? ` · ${niceDate(ret.departure)}: ${legLine(ret)}` : ""} · ${n} passenger${n > 1 ? "s" : ""}${bagsText(p)}`,
    cost: (ret || out).price, qty: 1 },
    { title: `Trip to ${dest}, ${niceDate(p.depart)}`, trip: { params: p } });
  const h = hotelState.chosen, s = h ? stayFor() : null;
  if (h && s) {
    const nights = nightsOf(s);
    addQuoteItem({ type: "hotel", title: `${h.hotel.name}${h.hotel.stars ? " " + "★".repeat(h.hotel.stars) : ""}`,
      details: `${niceDate(s.checkIn)} – ${niceDate(s.checkOut)} · ${nights} night${nights > 1 ? "s" : ""}`, cost: h.hotel.price, qty: nights });
  }
}

drawTripsCount();
