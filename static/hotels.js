"use strict";
// Hotels at the destination for the chosen trip. Shown on the Review trip step.
// Uses helpers and state from app.js ($, esc, money, niceDate, state, pax, AIRPORTS...).

const hotelState = {
  key: null,          // identity of the stay the results belong to
  loading: false, error: null, data: null,
  sort: "relevance", stars: new Set(), minRating: "", freeCancel: false,
  nights: 3,          // one-way trips only
  open: null,         // hotel key with deals panel open
  page: 1,            // shown page (PER_PAGE hotels each)
  loadingMore: false,
  details: {},        // key -> {loading} | {error} | detail
  chosen: null,       // {hotel, detail}
  tabStay: null,      // stay searched in the Hotels tab
  showMap: true,      // map of the hotels on the current page
  mapInst: null,
};
const hotelTabMode = () => activeTab === "hotels";

function stayFor() {
  if (hotelTabMode()) return hotelState.tabStay;
  const p = state.params, out = state.chosenOut, ret = state.chosenRet;
  if (!out) return null;
  const land = out.legs[out.legs.length - 1];
  const checkIn = land.arrival.slice(0, 10);
  const checkOut = ret ? ret.departure.slice(0, 10) : addDays(checkIn, hotelState.nights);
  const city = AIRPORTS.find(a => a.code === p.destination)?.city || land.to_name;
  return { city, checkIn, checkOut, adults: pax.adults, children: pax.children, currency: p.currency };
}
const stayKey = s => [s.city, s.checkIn, s.checkOut, s.adults, s.children, s.currency,
  hotelState.sort, [...hotelState.stars].sort().join(","), hotelState.minRating, hotelState.freeCancel].join("|");
const nightsOf = s => Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 864e5);
const PER_PAGE = 10;
const bigImage = url => url ? url.replace(/=[^=/]*$/, "=w480-h320-n-k-no") : null;
const starsText = n => n ? "★".repeat(n) : "";

async function loadHotels() {
  const s = stayFor();
  if (!s || nightsOf(s) < 1) { renderHotels(); return; }
  const key = stayKey(s);
  // A hotel chosen for other dates or another city no longer fits this trip.
  if (!hotelTabMode() && hotelState.chosen && hotelState.chosen.stay !== [s.city, s.checkIn, s.checkOut].join("|")) {
    hotelState.chosen = null;
    renderSummary();
  }
  if (hotelState.key === key && (hotelState.data || hotelState.loading)) { renderHotels(); return; }
  Object.assign(hotelState, { key, loading: true, error: null, data: null, open: null, page: 1 });
  renderHotels();
  try {
    const data = await api("/api/hotels", hotelQuery(s, 0));
    if (hotelState.key !== key) return;
    hotelState.data = { ...data, hotels: sortHotels(data.hotels) };
  } catch (e) {
    if (hotelState.key === key) hotelState.error = e.message;
  }
  if (hotelState.key === key) hotelState.loading = false;
  renderHotels();
}

function hotelQuery(s, batch) {
  return {
    city: s.city, check_in: s.checkIn, check_out: s.checkOut, adults: s.adults, children: s.children,
    currency: s.currency, sort: hotelState.sort, batch,
    ...(hotelState.stars.size ? { stars: [...hotelState.stars].sort().join(",") } : {}),
    ...(hotelState.minRating ? { min_rating: hotelState.minRating } : {}),
    ...(hotelState.freeCancel ? { free_cancellation: true } : {}),
  };
}

// Batches arrive one by one, so keep the whole loaded list in the chosen order.
function sortHotels(list) {
  const by = {
    price: (a, b) => a.price - b.price,
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.reviews || 0) - (a.reviews || 0),
    reviews: (a, b) => (b.reviews || 0) - (a.reviews || 0),
  }[hotelState.sort];
  return by ? [...list].sort(by) : list;
}

// Fetch the next batch from the server and append it (no duplicates).
async function loadMoreHotels() {
  const d = hotelState.data, s = stayFor();
  if (!d || d.next_batch == null || hotelState.loadingMore) return false;
  const key = hotelState.key;
  hotelState.loadingMore = true;
  renderHotels();
  let added = false;
  try {
    const more = await api("/api/hotels", hotelQuery(s, d.next_batch));
    if (hotelState.key !== key) return false;
    const have = new Set(d.hotels.map(h => h.key));
    const fresh = more.hotels.filter(h => !have.has(h.key));
    added = fresh.length > 0;
    hotelState.data = { ...d, next_batch: more.next_batch, hotels: sortHotels(d.hotels.concat(fresh)) };
  } catch {
    hotelState.data = { ...d, next_batch: d.next_batch };  // keep the button; user can retry
  }
  hotelState.loadingMore = false;
  renderHotels();
  return added;
}

async function goHotelPage(n) {
  const d = hotelState.data;
  if (!d) return;
  const pages = Math.max(1, Math.ceil(d.hotels.length / PER_PAGE));
  if (n > pages && d.next_batch != null) {
    await loadMoreHotels();
  }
  const newPages = Math.max(1, Math.ceil(hotelState.data.hotels.length / PER_PAGE));
  hotelState.page = Math.min(Math.max(1, n), newPages);
  hotelState.open = null;
  renderHotels();
  $("#hotels .hotels-head")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function pagerHTML(total, more) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const cur = hotelState.page;
  const nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const from = (cur - 1) * PER_PAGE + 1, to = Math.min(total, cur * PER_PAGE);
  const canNext = cur < pages || more;
  return `<nav class="pager" aria-label="Hotel pages">
    <span class="muted small">Showing ${from}–${to} of ${total}${more ? "+" : ""} hotels</span>
    <div class="pager-btns">
      <button type="button" class="btn small-btn" data-hpage="${cur - 1}" ${cur <= 1 ? "disabled" : ""}>‹ Previous</button>
      ${nums.map(n => n === "…" ? `<span class="pager-gap">…</span>`
        : `<button type="button" class="pg ${n === cur ? "on" : ""}" data-hpage="${n}" aria-current="${n === cur ? "page" : "false"}">${n}</button>`).join("")}
      <button type="button" class="btn small-btn" data-hpage="${cur + 1}" ${canNext && !hotelState.loadingMore ? "" : "disabled"}>
        ${hotelState.loadingMore ? "Loading more…" : more && cur >= pages ? "Load more ›" : "Next ›"}</button>
    </div>
  </nav>`;
}

async function loadHotelDetail(h) {
  const s = stayFor();
  hotelState.details[h.key] = { loading: true };
  renderHotels();
  try {
    hotelState.details[h.key] = await api("/api/hotels/detail", { key: h.key, check_in: s.checkIn, check_out: s.checkOut, currency: s.currency });
  } catch (e) {
    hotelState.details[h.key] = { error: e.message };
  }
  renderHotels();
  return hotelState.details[h.key];
}

function renderHotels() {
  if (hotelState.mapInst) { hotelState.mapInst.remove(); hotelState.mapInst = null; }
  const tab = hotelTabMode();
  const el = tab ? $("#hotelsTab") : $("#hotels");
  const s = tab ? hotelState.tabStay : state.step === "done" ? stayFor() : null;
  if (!s) {
    el.innerHTML = tab ? `<div class="empty-tab card"><img src="static/logo-mark.svg" alt="">
      <h3>Where are you staying?</h3><p class="muted">Pick a city and your dates to see hotels with live prices.</p></div>` : "";
    return;
  }
  const nights = nightsOf(s);
  const oneWay = !tab && !state.chosenRet;
  const head = `
    <div class="hotels-head">
      <div>
        <h2>Hotels in ${esc(s.city)}</h2>
        <div class="muted">${niceDate(s.checkIn)} – ${niceDate(s.checkOut)} · ${nights} night${nights === 1 ? "" : "s"} · ${s.adults + s.children} guest${s.adults + s.children > 1 ? "s" : ""}</div>
      </div>
      ${oneWay ? `<label class="sort">Nights <select data-h="nights">${Array.from({ length: 14 }, (_, i) => i + 1).map(n =>
        `<option ${n === hotelState.nights ? "selected" : ""}>${n}</option>`).join("")}</select></label>` : ""}
    </div>
    <div class="hotel-filters">
      <label class="sort">Sort <select data-h="sort">
        ${[["relevance", "Recommended"], ["price", "Lowest price"], ["rating", "Highest rating"], ["reviews", "Most reviewed"]].map(([v, l]) =>
          `<option value="${v}" ${hotelState.sort === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      <div class="segctl" role="group" aria-label="Hotel class">${[3, 4, 5].map(n =>
        `<button type="button" data-hstar="${n}" aria-pressed="${hotelState.stars.has(n)}">${n}★</button>`).join("")}</div>
      <label class="sort">Rating <select data-h="rating">
        ${[["", "Any"], ["3.5", "3.5+"], ["4.0", "4.0+"], ["4.5", "4.5+"]].map(([v, l]) =>
          `<option value="${v}" ${hotelState.minRating === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      <label class="check"><input type="checkbox" data-h="free" ${hotelState.freeCancel ? "checked" : ""}> Free cancellation</label>
      <label class="check map-toggle"><input type="checkbox" data-h="map" ${hotelState.showMap ? "checked" : ""}> Show map</label>
    </div>`;

  if (nights < 1) {
    el.innerHTML = `<section class="card hotels">${head}<div class="state"><p>You fly back the same day, so no hotel is needed.</p></div></section>`;
    return;
  }
  let body;
  if (hotelState.loading) {
    body = Array.from({ length: 3 }, () => `<div class="hotel skeleton-h"><div class="h-img"></div><div class="h-lines"><i></i><i></i><i></i></div></div>`).join("");
  } else if (hotelState.error) {
    body = `<div class="state err"><h3>Couldn't load hotels</h3><p>${esc(hotelState.error)}</p><button class="btn" data-h-retry>Try again</button></div>`;
  } else if (!hotelState.data?.hotels.length) {
    body = `<div class="state"><h3>No hotels match</h3><p>Try fewer filters.</p></div>`;
  } else {
    const all = hotelState.data.hotels;
    const cheapest = Math.min(...all.map(h => h.price));
    const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
    if (hotelState.page > pages) hotelState.page = pages;
    const start = (hotelState.page - 1) * PER_PAGE;
    body = (hotelState.showMap ? `<div class="hotel-map" id="${tab ? "hotelMapTab" : "hotelMapTrip"}" role="region" aria-label="Map of these hotels"></div>` : "")
      + all.slice(start, start + PER_PAGE).map(h => hotelCard(h, nights, cheapest)).join("")
      + pagerHTML(all.length, hotelState.data.next_batch != null);
  }
  el.innerHTML = `<section class="card hotels">${head}<div class="hotel-list">${body}</div>
    <div class="muted small hotels-note">Hotel prices are per night from Google Hotels and may exclude local taxes. Booking happens on the hotel or travel site.</div></section>`;
  drawHotelMap(tab);
}

// Price pins for the hotels on this page; clicking one highlights its card.
function drawHotelMap(tab) {
  const box = $(tab ? "#hotelMapTab" : "#hotelMapTrip");
  if (!box || typeof L === "undefined" || !hotelState.data) return;
  const start = (hotelState.page - 1) * PER_PAGE;
  const shown = hotelState.data.hotels.slice(start, start + PER_PAGE).filter(h => h.lat && h.lng);
  if (!shown.length) { box.remove(); return; }
  const map = makeMap(box);
  hotelState.mapInst = map;
  shown.forEach(h => {
    const chosen = hotelState.chosen?.hotel.key === h.key;
    L.marker([h.lat, h.lng], { icon: pinIcon(money(h.price, true), "pin-price" + (chosen ? " chosen" : "")), riseOnHover: true })
      .bindPopup(`<b>${esc(h.name)}</b><br>${h.stars ? "★".repeat(h.stars) + " · " : ""}${h.rating ? h.rating.toFixed(1) + " rating · " : ""}${money(h.price)}/night<br>
        <a href="${directionsUrl(h.lat, h.lng)}" target="_blank" rel="noopener">Directions</a>`)
      .on("click", () => {
        const card = document.querySelector(`.hotel[data-key="${CSS.escape(h.key)}"]`);
        if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 1400); }
      })
      .addTo(map);
  });
  fitTo(map, shown.map(h => [h.lat, h.lng]), 15);
}

function hotelCard(h, nights, cheapest) {
  const chosen = hotelState.chosen?.hotel.key === h.key;
  const open = hotelState.open === h.key;
  const near = h.nearby[0];
  const img = bigImage(h.image);
  return `<article class="hotel ${chosen ? "chosen" : ""}" data-key="${esc(h.key)}">
    <div class="h-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" data-himg>` : ""}</div>
    <div class="h-main">
      <div class="h-name">${esc(h.name)}</div>
      <div class="h-meta">
        ${h.stars ? `<span class="h-stars" title="${h.stars}-star hotel">${starsText(h.stars)}</span>` : ""}
        ${h.rating ? `<span class="h-rating">${h.rating.toFixed(1)}</span><span class="muted">${h.reviews ? `(${h.reviews.toLocaleString()} reviews)` : ""}</span>` : ""}
      </div>
      ${h.amenities.length ? `<div class="h-amen">${h.amenities.slice(0, 4).map(a => `<span>${esc(a)}</span>`).join("")}</div>` : ""}
      ${near ? `<div class="muted small">${near.minutes} min ${near.mode === "walk" ? "walk" : "by transit"} to ${esc(near.name)}</div>` : ""}
    </div>
    <div class="h-side">
      ${h.deal_pct ? `<span class="h-deal">${h.deal_pct}% less than usual</span>` : ""}
      <div class="h-price ${h.price === cheapest ? "cheap" : ""}">${money(h.price)}<span>/night</span></div>
      <div class="muted small">${money(h.total)} for ${nights} night${nights === 1 ? "" : "s"}</div>
      <div class="h-actions">
        <button type="button" class="btn small-btn" data-hdeals aria-expanded="${open}">${open ? "Hide deals" : "View deals"}</button>
        ${hotelTabMode()
          ? `<button type="button" class="btn small-btn" data-htransfer>Plan transfer</button>`
          : `<button type="button" class="btn small-btn ${chosen ? "primary" : ""}" data-hpick>${chosen ? "Added ✓" : "Add to trip"}</button>`}
      </div>
    </div>
    ${open ? dealsHTML(h) : ""}
  </article>`;
}

function dealsHTML(h) {
  const d = hotelState.details[h.key];
  if (!d || d.loading) return `<div class="h-deals muted">Loading deals…</div>`;
  if (d.error) return `<div class="h-deals"><span class="up">Google is busy right now.</span>
    <button type="button" class="btn small-btn" data-hdeals-retry>Try again</button></div>`;
  const rates = d.rates.length ? `<table class="rates">
      <thead><tr><th>Site</th><th>Cancellation</th><th class="num">Per night</th><th></th></tr></thead>
      <tbody>${d.rates.map(r => `<tr>
        <td>${esc(r.provider)}${r.breakfast ? ` <span class="h-tag">Breakfast</span>` : ""}</td>
        <td class="${r.cancellation === "Free cancellation" ? "down" : "muted"}">${esc(r.cancellation || "—")}</td>
        <td class="num"><b>${money(r.price)}</b></td>
        <td class="num">${r.url ? `<a class="btn small-btn primary" href="${esc(r.url)}" target="_blank" rel="noopener sponsored">Book</a>` : ""}</td>
      </tr>`).join("")}</tbody></table>` : `<div class="muted">No booking sites listed for these dates.</div>`;
  return `<div class="h-deals">
    <div class="h-info">${d.address ? `<div>📍 ${esc(d.address)}</div>` : ""}${d.phone ? `<div>☎ ${esc(d.phone)}</div>` : ""}
      ${d.check_in_time ? `<div class="muted small">Check-in ${esc(d.check_in_time)} · Check-out ${esc(d.check_out_time || "—")}</div>` : ""}</div>
    ${rates}
  </div>`;
}

async function onHotelsClick(e) {
  if (e.target.closest("[data-h-retry]")) { hotelState.key = null; return loadHotels(); }
  const pg = e.target.closest("[data-hpage]:not([disabled])");
  if (pg) return goHotelPage(+pg.dataset.hpage);
  const star = e.target.closest("[data-hstar]");
  if (star) {
    const n = +star.dataset.hstar;
    hotelState.stars.has(n) ? hotelState.stars.delete(n) : hotelState.stars.add(n);
    return loadHotels();
  }
  const card = e.target.closest(".hotel[data-key]");
  if (!card) return;
  const h = hotelState.data?.hotels.find(x => x.key === card.dataset.key);  // any loaded page
  if (!h) return;
  if (e.target.closest("[data-hdeals-retry]")) return loadHotelDetail(h);
  if (e.target.closest("[data-htransfer]")) {
    const s = stayFor();
    const ap = AIRPORTS.find(a => a.city.toLowerCase() === s.city.toLowerCase());
    prefillTransfer({ code: ap?.code, dest: h.name + ", " + s.city, lat: h.lat, lng: h.lng,
      date: s.checkIn, pax: s.adults + s.children });
    switchTab("transfers");
    return;
  }
  if (e.target.closest("[data-hdeals]")) {
    hotelState.open = hotelState.open === h.key ? null : h.key;
    if (hotelState.open && !hotelState.details[h.key]?.rates) loadHotelDetail(h);
    else renderHotels();
    return;
  }
  if (e.target.closest("[data-hpick]")) {
    if (hotelState.chosen?.hotel.key === h.key) hotelState.chosen = null;
    else {
      const d = hotelState.details[h.key]?.rates ? hotelState.details[h.key] : await loadHotelDetail(h);
      const st = stayFor();
      hotelState.chosen = { hotel: h, detail: d?.rates ? d : null, stay: [st.city, st.checkIn, st.checkOut].join("|") };
    }
    renderSummary();
    renderHotels();
  }
}
$("#hotels").addEventListener("click", onHotelsClick);
$("#hotelsTab").addEventListener("click", onHotelsClick);
function onHotelsChange(e) {
  const k = e.target.dataset.h;
  if (k === "sort") hotelState.sort = e.target.value;
  else if (k === "rating") hotelState.minRating = e.target.value;
  else if (k === "free") hotelState.freeCancel = e.target.checked;
  else if (k === "map") { hotelState.showMap = e.target.checked; return renderHotels(); }
  else if (k === "nights") { hotelState.nights = +e.target.value; hotelState.chosen = null; renderSummary(); }
  else return;
  loadHotels();
}
$("#hotels").addEventListener("change", onHotelsChange);
$("#hotelsTab").addEventListener("change", onHotelsChange);

// ---- Hotels tab search form
(function initHotelForm() {
  const cities = [...new Set(AIRPORTS.map(a => a.city))].sort();
  $("#cityList").innerHTML = cities.map(c => `<option value="${esc(c)}">`).join("");
  const inDate = addDays(today(), 14);
  $("#hIn").value = inDate; $("#hIn").min = today();
  $("#hOut").value = addDays(inDate, 3); $("#hOut").min = addDays(inDate, 1);
  $("#hIn").addEventListener("change", () => {
    $("#hOut").min = addDays($("#hIn").value, 1);
    if ($("#hOut").value <= $("#hIn").value) $("#hOut").value = addDays($("#hIn").value, 3);
  });
  $("#hotelForm").addEventListener("submit", e => {
    e.preventDefault();
    hotelState.tabStay = {
      city: $("#hCity").value.trim(), checkIn: $("#hIn").value, checkOut: $("#hOut").value,
      adults: Math.max(1, +$("#hAdults").value || 1), children: Math.max(0, +$("#hKids").value || 0),
      currency: $("#currency").value,
    };
    loadHotels();
  });
  $("#currency").addEventListener("change", () => {
    if (hotelState.tabStay) { hotelState.tabStay = { ...hotelState.tabStay, currency: $("#currency").value }; if (hotelTabMode()) loadHotels(); }
  });
})();
document.addEventListener("error", e => {
  if (e.target instanceof HTMLImageElement && e.target.hasAttribute("data-himg")) e.target.remove();
}, true);

// Chosen hotel block for the trip summary (and the PDF). No prices here on purpose.
function chosenHotelHTML() {
  const c = hotelState.chosen, s = stayFor();
  if (!c || !s) return "";
  const d = c.detail || {};
  const checkIn = d.check_in_time || c.hotel.check_in_time, checkOut = d.check_out_time || c.hotel.check_out_time;
  return `<div class="leg-title">Hotel · ${nightsOf(s)} night${nightsOf(s) === 1 ? "" : "s"}</div>
    <div class="leg-box hotel-box">
      <div class="hb-name">${esc(c.hotel.name)} ${c.hotel.stars ? `<span class="h-stars">${starsText(c.hotel.stars)}</span>` : ""}</div>
      ${d.address ? `<div class="muted">${esc(d.address)}</div>` : ""}
      ${d.phone ? `<div class="muted">${esc(d.phone)}</div>` : ""}
      <div class="hb-dates">
        <div><span class="t-label">Check-in</span><b>${niceDate(s.checkIn)}</b>${checkIn ? ` · from ${esc(checkIn)}` : ""}</div>
        <div><span class="t-label">Check-out</span><b>${niceDate(s.checkOut)}</b>${checkOut ? ` · by ${esc(checkOut)}` : ""}</div>
      </div>
      <button type="button" class="text-btn no-print" data-hremove>Remove hotel</button>
    </div>`;
}
$("#chosen").addEventListener("click", e => {
  if (!e.target.closest("[data-hremove]")) return;
  hotelState.chosen = null;
  renderSummary();
  renderHotels();
});
