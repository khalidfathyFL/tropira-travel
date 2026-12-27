"use strict";

// ----------------------------------------------------------------- helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T12:00"); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());

function money(n, compact = false, currency = null) {
  const cur = currency || state.params?.currency || $("#currency").value;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: compact ? 1 : 0, notation: compact ? "compact" : "standard" }).format(n);
  } catch { return `${esc(cur)} ${Math.round(n).toLocaleString()}`; }
}
const clock = s => { const [h, m] = s.slice(11, 16).split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const hourLabel = h => h >= 24 ? "11:59 PM" : `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;
const niceDate = s => new Date(s.slice(0, 10) + "T12:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const dur = m => { const h = Math.floor(m / 60), r = m % 60; return h ? `${h} hr${r ? ` ${r} min` : ""}` : `${r} min`; };
const hourOf = s => +s.slice(11, 13) + +s.slice(14, 16) / 60;
const dayDiff = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
const SEATS = { economy: "Economy", "premium-economy": "Premium economy", business: "Business", first: "First" };
const ICON = {
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>',
};

// ----------------------------------------------------------------- state
const state = {
  params: null,
  step: "out",           // out → ret → done
  out: null, ret: null,  // API responses
  chosenOut: null, chosenRet: null,
  filters: null,
  sort: "best",
  openId: null,
  pop: null,             // open filter popover name
  req: 0,
};
const pax = { adults: 1, children: 0, infants_in_seat: 0, infants_on_lap: 0 };
var activeTab = "flights";

const freshFilters = () => ({ stops: "any", airlines: new Set(), maxPrice: null, depFrom: 0, depTo: 24, arrFrom: 0, arrTo: 24, maxHours: null, lessCO2: false });
// Filters whose ranges depend on the list itself reset when the list changes.
function resetListFilters() {
  const f = state.filters || freshFilters();
  state.filters = { ...f, airlines: new Set(), maxPrice: null, maxHours: null };
}

// ----------------------------------------------------------------- theme + currency
(function initTheme() {
  const saved = store.get("theme");
  if (saved) document.documentElement.dataset.theme = saved;
  $("#themeBtn").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    store.set("theme", document.documentElement.dataset.theme);
  });
  const cur = store.get("currency");
  if (cur) $("#currency").value = cur;
  $("#currency").addEventListener("change", () => {
    store.set("currency", $("#currency").value);
    if (state.params) runSearch();
  });
})();

// ----------------------------------------------------------------- airport autocomplete
function airportLabel(code) {
  const a = AIRPORTS.find(x => x.code === code);
  return a ? `${a.city} (${a.code})` : code;
}
function setAirport(input, code) {
  input.dataset.code = code;
  input.value = airportLabel(code);
}
function codeOf(input) {
  if (input.dataset.code) return input.dataset.code;
  const t = input.value.trim();
  const m = t.match(/\(([A-Za-z]{3})\)\s*$/) || t.match(/^([A-Za-z]{3})$/);
  if (m) return m[1].toUpperCase();
  const hit = matchAirports(t)[0];
  return hit ? hit.code : null;
}
function matchAirports(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const rank = a => a.code.toLowerCase() === q ? 0
    : a.city.toLowerCase().startsWith(q) ? 1
    : a.code.toLowerCase().startsWith(q) ? 2
    : a.name.toLowerCase().includes(q) ? 3
    : a.country.toLowerCase().startsWith(q) ? 4 : 9;
  return AIRPORTS.map(a => [rank(a), a]).filter(x => x[0] < 9).sort((x, y) => x[0] - y[0]).slice(0, 8).map(x => x[1]);
}
function setupAutocomplete(input) {
  const list = input.parentElement.querySelector(".ac-list");
  let items = [], active = 0;
  const close = () => { list.hidden = true; };
  const pick = a => { setAirport(input, a.code); close(); };
  const draw = () => {
    list.innerHTML = items.map((a, i) => `<li role="option" aria-selected="${i === active}" data-i="${i}">
      <span class="code">${a.code}</span><span>${esc(a.city)}, ${esc(a.country)}<small>${esc(a.name)}</small></span></li>`).join("");
    list.hidden = !items.length;
  };
  input.addEventListener("input", () => {
    delete input.dataset.code;
    items = matchAirports(input.value); active = 0; draw();
  });
  input.addEventListener("focus", () => input.select());
  input.addEventListener("keydown", e => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { active = (active + 1) % items.length; draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = (active - 1 + items.length) % items.length; draw(); e.preventDefault(); }
    else if (e.key === "Enter") { pick(items[active]); e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", e => {
    const li = e.target.closest("li");
    if (li) { pick(items[+li.dataset.i]); e.preventDefault(); }
  });
  input.addEventListener("blur", () => {
    close();
    const code = codeOf(input);
    if (code && input.value.trim()) setAirport(input, code);
  });
}
setupAutocomplete($("#from"));
setupAutocomplete($("#to"));
$("#swapBtn").addEventListener("click", () => {
  const a = $("#from"), b = $("#to");
  const [ca, cb] = [codeOf(a), codeOf(b)];
  cb ? setAirport(a, cb) : (a.value = "", delete a.dataset.code);
  ca ? setAirport(b, ca) : (b.value = "", delete b.dataset.code);
});

// ----------------------------------------------------------------- passengers, trip, dates
function drawPax() {
  const total = Object.values(pax).reduce((s, n) => s + n, 0);
  $("#paxLabel").textContent = total;
  $$("#paxPanel .pax-row").forEach(row => {
    const k = row.dataset.k;
    row.querySelector("output").textContent = pax[k];
    const [minus, plus] = row.querySelectorAll("button");
    minus.disabled = pax[k] <= (k === "adults" ? 1 : 0) || (k === "adults" && pax.infants_on_lap >= pax.adults);
    plus.disabled = total >= 9 || (k === "infants_on_lap" && pax.infants_on_lap >= pax.adults);
  });
}
$("#paxBtn").addEventListener("click", () => {
  const p = $("#paxPanel"); p.hidden = !p.hidden;
  $("#paxBtn").setAttribute("aria-expanded", String(!p.hidden));
});
$("#paxDone").addEventListener("click", () => { $("#paxPanel").hidden = true; $("#paxBtn").setAttribute("aria-expanded", "false"); });
$("#paxPanel").addEventListener("click", e => {
  const b = e.target.closest("button[data-d]");
  if (!b) return;
  pax[b.closest(".pax-row").dataset.k] += +b.dataset.d;
  drawPax();
});
// Bags change the fare Google returns, so closing the panel re-runs the search.
const bags = { carry_on_bags: 0, checked_bags: 0 };
let bagsDirty = false;
function drawBags() {
  $$("#bagsPanel .pax-row[data-k]").forEach(row => {
    const k = row.dataset.k;
    row.querySelector("output").textContent = bags[k];
    const [minus, plus] = row.querySelectorAll("button");
    minus.disabled = bags[k] <= 0;
    plus.disabled = bags[k] >= +row.dataset.max;
  });
  const n = bags.carry_on_bags + bags.checked_bags;
  $("#bagsLabel").textContent = n ? `${n} bag${n > 1 ? "s" : ""}` : "Bags";
  $("#bagsBtn").classList.toggle("on", n > 0 || $("#noBasic").checked);
}
function closeBags() {
  $("#bagsPanel").hidden = true;
  $("#bagsBtn").setAttribute("aria-expanded", "false");
  if (bagsDirty && state.params) runSearch();
  bagsDirty = false;
}
$("#bagsBtn").addEventListener("click", () => {
  if (!$("#bagsPanel").hidden) return closeBags();
  $("#bagsPanel").hidden = false;
  $("#bagsBtn").setAttribute("aria-expanded", "true");
});
$("#bagsDone").addEventListener("click", closeBags);
$("#bagsPanel").addEventListener("click", e => {
  const b = e.target.closest("button[data-d]");
  if (!b) return;
  bags[b.closest(".pax-row").dataset.k] += +b.dataset.d;
  bagsDirty = true;
  drawBags();
});
$("#noBasic").addEventListener("change", () => { bagsDirty = true; drawBags(); });

document.addEventListener("click", e => {
  if (!e.target.closest("#paxPanel, #paxBtn")) $("#paxPanel").hidden = true;
  if (!$("#bagsPanel").hidden && !e.target.closest("#bagsPanel, #bagsBtn")) closeBags();
});

function syncTrip() {
  const round = $("#trip").value === "round";
  $("#returnField").hidden = !round;
  $("#ret").required = round;
  $("#returnField").parentElement.style.gridTemplateColumns = round ? "" : "1fr";
}
$("#trip").addEventListener("change", syncTrip);
$("#depart").addEventListener("change", () => {
  if ($("#ret").value && $("#ret").value < $("#depart").value) $("#ret").value = addDays($("#depart").value, 7);
  $("#ret").min = $("#depart").value;
});
$$(".nudge").forEach(b => b.addEventListener("click", () => {
  const input = $("#" + b.dataset.target);
  const next = addDays(input.value || today(), +b.dataset.d);
  if (next < (input.id === "ret" ? $("#depart").value : today())) return;
  input.value = next;
  if (input.id === "depart" && $("#ret").value && $("#ret").value < next) $("#ret").value = next;
  $("#ret").min = $("#depart").value;
  if (state.params) runSearch();  // like Google: shifting a date re-runs the search
}));

// ----------------------------------------------------------------- URL state
function readForm() {
  const origin = codeOf($("#from")), destination = codeOf($("#to"));
  if (!origin) { $("#from").focus(); return null; }
  if (!destination) { $("#to").focus(); return null; }
  if (!$("#depart").value) { $("#depart").focus(); return null; }
  const round = $("#trip").value === "round";
  if (round && !$("#ret").value) { $("#ret").focus(); return null; }
  return {
    origin, destination,
    depart: $("#depart").value,
    ...(round ? { return_date: $("#ret").value } : {}),
    ...pax,
    ...bags,
    ...($("#noBasic").checked ? { exclude_basic_economy: true } : {}),
    ...nearbyParams(origin, destination),
    seat: $("#seat").value,
    currency: $("#currency").value,
  };
}
// Nearby airports: search the alternatives together (e.g. Cairo + Sphinx, Dubai + Sharjah).
function nearbyParams(origin, destination) {
  if (!$("#nearby")?.checked) return {};
  const pick = code => (NEARBY[code] || []).filter(x => x !== origin && x !== destination).slice(0, 3).join(",");
  const o = pick(origin), d = pick(destination);
  return { ...(o ? { origin_extra: o } : {}), ...(d ? { destination_extra: d } : {}) };
}

function writeUrl(p) {
  const q = new URLSearchParams({ from: p.origin, to: p.destination, d: p.depart, a: p.adults, cls: p.seat, cur: p.currency });
  if (p.return_date) q.set("r", p.return_date);
  if (p.children) q.set("c", p.children);
  if (p.infants_in_seat) q.set("is", p.infants_in_seat);
  if (p.infants_on_lap) q.set("il", p.infants_on_lap);
  if (p.carry_on_bags) q.set("cb", p.carry_on_bags);
  if (p.checked_bags) q.set("ck", p.checked_bags);
  if (p.exclude_basic_economy) q.set("nbe", 1);
  if ($("#nearby")?.checked) q.set("nb", 1);
  history.replaceState(null, "", "?" + q);
}
function loadUrl() {
  const q = new URLSearchParams(location.search);
  const d = addDays(today(), 14);
  $("#depart").min = today();
  $("#depart").value = q.get("d") && q.get("d") >= today() ? q.get("d") : d;
  $("#ret").value = q.get("r") || addDays($("#depart").value, 7);
  $("#ret").min = $("#depart").value;
  $("#trip").value = q.has("d") && !q.has("r") ? "oneway" : "round";
  if (q.get("cls") in SEATS) $("#seat").value = q.get("cls");
  if (q.get("cur")) $("#currency").value = q.get("cur");
  pax.adults = Math.max(1, +q.get("a") || 1);
  pax.children = +q.get("c") || 0;
  pax.infants_in_seat = +q.get("is") || 0;
  pax.infants_on_lap = Math.min(+q.get("il") || 0, pax.adults);
  setAirport($("#from"), (q.get("from") || "CAI").toUpperCase());
  if (q.get("to")) setAirport($("#to"), q.get("to").toUpperCase());
  bags.carry_on_bags = Math.min(1, +q.get("cb") || 0);
  bags.checked_bags = Math.min(2, +q.get("ck") || 0);
  $("#noBasic").checked = q.get("nbe") === "1";
  if ($("#nearby")) $("#nearby").checked = q.get("nb") === "1";
  syncTrip(); drawPax(); drawBags();
  return q.has("from") && q.has("to") && q.has("d");
}

// ----------------------------------------------------------------- API
const API_BASE = (window.TROPIRA_API || "").replace(/\/$/, "");
function apiUrl(path) {
  if (!API_BASE && location.hostname.endsWith("github.io")) {
    throw new Error("The search server isn't connected yet. Please try again later.");
  }
  return API_BASE + path;
}

async function api(path, params, extra = {}) {
  const r = await fetch(apiUrl(path) + "?" + new URLSearchParams({ ...params, ...extra }));
  let body = null;
  try { body = await r.json(); } catch { /* non-JSON error */ }
  if (!r.ok) {
    const d = body?.detail;
    throw new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map(x => x.msg).join("; ") : `Request failed (${r.status})`);
  }
  return body;
}

// ----------------------------------------------------------------- flow
async function runSearch() {
  const p = readForm();
  if (!p) return;
  state.params = p;
  Object.assign(state, { step: "out", out: null, ret: null, chosenOut: null, chosenRet: null, openId: null, sort: "best", flex: null });
  state.filters = freshFilters();
  writeUrl(p);
  document.body.classList.add("has-results");
  $("#results").hidden = false;
  $("#searchBtn").disabled = true;
  renderLoading();
  const id = ++state.req;
  try {
    const data = await api("/api/flights", p);
    if (id !== state.req) return;
    state.out = data;
    render();
    loadFlex(p);
  } catch (e) {
    if (id === state.req) renderError(e.message, runSearch);
  } finally {
    if (id === state.req) $("#searchBtn").disabled = false;
  }
}

async function chooseOutbound(f) {
  state.chosenOut = f;
  state.openId = null;
  closePop();
  if (!state.params.return_date) { state.step = "done"; render(); scrollToResults(); return; }
  state.step = "ret"; state.ret = null; state.sort = "best";
  resetListFilters();
  renderLoading();
  scrollToResults();
  const id = ++state.req;
  try {
    const data = await api("/api/returns", state.params, { outbound: f.id });
    if (id !== state.req) return;
    state.ret = data;
    render();
  } catch (e) {
    if (id === state.req) renderError(e.message, () => chooseOutbound(f));
  }
}

function chooseReturn(f) {
  state.chosenRet = f;
  state.step = "done";
  closePop();
  render();
  scrollToResults();
}

function goStep(step) {
  closePop();
  state.openId = null;
  if (step === "out") { state.step = "out"; state.chosenOut = state.chosenRet = null; state.ret = null; resetListFilters(); }
  if (step === "ret") { state.step = "ret"; state.chosenRet = null; }
  render();
}

function scrollToResults() {
  const top = $("#results").getBoundingClientRect().top + scrollY - 70;
  if (scrollY > top) scrollTo({ top, behavior: "smooth" });
}

$("#searchForm").addEventListener("submit", e => { e.preventDefault(); runSearch(); });

// ----------------------------------------------------------------- filtering + sorting
const current = () => (state.step === "ret" ? state.ret : state.out)?.flights || [];
const inWindow = (h, a, b) => h >= a && (b >= 24 || h <= b);

function passes(f, skip) {
  const F = state.filters;
  return (skip === "stops" || F.stops === "any" || f.stops <= +F.stops)
    && (skip === "airlines" || !F.airlines.size || f.airlines.some(a => F.airlines.has(a)))
    && (skip === "price" || F.maxPrice == null || f.price <= F.maxPrice)
    && (skip === "times" || (inWindow(hourOf(f.departure), F.depFrom, F.depTo) && inWindow(hourOf(f.arrival), F.arrFrom, F.arrTo)))
    && (skip === "duration" || F.maxHours == null || f.minutes <= F.maxHours * 60)
    && (skip === "co2" || !F.lessCO2 || (f.co2_vs_typical_pct ?? 0) < 0);
}

function sorted(list) {
  if (!list.length) return list;
  const minP = Math.min(...list.map(f => f.price)), minM = Math.min(...list.map(f => f.minutes));
  // Currency-neutral convenience score for flights outside Google's own "top" picks.
  const score = f => f.price / minP + 0.1 * f.stops + 0.25 * (f.minutes / minM - 1);
  const cmp = {
    best: (a, b) => (b.best - a.best) || (a.best ? a._i - b._i : score(a) - score(b)),
    price: (a, b) => a.price - b.price || score(a) - score(b),
    dep: (a, b) => a.departure.localeCompare(b.departure),
    arr: (a, b) => a.arrival.localeCompare(b.arrival),
    dur: (a, b) => a.minutes - b.minutes || a.price - b.price,
  }[state.sort];
  return [...list].sort(cmp);
}

// ----------------------------------------------------------------- rendering
function render() {
  const res = $("#results");
  res.dataset.stage = state.step;
  renderSteps();
  if (state.step === "done") { renderSummary(); loadHotels(); return; }
  $("#hotels").innerHTML = "";
  renderChosen();
  renderFlex();
  renderInsight();
  renderTrack();
  if (state.step === "out" && typeof renderDestination === "function") {
    const p = state.params, city = AIRPORTS.find(a => a.code === p.destination)?.city;
    const box = $("#destCard");
    box.dataset.key = [city, p.depart, p.return_date || p.depart, $("#currency").value].join("|");
    renderDestination(box, city, p.depart, p.return_date || p.depart);
  } else if (state.step !== "out") $("#destCard").innerHTML = "";
  renderFilters();
  renderTabs();
  renderList();
}

function renderSteps() {
  const round = !!state.params?.return_date;
  const steps = round
    ? [["out", "Choose departing"], ["ret", "Choose returning"], ["done", "Review trip"]]
    : [["out", "Choose flight"], ["done", "Review trip"]];
  const order = steps.map(s => s[0]);
  const at = order.indexOf(state.step);
  $("#steps").innerHTML = steps.map(([k, label], i) => {
    const cls = i === at ? "on" : i < at ? "done" : "";
    const tag = i < at ? "button" : "span";
    return `${i ? '<span class="sep">›</span>' : ""}<${tag} class="step ${cls}" ${i < at ? `data-step="${k}"` : ""}><b>${i < at ? "✓" : i + 1}</b>${label}</${tag}>`;
  }).join("");
}
$("#steps").addEventListener("click", e => {
  const b = e.target.closest("[data-step]");
  if (b) goStep(b.dataset.step);
});

function renderChosen() {
  const f = state.chosenOut;
  $("#chosen").innerHTML = state.step === "ret" && f ? `
    <div class="card chosen">
      <h3>Departing flight · ${niceDate(f.departure)} <button class="text-btn" data-step="out">Change</button></h3>
      ${rowHTML(f, "compact")}
    </div>` : "";
}
$("#chosen").addEventListener("click", e => {
  if (e.target.closest(".chosen button[data-step]")) goStep("out");
});

// ---- flexible dates: cheapest price per day around the search date, loaded after the main results.
// Its Stops/Range options stay in sync with the Stops filter on the results list.
const flexOpts = { stops: "any", days: 3 };
let flexReq = 0;
const STOP_OPTS = [["any", "Any stops"], ["0", "Nonstop"], ["1", "1 stop or fewer"]];

async function loadFlex(p) {
  const id = ++flexReq;
  state.flex = { loading: true, dates: [] };
  renderFlex();
  try {
    const extra = { days: flexOpts.days, ...(flexOpts.stops !== "any" ? { max_stops: flexOpts.stops } : {}) };
    const d = await api("/api/dates", p, extra);
    if (state.params !== p || id !== flexReq) return;
    state.flex = { dates: d.dates };
  } catch {
    if (state.params === p && id === flexReq) state.flex = { dates: [], failed: true };
  }
  renderFlex();
}

function setFlexStops(v, fromFilter = false) {
  if (flexOpts.stops === String(v)) return;
  flexOpts.stops = String(v);
  if (!fromFilter && state.filters && ["any", "0", "1"].includes(flexOpts.stops)) {
    state.filters.stops = flexOpts.stops;
    refreshList();
  }
  if (state.params && state.step === "out") loadFlex(state.params);
}

function renderFlex() {
  const el = $("#flexDates"), f = state.flex, p = state.params;
  if (state.step !== "out" || !f) { el.innerHTML = ""; return; }
  const round = !!p.return_date;
  const n = flexOpts.days * 2 + 1;
  const stopWord = { any: "", 0: " nonstop", 1: " (1 stop or fewer)" }[flexOpts.stops] ?? "";
  const head = `<div class="flex-head">
      <div><b>Flexible dates</b>
        <span class="muted">Cheapest${stopWord} ${round ? "round trip" : "fare"} for each departure day${round ? " · same trip length" : ""}</span></div>
      <div class="flex-ctrl">
        <div class="segctl" role="radiogroup" aria-label="Stops">${STOP_OPTS.map(([v, l]) =>
          `<button type="button" role="radio" aria-checked="${flexOpts.stops === v}" data-fstops="${v}">${l}</button>`).join("")}</div>
        <button type="button" class="btn small-btn" data-fcal>📅 Month view</button>
        <select data-fdays aria-label="Date range">
          ${[3, 7].map(d => `<option value="${d}" ${flexOpts.days === d ? "selected" : ""}>±${d} days</option>`).join("")}
        </select>
      </div>
    </div>`;
  const cols = `style="grid-template-columns:repeat(${n}, minmax(108px, 1fr))"`;
  if (f.loading) {
    el.innerHTML = `<div class="card flex">${head}<div class="flex-row" ${cols}>${Array.from({ length: n }, () => '<div class="flex-cell skel"></div>').join("")}</div></div>`;
    return;
  }
  const prices = f.dates.map(d => d.price).filter(x => x != null);
  if (!prices.length) {
    const why = f.failed ? "Couldn't load nearby dates right now."
      : flexOpts.stops === "0" ? "No nonstop flights on any of these dates." : "No flights found on these dates.";
    el.innerHTML = `<div class="card flex">${head}<div class="flex-empty muted">${why}</div></div>`;
    return;
  }
  const min = Math.min(...prices);
  el.innerHTML = `<div class="card flex">${head}<div class="flex-row" ${cols}>${f.dates.map(d => `
    <button type="button" class="flex-cell ${d.depart === p.depart ? "cur" : ""} ${d.price === min ? "low" : ""}"
      data-d="${d.depart}" data-r="${d.return_date || ""}" ${d.price == null || d.depart === p.depart ? "disabled" : ""}>
      <span class="fd">${niceDate(d.depart)}</span>
      ${d.return_date ? `<span class="fr">to ${niceDate(d.return_date)}</span>` : ""}
      <span class="fp ${d.price == null ? "none" : ""}">${d.price == null ? (d.depart < today() ? "Past" : "No flights") : money(d.price)}</span>
    </button>`).join("")}</div></div>`;
  el.querySelector(".flex-cell.cur")?.scrollIntoView({ block: "nearest", inline: "center" });
}
$("#flexDates").addEventListener("click", e => {
  if (e.target.closest("[data-fcal]")) return openPriceCalendar();
  const s = e.target.closest("[data-fstops]");
  if (s) return setFlexStops(s.dataset.fstops);
  const b = e.target.closest(".flex-cell[data-d]:not([disabled])");
  if (!b) return;
  $("#depart").value = b.dataset.d;
  if (b.dataset.r) { $("#ret").value = b.dataset.r; $("#ret").min = b.dataset.d; }
  runSearch();
});
$("#flexDates").addEventListener("change", e => {
  if (!e.target.matches("[data-fdays]")) return;
  flexOpts.days = +e.target.value;
  if (state.params) loadFlex(state.params);
});

function renderInsight() {
  const ins = state.step === "out" ? state.out?.insights : null;
  const cheapest = state.out?.cheapest;
  if (!ins || !ins.level || cheapest == null) { $("#insight").innerHTML = ""; return; }
  const span = Math.max(1, ins.typical_high - ins.typical_low);
  const pos = Math.min(97, Math.max(3, 33 + 33 * (cheapest - ins.typical_low) / span));
  const word = { low: "low", typical: "typical", high: "high" }[ins.level];
  const tripWord = state.params.return_date ? "round trips" : "one-way flights";
  $("#insight").innerHTML = `
    <div class="card insight">
      <div>
        <h3>Prices are currently <span class="lvl ${ins.level}">${word}</span> for your search</h3>
        <div class="muted">Cheapest ${tripWord} for these dates usually cost ${money(ins.typical_low)}–${money(ins.typical_high)}.</div>
        <div class="range"><div class="mark" style="left:${pos}%"><span>${money(cheapest)}</span></div></div>
        <div class="range-labels" style="position:relative;height:16px">
          <span style="position:absolute;left:33%;transform:translateX(-50%)">${money(ins.typical_low, true)}</span>
          <span style="position:absolute;left:66%;transform:translateX(-50%)">${money(ins.typical_high, true)}</span>
        </div>
      </div>
      ${sparkline(ins.history)}
    </div>`;
}

function sparkline(vals, cur = null) {
  if (!vals || vals.length < 6) return "<div></div>";
  const w = 220, h = 56, lo = Math.min(...vals), hi = Math.max(...vals), r = Math.max(1, hi - lo);
  const pts = vals.map((v, i) => [i * w / (vals.length - 1), h - 4 - (v - lo) / r * (h - 10)]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  return `<div><svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Price trend">
    <path class="area" d="${line}L${w},${h}L0,${h}Z"/><path class="line" d="${line}"/></svg>
    <div class="spark-cap">Price trend · ${money(lo, true, cur)}–${money(hi, true, cur)}</div></div>`;
}

// ---- filters
function filterChips() {
  const F = state.filters, all = current();
  const stopsLbl = { any: "Stops", 0: "Nonstop", 1: "1 stop or fewer", 2: "2 stops or fewer" }[F.stops];
  const air = [...F.airlines];
  const timesOn = F.depFrom > 0 || F.depTo < 24 || F.arrFrom > 0 || F.arrTo < 24;
  const chips = [
    ["stops", stopsLbl, F.stops !== "any"],
    ["airlines", air.length ? air[0] + (air.length > 1 ? ` +${air.length - 1}` : "") : "Airlines", air.length > 0],
    ["price", F.maxPrice != null ? `Under ${money(F.maxPrice, true)}` : "Price", F.maxPrice != null],
    ["times", "Times", timesOn],
    ["duration", F.maxHours != null ? `Under ${F.maxHours} hr` : "Duration", F.maxHours != null],
    ["co2", "Less emissions", F.lessCO2, true],
  ];
  const any = chips.some(c => c[2]);
  return { chips, any, all };
}
function renderFilters() {
  const { chips, any, all } = filterChips();
  $("#filters").innerHTML = all.length ? chips.map(([k, label, on, plain]) =>
    `<button type="button" class="chip ${on ? "active" : ""} ${plain ? "plain" : ""}" data-f="${k}" aria-expanded="${state.pop === k}">${esc(label)}</button>`
  ).join("") + (any ? `<button type="button" class="chip clear plain" data-f="clear">Clear all</button>` : "") : "";
}
$("#filters").addEventListener("click", e => {
  const chip = e.target.closest("[data-f]");
  if (!chip) return;
  const k = chip.dataset.f;
  if (k === "clear") { state.filters = freshFilters(); closePop(); setFlexStops("any", true); return refreshList(); }
  if (k === "co2") { state.filters.lessCO2 = !state.filters.lessCO2; closePop(); return refreshList(); }
  if (state.pop === k) return closePop();
  openPop(k, chip);
  e.stopPropagation();
});

function openPop(k, chip) {
  state.pop = k;
  const pop = $("#filterPop");
  pop.innerHTML = popHTML(k);
  pop.hidden = false;
  const host = $("#results").getBoundingClientRect(), r = chip.getBoundingClientRect();
  const left = Math.min(r.left - host.left, host.width - pop.offsetWidth);
  pop.style.left = Math.max(0, left) + "px";
  pop.style.top = (r.bottom - host.top + 6) + "px";
  renderFilters();
}
function closePop() {
  if (!state.pop) return;
  state.pop = null;
  $("#filterPop").hidden = true;
  renderFilters();
}
document.addEventListener("click", e => {
  if (state.pop && !e.target.closest("#filterPop") && !e.target.closest("#filters")) closePop();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") closePop(); });

function popHTML(k) {
  const F = state.filters, all = current();
  const minOf = list => list.length ? money(Math.min(...list.map(f => f.price))) : "—";
  if (k === "stops") {
    const pool = all.filter(f => passes(f, "stops"));
    const opts = [["any", "Any number of stops"], ["0", "Nonstop only"], ["1", "1 stop or fewer"], ["2", "2 stops or fewer"]];
    return `<h4>Stops</h4>${opts.map(([v, l]) => {
      const sub = v === "any" ? pool : pool.filter(f => f.stops <= +v);
      return `<label class="opt"><input type="radio" name="stops" value="${v}" ${String(F.stops) === v ? "checked" : ""}> ${l}<small>${sub.length ? minOf(sub) : "none"}</small></label>`;
    }).join("")}`;
  }
  if (k === "airlines") {
    const pool = all.filter(f => passes(f, "airlines"));
    const names = [...new Set(all.flatMap(f => f.airlines))].sort();
    return `<h4>Airlines</h4>
      <label class="opt"><input type="checkbox" data-all ${F.airlines.size ? "" : "checked"}> <b>All airlines</b></label>
      <div class="scroll">${names.map(n => {
        const sub = pool.filter(f => f.airlines.includes(n));
        return `<label class="opt"><input type="checkbox" name="airline" value="${esc(n)}" ${F.airlines.has(n) ? "checked" : ""}> ${esc(n)}<small>${sub.length ? minOf(sub) : "—"}</small></label>`;
      }).join("")}</div>`;
  }
  if (k === "price") {
    const prices = all.map(f => f.price), lo = Math.min(...prices), hi = Math.max(...prices);
    const v = F.maxPrice ?? hi;
    return `<h4>Price</h4><div class="val" id="priceVal">${v >= hi ? "All prices" : "Up to " + money(v)}</div>
      <input type="range" name="price" min="${lo}" max="${hi}" step="${Math.max(1, Math.round((hi - lo) / 100))}" value="${v}">
      <div class="range-labels"><span>${money(lo)}</span><span>${money(hi)}</span></div>`;
  }
  if (k === "times") {
    const slider = (name, val, label) => `<div class="sub">${label}: <b data-lbl="${name}">${hourLabel(val)}</b></div>
      <input type="range" name="${name}" min="0" max="24" step="1" value="${val}">`;
    return `<h4>Times</h4>
      <div class="sub" style="margin-top:0"><b>Departure</b></div>
      ${slider("depFrom", F.depFrom, "From")}${slider("depTo", F.depTo, "To")}
      <div class="sub"><b>Arrival</b></div>
      ${slider("arrFrom", F.arrFrom, "From")}${slider("arrTo", F.arrTo, "To")}
      <div class="pop-foot"><button type="button" class="text-btn" data-reset="times">Reset</button><button type="button" class="text-btn" data-close>Done</button></div>`;
  }
  if (k === "duration") {
    const hrs = all.map(f => f.minutes / 60), lo = Math.ceil(Math.min(...hrs)), hi = Math.ceil(Math.max(...hrs));
    const v = F.maxHours ?? hi;
    return `<h4>Duration</h4><div class="val" id="durVal">${v >= hi ? "Any duration" : "Under " + v + " hr"}</div>
      <input type="range" name="duration" min="${lo}" max="${hi}" step="1" value="${v}">
      <div class="range-labels"><span>${lo} hr</span><span>${hi} hr</span></div>`;
  }
  return "";
}

$("#filterPop").addEventListener("input", e => {
  const t = e.target, F = state.filters, all = current();
  if (t.name === "stops") { F.stops = t.value; setFlexStops(t.value === "2" ? "any" : t.value, true); }
  else if (t.name === "airline" || t.hasAttribute("data-all")) {
    if (t.hasAttribute("data-all")) F.airlines.clear();
    else t.checked ? F.airlines.add(t.value) : F.airlines.delete(t.value);
    $("#filterPop [data-all]").checked = !F.airlines.size;
    if (t.hasAttribute("data-all")) $$("#filterPop [name=airline]").forEach(c => { c.checked = false; });
  } else if (t.name === "price") {
    const hi = Math.max(...all.map(f => f.price));
    F.maxPrice = +t.value >= hi ? null : +t.value;
    $("#priceVal").textContent = F.maxPrice == null ? "All prices" : "Up to " + money(F.maxPrice);
  } else if (t.name === "duration") {
    const hi = Math.ceil(Math.max(...all.map(f => f.minutes / 60)));
    F.maxHours = +t.value >= hi ? null : +t.value;
    $("#durVal").textContent = F.maxHours == null ? "Any duration" : `Under ${F.maxHours} hr`;
  } else if (["depFrom", "depTo", "arrFrom", "arrTo"].includes(t.name)) {
    F[t.name] = +t.value;
    // keep From ≤ To
    if (t.name === "depFrom" && F.depFrom > F.depTo) F.depTo = F.depFrom;
    if (t.name === "depTo" && F.depTo < F.depFrom) F.depFrom = F.depTo;
    if (t.name === "arrFrom" && F.arrFrom > F.arrTo) F.arrTo = F.arrFrom;
    if (t.name === "arrTo" && F.arrTo < F.arrFrom) F.arrFrom = F.arrTo;
    ["depFrom", "depTo", "arrFrom", "arrTo"].forEach(n => {
      $(`#filterPop [name=${n}]`).value = F[n];
      $(`#filterPop [data-lbl=${n}]`).textContent = hourLabel(F[n]);
    });
  }
  refreshList();
});
$("#filterPop").addEventListener("click", e => {
  if (e.target.closest("[data-close]")) closePop();
  if (e.target.closest("[data-reset=times]")) {
    Object.assign(state.filters, { depFrom: 0, depTo: 24, arrFrom: 0, arrTo: 24 });
    $("#filterPop").innerHTML = popHTML("times");
    refreshList();
  }
});

function refreshList() { renderFilters(); renderTabs(); renderList(); renderTrack(); }

// ---- tabs + sort
function renderTabs() {
  const all = current();
  $("#cheapestFrom").textContent = all.length ? "from " + money(Math.min(...all.map(f => f.price))) : "";
  $$(".tab").forEach(t => t.setAttribute("aria-selected", String(
    (t.dataset.tab === "best" && state.sort === "best") || (t.dataset.tab === "cheapest" && state.sort === "price"))));
  $("#sort").value = state.sort;
}
$$(".tab").forEach(t => t.addEventListener("click", () => {
  state.sort = t.dataset.tab === "best" ? "best" : "price";
  refreshList();
}));
$("#sort").addEventListener("change", () => { state.sort = $("#sort").value; refreshList(); });

// ---- list
function renderList() {
  const all = current();
  all.forEach((f, i) => { f._i = i; });
  const shown = sorted(all.filter(f => passes(f)));
  const round = !!state.params.return_date;
  const noun = state.step === "ret" ? "returning flights" : round ? "departing flights" : "flights";
  $("#listTitle").textContent = state.sort === "best" ? `Top ${noun}` : noun[0].toUpperCase() + noun.slice(1);
  const n = Object.values(pax).reduce((s, x) => s + x, 0);
  const priceNote = round ? (state.step === "ret" ? "Prices are the round-trip total with your departing flight." : "Prices shown are for the whole round trip.") : "";
  $("#listSub").textContent = `${shown.length === all.length ? `${all.length} results` : `Showing ${shown.length} of ${all.length}`} · Taxes and fees included for ${n} passenger${n > 1 ? "s" : ""}. ${priceNote}`;

  if (!all.length) {
    $("#list").innerHTML = `<div class="state"><h3>No flights found</h3><p>Try different dates, a nearby airport or fewer stops.</p></div>`;
    return;
  }
  if (!shown.length) {
    $("#list").innerHTML = `<div class="state"><h3>No flights match your filters</h3><p>${all.length} flights are hidden by the filters you chose.</p><button class="btn" data-clear>Clear filters</button></div>`;
    return;
  }
  const minPrice = Math.min(...all.map(f => f.price));
  const rows = f => rowHTML(f, "list", minPrice);
  if (state.sort === "best" && shown.some(f => f.best) && shown.some(f => !f.best)) {
    $("#list").innerHTML = shown.filter(f => f.best).map(rows).join("")
      + `<div class="section-label">Other ${noun}</div>`
      + shown.filter(f => !f.best).map(rows).join("");
  } else {
    $("#list").innerHTML = shown.map(rows).join("");
  }
}

function rowHTML(f, mode, minPrice) {
  const open = mode === "static" || (mode === "list" && state.openId === f.id);
  const days = dayDiff(f.departure, f.arrival);
  const route = `${f.legs[0].from}–${f.legs[f.legs.length - 1].to}`;
  const stopsMain = f.stops === 0 ? "Nonstop" : `${f.stops} stop${f.stops > 1 ? "s" : ""}`;
  const stopsSub = f.stops === 1 && f.layovers[0]
    ? `${dur(f.layovers[0].minutes)} ${f.layovers[0].airport}`
    : f.layovers.map(l => l.airport).join(", ");
  const pct = f.co2_vs_typical_pct;
  const co2Sub = pct == null ? "" : pct <= -1 ? `<span class="co2-badge good">${pct}% emissions</span>`
    : pct >= 1 ? `<span class="co2-badge bad">+${pct}% emissions</span>` : "Avg emissions";
  const round = !!state.params.return_date;
  const logo = f.logo
    ? `<img class="logo" src="${esc(f.logo)}" alt="" loading="lazy" data-code="${esc(f.airline_code)}">`
    : `<div class="logo fallback">${esc((f.airlines[0] || "?").slice(0, 2).toUpperCase())}</div>`;
  const interactive = mode === "list";
  return `<div class="row ${open && mode === "list" ? "open" : ""}" data-id="${esc(f.id)}">
    <div class="row-main" ${interactive ? `role="button" tabindex="0" aria-expanded="${open}"` : ""}>
      ${logo}
      <div>
        <div class="times">${clock(f.departure)} – ${clock(f.arrival)}${days > 0 ? `<sup>+${days}</sup>` : ""}</div>
        <div class="sub-line" title="${esc(f.legs.map(l => l.flight_number).join(", "))}">${esc(f.airlines.join(", "))} · ${esc(f.legs.map(l => l.flight_number).join(", "))}</div>
      </div>
      <div class="c-dur"><div class="cell-main">${dur(f.minutes)}</div><div class="sub-line">${route}</div></div>
      <div class="c-stops"><div class="cell-main">${stopsMain}</div><div class="sub-line">${esc(stopsSub)}</div></div>
      <div class="c-co2"><div class="cell-main">${f.co2_kg != null ? `${f.co2_kg} kg CO2e` : ""}</div><div class="sub-line">${co2Sub}</div></div>
      <div class="price">
        <div class="amt ${minPrice != null && f.price === minPrice ? "cheap" : ""}">${money(f.price)}</div>
        <div class="sub-line">${round ? "round trip" : "one way"}</div>
      </div>
      ${interactive ? ICON.chev : "<span></span>"}
    </div>
    ${open ? detailHTML(f, mode) : ""}
  </div>`;
}

function detailHTML(f, mode) {
  const parts = [];
  f.legs.forEach((l, i) => {
    parts.push(`<div class="seg">
      <div class="rail"><i></i></div>
      <div>
        <div class="pt">${clock(l.departure)} · ${esc(l.from_name)} <span>(${esc(l.from)})</span></div>
        <div class="travel">Travel time: ${dur(l.minutes)}${dayDiff(l.departure, l.arrival) > 0 ? " · Overnight" : ""}</div>
        <div class="pt">${clock(l.arrival)}${dayDiff(f.departure, l.arrival) > 0 ? `<sup>+${dayDiff(f.departure, l.arrival)}</sup>` : ""} · ${esc(l.to_name)} <span>(${esc(l.to)})</span></div>
      </div>
      <div class="facts">${esc(l.airline_name)} · ${esc(l.flight_number)}<br>${esc(l.plane)}${l.legroom ? `<br>Legroom ${esc(l.legroom)}` : ""}</div>
    </div>`);
    const lay = f.layovers[i];
    if (i < f.legs.length - 1 && lay) {
      const long = lay.minutes >= 360;
      parts.push(`<div class="layover ${long ? "long" : ""}">${dur(lay.minutes)} layover · ${esc(lay.city || lay.airport_name)} (${esc(lay.airport)})${long ? " · Long layover" : ""}</div>`);
    }
  });
  const selectLabel = state.step === "ret" ? "Select return flight" : state.params.return_date ? "Select departing flight" : "Select flight";
  const foot = mode === "list" ? `<div class="detail-foot"><button type="button" class="btn primary" data-select="${esc(f.id)}">${selectLabel}</button></div>` : "";
  return `<div class="detail"><div class="timeline">${parts.join("")}</div>${foot}</div>`;
}

$("#list").addEventListener("click", e => {
  if (e.target.closest("[data-clear]")) { state.filters = freshFilters(); return refreshList(); }
  const sel = e.target.closest("[data-select]");
  if (sel) {
    const f = current().find(x => x.id === sel.dataset.select);
    if (f) (state.step === "ret" ? chooseReturn : chooseOutbound)(f);
    return;
  }
  const main = e.target.closest(".row-main[role=button]");
  if (!main) return;
  const id = main.parentElement.dataset.id;
  state.openId = state.openId === id ? null : id;
  renderList();
});
$("#list").addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".row-main[role=button]")) { e.preventDefault(); e.target.click(); }
});

// ---- summary
function renderSummary() {
  const p = state.params, out = state.chosenOut, ret = state.chosenRet;
  const round = !!p.return_date;
  const final = round ? ret : out;
  const n = Object.values(pax).reduce((s, x) => s + x, 0);
  const paxText = [
    pax.adults && `${pax.adults} adult${pax.adults > 1 ? "s" : ""}`,
    pax.children && `${pax.children} child${pax.children > 1 ? "ren" : ""}`,
    (pax.infants_in_seat + pax.infants_on_lap) && `${pax.infants_in_seat + pax.infants_on_lap} infant${pax.infants_in_seat + pax.infants_on_lap > 1 ? "s" : ""}`,
  ].filter(Boolean).join(", ");
  $("#chosen").innerHTML = `
    <div class="card summary">
      <h2>${esc(airportLabel(p.origin))} → ${esc(airportLabel(p.destination))}</h2>
      <div class="muted">${round ? "Round trip" : "One way"} · ${niceDate(p.depart)}${round ? ` – ${niceDate(p.return_date)}` : ""} · ${paxText} · ${SEATS[p.seat]}${bagsText(p)}</div>
      <div class="leg-title">Departing · ${niceDate(out.departure)}</div>
      <div class="leg-box">${rowHTML({ ...out, price: round ? ret.price : out.price }, "static")}</div>
      ${round ? `<div class="leg-title">Returning · ${niceDate(ret.departure)}</div><div class="leg-box">${rowHTML(ret, "static")}</div>` : ""}
      ${chosenHotelHTML()}
      <div class="total">
        <div>
          <div class="muted">Total for ${n} passenger${n > 1 ? "s" : ""} · taxes and fees included</div>
          <div class="amt">${money(final.price)}</div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn" data-step="${round ? "ret" : "out"}">Change flights</button>
          <button type="button" class="btn" data-save-trip>★ Save trip</button>
          ${typeof agent !== "undefined" && agent.enabled ? `<button type="button" class="btn" data-trip-quote>+ Quote</button>` : ""}
          <button type="button" class="btn" data-pdf>${ICON.pdf} Download PDF</button>
          <a class="btn primary" href="${esc(final.booking_url)}" target="_blank" rel="noopener">Book on Google Flights ${ICON.ext}</a>
        </div>
      </div>
      ${typeof bookWithTropiraHTML === "function" ? bookWithTropiraHTML() : ""}
      ${transferHTML(p, out, ret, n)}
    </div>`;
  $("#insight").innerHTML = "";
  $("#flexDates").innerHTML = "";
  $("#track").innerHTML = "";
}

function bagsText(p) {
  const parts = [];
  if (p.carry_on_bags) parts.push("carry-on");
  if (p.checked_bags) parts.push(`${p.checked_bags} checked bag${p.checked_bags > 1 ? "s" : ""}`);
  return parts.length ? ` · ${parts.join(" + ")}` : "";
}

// ---- getting there: free links (Mozio needs a partner key for live prices)
let transferText = "";
function transferHTML(p, out, ret, n) {
  const land = out.legs[out.legs.length - 1];
  const hotel = hotelState.chosen;
  const city = hotel ? hotel.hotel.name : AIRPORTS.find(a => a.code === p.destination)?.city || land.to_name;
  const mapsTo = hotel ? [hotel.hotel.name, hotel.detail?.address].filter(Boolean).join(", ") : city;
  const maps = "https://www.google.com/maps/dir/?api=1&travelmode=driving"
    + `&origin=${encodeURIComponent(`${land.to_name} (${land.to})`)}&destination=${encodeURIComponent(mapsTo)}`;
  // Be at the airport 3 hours before an international departure.
  const back = ret ? new Date(new Date(ret.departure).getTime() - 3 * 3600e3) : null;
  const backIso = back ? iso(back) + "T" + back.toTimeString().slice(0, 5) : null;
  transferText = [
    "Airport transfer",
    `Pickup: ${land.to_name} (${land.to})`,
    `Drop-off: ${city}`,
    `Date: ${niceDate(land.arrival)}`,
    `Flight lands: ${clock(land.arrival)} (${land.flight_number})`,
    `Passengers: ${n}`,
    ...(ret ? ["", "Return transfer", `Pickup: ${city}`, `Drop-off: ${ret.legs[0].from_name} (${ret.legs[0].from})`,
      `Be at the airport by: ${clock(backIso)}, ${niceDate(backIso)} (3 hours before ${ret.legs[0].flight_number})`] : []),
  ].join("\n");
  return `
    <div class="transfer">
      <h3>Getting there</h3>
      <div class="transfer-grid">
        <div>
          <div class="t-label">Arrival transfer</div>
          <div class="t-main">${esc(land.to_name)} → ${esc(city)}</div>
          <div class="muted">${niceDate(land.arrival)} · lands ${clock(land.arrival)} (${esc(land.flight_number)}) · ${n} passenger${n > 1 ? "s" : ""}</div>
        </div>
        ${ret ? `<div>
          <div class="t-label">Back to the airport</div>
          <div class="t-main">${esc(city)} → ${esc(ret.legs[0].from_name)}</div>
          <div class="muted">Be there by ${clock(backIso)}, ${niceDate(backIso)} · 3 hours before ${esc(ret.legs[0].flight_number)}</div>
        </div>` : ""}
      </div>
      <div class="transfer-actions">
        <a class="btn" href="https://www.mozio.com/" target="_blank" rel="noopener">Search transfers on Mozio ${ICON.ext}</a>
        <a class="btn" href="${esc(maps)}" target="_blank" rel="noopener">Directions in Google Maps ${ICON.ext}</a>
        <button type="button" class="btn primary" data-plan-transfer>Plan transfer & compare rides</button>
        <button type="button" class="btn" data-copy>Copy transfer details</button>
      </div>
      <div class="muted t-note">Tip: copy the details, then paste them into Mozio's search.</div>
    </div>`;
}
// Itinerary PDF: the browser's "Save as PDF" with print styles that drop prices and emissions.
function downloadItinerary() {
  const p = state.params;
  const title = document.title;
  document.title = `Tropira itinerary ${p.origin}-${p.destination} ${p.depart}${p.return_date ? " to " + p.return_date : ""}`;
  $("#printStamp").textContent = `Generated ${new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })}`;
  addEventListener("afterprint", () => { document.title = title; }, { once: true });
  print();
}
$("#chosen").addEventListener("click", e => {
  if (e.target.closest(".summary [data-pdf]")) return downloadItinerary();
  const copy = e.target.closest(".summary [data-copy]");
  if (copy) {
    navigator.clipboard.writeText(transferText).then(
      () => { copy.textContent = "Copied ✓"; setTimeout(() => { copy.textContent = "Copy transfer details"; }, 2000); },
      () => { copy.textContent = "Couldn't copy"; });
    return;
  }
  const b = e.target.closest(".summary [data-step]");
  if (b) goStep(b.dataset.step);
});

// ---- loading / error
function renderLoading() {
  const res = $("#results");
  res.dataset.stage = state.step;
  renderSteps();
  renderChosen();
  renderFlex();
  $("#insight").innerHTML = "";
  $("#track").innerHTML = "";
  $("#hotels").innerHTML = "";
  $("#filters").innerHTML = "";
  $("#cheapestFrom").textContent = "";
  $("#listTitle").textContent = state.step === "ret" ? "Finding return flights…" : "Searching Google Flights…";
  $("#listSub").textContent = "This usually takes a few seconds.";
  $("#list").innerHTML = Array.from({ length: 6 }, () => `<div class="row skeleton"><div class="row-main">
    <div class="logo"></div><div></div><div></div><div></div><div></div><div></div><span></span></div></div>`).join("");
}
function renderError(msg, retry) {
  $("#listTitle").textContent = "Something went wrong";
  $("#listSub").textContent = "";
  $("#list").innerHTML = `<div class="state err"><h3>We couldn't load flights</h3><p>${esc(msg)}</p><button class="btn" data-retry>Try again</button></div>`;
  $("#list [data-retry]").addEventListener("click", retry);
}

// ----------------------------------------------------------------- price alerts
const alertsState = { list: [], channels: null };
// Identity of a search for "is this trip already tracked?" (same fields the server stores).
const tripKey = p => [p.origin, p.destination, p.depart, p.return_date || "", p.adults, p.children || 0,
  p.infants_in_seat || 0, p.infants_on_lap || 0, p.seat, p.currency, p.carry_on_bags || 0, p.checked_bags || 0,
  p.max_stops ?? "any"].join("|");
// The alert follows the Stops filter, so "Nonstop" tracks the cheapest nonstop price.
const trackParams = () => ({ ...state.params, ...(state.filters?.stops !== "any" ? { max_stops: +state.filters.stops } : {}) });
const trackedAlert = () => state.params && alertsState.list.find(a => tripKey(a.params) === tripKey(trackParams()));

async function loadAlerts() {
  try {
    const d = await api("/api/alerts", {});
    alertsState.list = d.alerts;
    alertsState.channels = d.channels;
  } catch {
    alertsState.disabled = true;  // public server: alerts are off
    $("#alertsBtn").hidden = true;
  }
  const n = alertsState.list.length;
  $("#alertsCount").hidden = !n;
  $("#alertsCount").textContent = n;
  renderTrack();
  if (activeTab === "alerts") renderDrawer();
}

async function apiSend(method, path, body) {
  const r = await fetch(apiUrl(path), { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `Request failed (${r.status})`);
  return data;
}

function renderTrack() {
  const el = $("#track");
  if (state.step !== "out" || !state.out || alertsState.disabled) { el.innerHTML = ""; return; }
  const a = trackedAlert(), ch = alertsState.channels;
  const noChannel = ch && !ch.telegram && !ch.email;
  const every = ch ? `every ${ch.check_hours} hours` : "regularly";
  el.innerHTML = `
    <div class="card track ${a ? "on" : ""}">
      <svg viewBox="0 0 24 24" class="track-icon"><path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>
      <div class="track-text">
        <b>${a ? "Tracking prices for this trip" : "Track prices"}</b>
        <span class="muted">${a
          ? `Started at ${money(a.start_price)} · now ${money(a.last_price)}${a.target_price ? ` · target ${money(a.target_price)}` : ""}`
          : `We'll check ${every} and message you when this trip gets cheaper.`}
          ${noChannel ? ` <button type="button" class="link-btn" data-open-alerts>Set up Telegram or email</button>` : ""}</span>
      </div>
      ${a ? "" : `<input type="number" min="1" inputmode="numeric" class="track-target" placeholder="Target price (optional)" aria-label="Target price">`}
      <button type="button" class="switch" role="switch" aria-checked="${!!a}" aria-label="Track prices" data-track></button>
    </div>`;
}
$("#track").addEventListener("click", async e => {
  if (e.target.closest("[data-open-alerts]")) return openDrawer();
  const sw = e.target.closest("[data-track]");
  if (!sw) return;
  sw.disabled = true;
  try {
    const a = trackedAlert();
    if (a) await apiSend("DELETE", `/api/alerts/${a.id}`);
    else {
      const target = +$("#track .track-target")?.value || null;
      await apiSend("POST", "/api/alerts", { ...trackParams(), ...(target ? { target_price: target } : {}) });
    }
    await loadAlerts();
  } catch (err) {
    alert(err.message);
    sw.disabled = false;
  }
});

function ago(isoStr) {
  if (!isoStr) return "never";
  const m = Math.round((Date.now() - new Date(isoStr).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
}

function renderDrawer() {
  const ch = alertsState.channels || { telegram: false, email: false, check_hours: 6 };
  const status = (on, name) => `<span class="ch ${on ? "ok" : ""}">${on ? "✓" : "○"} ${name}${on ? "" : " · not set up"}</span>`;
  const list = alertsState.list;
  $("#drawerBody").innerHTML = `
    <section class="ch-box">
      <div class="ch-row">${status(ch.telegram, "Telegram")}${status(ch.email, "Email")}</div>
      <div class="muted small">Prices are re-checked every ${ch.check_hours} hours while Tropira Travel is running. You get a message when a trip hits a new low or your target.</div>
      <div class="ch-actions">${ch.telegram || ch.email ? `<button type="button" class="btn" data-test-notify>Send test message</button>` : ""}</div>
      <details ${ch.telegram || ch.email ? "" : "open"}>
        <summary>How to set up messages (free)</summary>
        <ol class="small">
          <li>${ch.env_file
            ? `Create a text file named <code>.env</code> at <code>${esc(ch.env_file)}</code> (copy the lines from <code>.env.example</code> on the project's GitHub page).`
            : `In the project folder (<b>E:\\Kimo</b>), copy <code>.env.example</code> and name the copy <code>.env</code>.`}</li>
          <li><b>Telegram:</b> message <b>@BotFather</b>, send <code>/newbot</code>, and paste the token into <code>TELEGRAM_BOT_TOKEN</code>. Send any message to your new bot, open <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code> and copy the chat id into <code>TELEGRAM_CHAT_ID</code>.</li>
          <li><b>Email (Gmail):</b> turn on 2-step verification, create an App password, and fill in <code>SMTP_USER</code>, <code>SMTP_PASSWORD</code> and <code>ALERT_EMAIL_TO</code>.</li>
          <li>${ch.desktop ? "Close Tropira Travel and open it again." : "Close the Tropira Travel window and double-click <code>start.bat</code> again."}</li>
        </ol>
      </details>
    </section>
    ${list.length ? list.map(a => {
      const p = a.params, diff = (a.last_price ?? 0) - (a.start_price ?? 0);
      const trend = diff < 0 ? `<span class="down">↓ ${money(-diff, false, p.currency)}</span>`
        : diff > 0 ? `<span class="up">↑ ${money(diff, false, p.currency)}</span>` : `<span class="muted">No change</span>`;
      return `<article class="alert-card ${a.expired ? "expired" : ""}" data-id="${a.id}">
        <div class="ac-head">
          <div><b>${esc(airportLabel(p.origin))} → ${esc(airportLabel(p.destination))}</b>
            <div class="muted small">${niceDate(p.depart)}${p.return_date ? ` – ${niceDate(p.return_date)}` : " · one way"} · ${SEATS[p.seat] || esc(p.seat)}${p.max_stops === 0 ? " · nonstop" : p.max_stops ? ` · ≤${p.max_stops} stop` : ""}${a.expired ? " · <b>departed</b>" : ""}</div></div>
          <div class="ac-price">${a.last_price != null ? money(a.last_price, false, p.currency) : "—"}<div class="small">${trend}</div></div>
        </div>
        ${sparkline(a.history, p.currency)}
        <div class="muted small">Lowest ${a.lowest_price != null ? money(a.lowest_price, false, p.currency) : "—"}${a.target_price ? ` · target ${money(a.target_price, false, p.currency)}` : ""} · checked ${ago(a.last_checked)}${a.last_error ? ` · <span class="up">last check failed</span>` : ""}</div>
        <div class="ac-actions">
          <button type="button" class="text-btn" data-a="open">Open search</button>
          ${a.expired ? "" : `<button type="button" class="text-btn" data-a="check">Check now</button>`}
          <button type="button" class="text-btn danger" data-a="delete">Remove</button>
        </div>
      </article>`;
    }).join("") : `<div class="state"><h3>No price alerts yet</h3><p>Search for a trip and turn on <b>Track prices</b>.</p></div>`}`;
}
$("#drawerBody").addEventListener("click", async e => {
  const test = e.target.closest("[data-test-notify]");
  if (test) {
    test.disabled = true;
    try { const r = await apiSend("POST", "/api/alerts/test"); test.textContent = `Sent to ${r.sent.join(" and ")} ✓`; }
    catch (err) { test.textContent = err.message; }
    return;
  }
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const id = +b.closest(".alert-card").dataset.id;
  const a = alertsState.list.find(x => x.id === id);
  if (b.dataset.a === "open") {
    const p = a.params;
    const q = new URLSearchParams({ from: p.origin, to: p.destination, d: p.depart, a: p.adults, cls: p.seat, cur: p.currency });
    if (p.return_date) q.set("r", p.return_date);
    if (p.children) q.set("c", p.children);
    if (p.carry_on_bags) q.set("cb", p.carry_on_bags);
    if (p.checked_bags) q.set("ck", p.checked_bags);
    location.search = q.toString();
    return;
  }
  b.disabled = true;
  b.textContent = b.dataset.a === "check" ? "Checking…" : "Removing…";
  try {
    if (b.dataset.a === "check") await apiSend("POST", `/api/alerts/${id}/check`);
    if (b.dataset.a === "delete") await apiSend("DELETE", `/api/alerts/${id}`);
  } catch (err) { alert(err.message); }
  loadAlerts();
});

function openDrawer() { switchTab("alerts"); }

// Missing airline logo → show the airline code instead.
document.addEventListener("error", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains("logo")) return;
  const box = document.createElement("div");
  box.className = "logo fallback";
  box.textContent = img.dataset.code || "✈";
  img.replaceWith(box);
}, true);

// ----------------------------------------------------------------- boot
loadAlerts();
if (loadUrl()) runSearch();
