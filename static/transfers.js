"use strict";
// Transfers tab: drive distance/time from an airport, vehicle suggestions, and ways to book.
// Uses helpers from app.js ($, esc, api, setupAutocomplete, codeOf, setAirport, niceDate, AIRPORTS...).

const tState = { loading: false, error: null, data: null, req: 0, coords: null, flight: null, form: null, bias: null, map: null };

setupAutocomplete($("#tAirport"));
$("#tAirport").addEventListener("blur", () => setTimeout(updateBias, 0));
async function updateBias() {
  const code = codeOf($("#tAirport"));
  const q = airportQuery(code, $("#tAirport").value.trim());
  if (!q || q.length < 3) return;
  try {
    const r = await api("/api/places", { q });
    const hit = r.places.find(p => p.kind === "airport") || r.places[0];
    tState.bias = hit ? { lat: hit.lat, lng: hit.lng } : null;
  } catch { /* search still works without a bias */ }
}

// ---- "To" field: type-ahead search for hotels, addresses and landmarks
const PLACE_GLYPH = { hotel: "🏨", airport: "✈", food: "🍽", shop: "🛍", place: "📍" };
let destItems = [], destActive = 0, destTimer = null, destReq = 0;
function drawDest() {
  const list = $("#tDestList");
  list.innerHTML = destItems.map((p, i) => `<li role="option" aria-selected="${i === destActive}" data-i="${i}">
    <span class="code">${PLACE_GLYPH[p.kind] || "📍"}</span><span>${esc(p.name)}<small>${esc(p.area)}</small></span></li>`).join("");
  list.hidden = !destItems.length;
}
function pickDest(p) {
  $("#tDest").value = p.area ? `${p.name}, ${p.area.split(", ").slice(-2).join(", ")}` : p.name;
  tState.coords = { lat: p.lat, lng: p.lng };
  destItems = []; drawDest();
  runTransfer();
}
$("#tDest").addEventListener("input", () => {
  tState.coords = null;
  clearTimeout(destTimer);
  const q = $("#tDest").value.trim();
  if (q.length < 3) { destItems = []; drawDest(); return; }
  destTimer = setTimeout(async () => {
    const id = ++destReq;
    try {
      const r = await api("/api/places", { q, ...(tState.bias ? { near_lat: tState.bias.lat, near_lng: tState.bias.lng } : {}) });
      if (id !== destReq) return;
      destItems = r.places; destActive = 0; drawDest();
    } catch { destItems = []; drawDest(); }
  }, 350);
});
$("#tDest").addEventListener("keydown", e => {
  if ($("#tDestList").hidden) return;
  if (e.key === "ArrowDown") { destActive = (destActive + 1) % destItems.length; drawDest(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { destActive = (destActive - 1 + destItems.length) % destItems.length; drawDest(); e.preventDefault(); }
  else if (e.key === "Enter") { pickDest(destItems[destActive]); e.preventDefault(); }
  else if (e.key === "Escape") { destItems = []; drawDest(); }
});
$("#tDestList").addEventListener("mousedown", e => {
  const li = e.target.closest("li");
  if (li) { pickDest(destItems[+li.dataset.i]); e.preventDefault(); }
});
$("#tDest").addEventListener("blur", () => setTimeout(() => { destItems = []; drawDest(); }, 150));
$("#tDate").value = addDays(today(), 14);
$("#tDate").min = today();

function airportQuery(code, typed) {
  const a = AIRPORTS.find(x => x.code === code);
  if (!a) return typed;
  return `${/airport/i.test(a.name) ? a.name : a.name + " Airport"}, ${a.city}`;
}

// Fill the form from a trip or a hotel and run it.
function prefillTransfer({ code, dest, lat, lng, date, time, pax, bags, flight } = {}) {
  if (code) setAirport($("#tAirport"), code);
  if (dest) $("#tDest").value = dest;
  if (date) $("#tDate").value = date;
  if (time) $("#tTime").value = time;
  if (pax) $("#tPax").value = pax;
  if (bags != null) $("#tBags").value = bags;
  tState.coords = lat != null && lng != null ? { lat, lng } : null;
  tState.flight = flight || null;
  if (code && dest) runTransfer();
}

$("#transferForm").addEventListener("submit", e => { e.preventDefault(); runTransfer(); });

async function runTransfer() {
  const code = codeOf($("#tAirport"));
  const airport = airportQuery(code, $("#tAirport").value.trim());
  const destination = $("#tDest").value.trim();
  if (!airport) return $("#tAirport").focus();
  if (!destination) return $("#tDest").focus();
  const form = {
    code, airport, destination, date: $("#tDate").value, time: $("#tTime").value || "12:00",
    pax: Math.max(1, +$("#tPax").value || 1), bags: Math.max(0, +$("#tBags").value || 0),
  };
  const id = ++tState.req;
  Object.assign(tState, { loading: true, error: null, data: null, form });
  renderTransfer();
  try {
    const data = await api("/api/transfer", {
      airport, destination, passengers: form.pax, bags: form.bags,
      ...(tState.coords ? { dest_lat: tState.coords.lat, dest_lng: tState.coords.lng } : {}),
    });
    if (id !== tState.req) return;
    tState.data = data;
  } catch (err) {
    if (id === tState.req) tState.error = err.message;
  }
  if (id === tState.req) tState.loading = false;
  renderTransfer();
}

function transferRequestText() {
  const f = tState.form, d = tState.data;
  return [
    `Hello ${CO.name}, I'd like an airport transfer:`,
    "",
    `From: ${d ? d.from.name : f.airport}`,
    `To: ${f.destination}`,
    `Date: ${niceDate(f.date)} at ${f.time}`,
    ...(tState.flight ? [`Flight: ${tState.flight}`] : []),
    `Passengers: ${f.pax} · Bags: ${f.bags}`,
    ...(d ? [`Distance: about ${d.km} km (${d.minutes} min drive)`] : []),
    "",
    "Please send me a price. Thank you!",
  ].join("\n");
}

function renderTransfer() {
  const el = $("#transferResult");
  if (tState.map) { tState.map.remove(); tState.map = null; }
  if (tState.loading) {
    el.innerHTML = `<div class="card tr-card"><div class="tr-loading"><span class="spinner"></span> Finding the route…</div></div>`;
    return;
  }
  if (tState.error) {
    el.innerHTML = `<div class="card state err"><h3>Couldn't plan this transfer</h3><p>${esc(tState.error)}</p></div>`;
    return;
  }
  if (!tState.data) {
    el.innerHTML = `<div class="empty-tab card"><img src="static/logo-mark.svg" alt="">
      <h3>Going from the airport to your hotel?</h3>
      <p class="muted">Enter the airport and where you're staying. You'll see the drive time and the best ways to book a ride.</p></div>`;
    return;
  }
  const d = tState.data, f = tState.form;
  const hrs = d.minutes >= 60 ? `${Math.floor(d.minutes / 60)} hr ${d.minutes % 60} min` : `${d.minutes} min`;
  const uber = "https://m.uber.com/ul/?action=setPickup"
    + `&pickup[latitude]=${d.from.lat}&pickup[longitude]=${d.from.lng}&pickup[nickname]=${encodeURIComponent(d.from.name)}`
    + `&dropoff[latitude]=${d.to.lat}&dropoff[longitude]=${d.to.lng}&dropoff[nickname]=${encodeURIComponent(f.destination)}`;
  const gmaps = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${d.from.lat},${d.from.lng}&destination=${d.to.lat},${d.to.lng}`;
  const wa = `https://wa.me/${encodeURIComponent(CO.whatsapp)}?text=${encodeURIComponent(transferRequestText())}`;
  const providers = [
    { name: CO.name, badge: "Recommended", desc: "A driver meets you at arrivals. Pay cash, bank transfer, Vodafone Cash or InstaPay.",
      href: wa, cta: "Request on WhatsApp", primary: true },
    { name: "Uber", desc: "On-demand ride. Pickup and drop-off are filled in for you.", href: uber, cta: "Open in Uber" },
    { name: "Mozio", desc: "Compare shuttles, taxis and private cars from many providers.", href: "https://www.mozio.com/", cta: "Compare on Mozio", copy: true },
    { name: "Careem", desc: "Popular ride app in Egypt, the UAE and Saudi Arabia.", href: "https://www.careem.com/", cta: "Open Careem" },
    { name: "Google Maps", desc: "Turn-by-turn directions if you rent a car.", href: gmaps, cta: "Get directions" },
  ];
  el.innerHTML = `
    <div class="card tr-card">
      <div class="tr-route">
        <div class="tr-points">
          <div class="tr-pt"><span class="dot a"></span><div><b>${esc(d.from.name)}</b><span class="muted">Pickup · ${niceDate(f.date)} at ${esc(f.time)}</span></div></div>
          <div class="tr-line"></div>
          <div class="tr-pt"><span class="dot b"></span><div><b>${esc(f.destination)}</b><span class="muted">${esc(d.to.address || "")}</span></div></div>
        </div>
        <div class="tr-stats">
          <div><span class="tr-big">${d.km}</span><span class="muted">km</span></div>
          <div><span class="tr-big">${hrs}</span><span class="muted">drive${d.estimated ? " (estimate)" : ""}</span></div>
        </div>
      </div>
      <div class="tr-vehicles">
        <span class="muted small">Suggested for ${f.pax} ${f.pax === 1 ? "person" : "people"} and ${f.bags} bag${f.bags === 1 ? "" : "s"}:</span>
        ${d.vehicles.map((v, i) => `<span class="veh ${i === 0 ? "best" : ""}"><b>${esc(v.type)}</b> · ${esc(v.note)}</span>`).join("")}
      </div>
      <div class="tr-map" id="trMap" role="region" aria-label="Route map"></div>
      <div class="muted small tr-map-hint">Drag the <b>B</b> pin or click the map to set the exact drop-off point.</div>
    </div>
    ${agent.enabled ? `<div class="card tr-quote"><div><b>Add this transfer to a quote</b><span class="muted small">Enter what the transfer costs Tropira; your margin is added in the quote.</span></div>
      <input type="number" min="0" step="10" id="trCost" placeholder="Cost (${esc($("#currency").value)})"><button type="button" class="btn small-btn primary" data-tquote>+ Quote</button></div>` : ""}
    <h2 class="section-label">Ways to book</h2>
    <div class="providers">
      ${providers.map(p => `<div class="prov card ${p.primary ? "prov-main" : ""}">
        <div class="prov-head"><b>${esc(p.name)}</b>${p.badge ? `<span class="h-deal">${esc(p.badge)}</span>` : ""}</div>
        <p class="muted small">${esc(p.desc)}</p>
        <div class="prov-actions">
          <a class="btn small-btn ${p.primary ? "primary" : ""}" href="${esc(p.href)}" target="_blank" rel="noopener">${esc(p.cta)} ↗</a>
          ${p.copy ? `<button type="button" class="btn small-btn" data-tcopy>Copy details</button>` : ""}
        </div>
      </div>`).join("")}
    </div>`;
  drawTransferMap();
}
// Live route map: A = airport, B = drop-off (draggable). Dropping B re-plans with the new point.
function drawTransferMap() {
  const d = tState.data, box = $("#trMap");
  if (!d || !box || typeof L === "undefined") return;
  const map = makeMap(box);
  tState.map = map;
  const line = L.polyline(d.line, { className: "route-line" }).addTo(map);
  L.marker([d.from.lat, d.from.lng], { icon: pinIcon("A", "pin-a"), keyboard: false })
    .bindPopup(`<b>${esc(d.from.name)}</b><br><a href="${directionsUrl(d.from.lat, d.from.lng)}" target="_blank" rel="noopener">Directions</a>`).addTo(map);
  const b = L.marker([d.to.lat, d.to.lng], { icon: pinIcon("B", "pin-b"), draggable: true, autoPan: true })
    .bindPopup(`<b>${esc(tState.form.destination)}</b><br><a href="${directionsUrl(d.to.lat, d.to.lng)}" target="_blank" rel="noopener">Directions</a>`).addTo(map);
  fitTo(map, [[d.from.lat, d.from.lng], [d.to.lat, d.to.lng], ...d.line]);
  const moveTo = async (lat, lng) => {
    try {
      const place = await api("/api/reverse", { lat: lat.toFixed(6), lng: lng.toFixed(6) });
      $("#tDest").value = place.area ? `${place.name}, ${place.area.split(", ").slice(-2).join(", ")}` : place.name;
    } catch { $("#tDest").value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`; }
    tState.coords = { lat, lng };
    runTransfer();
  };
  b.on("dragend", () => { const p = b.getLatLng(); moveTo(p.lat, p.lng); });
  map.on("click", ev => { b.setLatLng(ev.latlng); moveTo(ev.latlng.lat, ev.latlng.lng); });
  void line;
}

$("#transferResult").addEventListener("click", e => {
  if (e.target.closest("[data-tquote]")) {
    const d = tState.data, f = tState.form;
    addQuoteItem({ type: "transfer", title: `Transfer: ${d.from.name} → ${f.destination}`,
      details: `${niceDate(f.date)} at ${f.time} · ${f.pax} passenger${f.pax > 1 ? "s" : ""}, ${f.bags} bag${f.bags === 1 ? "" : "s"} · ${d.vehicles[0]?.type || "Car"} · about ${d.km} km`,
      cost: +$("#trCost").value || 0, qty: 1 });
    return;
  }
  const b = e.target.closest("[data-tcopy]");
  if (!b) return;
  navigator.clipboard.writeText(transferRequestText()).then(() => { b.textContent = "Copied ✓"; }, () => { b.textContent = "Couldn't copy"; });
});

// "Plan transfer" on the Review step: airport, landing time and hotel from the trip.
$("#chosen").addEventListener("click", e => {
  if (!e.target.closest("[data-plan-transfer]")) return;
  const p = state.params, out = state.chosenOut, land = out.legs[out.legs.length - 1];
  const h = hotelState.chosen, s = stayFor();
  const city = AIRPORTS.find(a => a.code === p.destination)?.city || land.to_name;
  const arrive = new Date(land.arrival);
  arrive.setMinutes(arrive.getMinutes() + 45);  // time to get through arrivals
  prefillTransfer({
    code: land.to, dest: h ? `${h.hotel.name}, ${city}` : city, lat: h?.hotel.lat, lng: h?.hotel.lng,
    date: iso(arrive), time: arrive.toTimeString().slice(0, 5),
    pax: pax.adults + pax.children + pax.infants_in_seat + pax.infants_on_lap,
    bags: (bags.checked_bags + bags.carry_on_bags) * Math.max(1, pax.adults + pax.children) || 1,
    flight: land.flight_number,
  });
  switchTab("transfers");
});

renderTransfer();
