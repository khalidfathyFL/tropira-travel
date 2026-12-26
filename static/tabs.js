"use strict";
// Top-level tabs: Flights, Hotels, Transfers, My trips, Alerts. The tab is kept in the URL hash.

const TABS = ["flights", "hotels", "transfers", "trips", "alerts"];

function switchTab(name, { remember = true } = {}) {
  if (!TABS.includes(name) || (name === "alerts" && alertsState.disabled)) name = "flights";
  activeTab = name;
  $$(".mtab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.go === name)));
  $$(".panel").forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (remember) {
    const url = new URL(location.href);
    url.hash = name === "flights" ? "" : name;
    history.replaceState(null, "", url);
  }
  if (name === "trips") renderTrips();
  if (name === "alerts") { renderDrawer(); loadAlerts(); }
  if (name === "hotels") renderHotels();
  if (name === "flights" && state.step === "done") renderHotels();
  scrollTo({ top: 0 });
}

$$(".mtab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.go)));
switchTab((location.hash || "").slice(1) || "flights", { remember: false });
