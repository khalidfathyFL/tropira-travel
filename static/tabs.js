"use strict";
// Top-level tabs: Flights, Hotels, Transfers, My trips, Alerts. The tab is kept in the URL hash.

const TABS = ["flights", "hotels", "transfers", "quotes", "customers", "trips", "alerts"];

function switchTab(name, { remember = true } = {}) {
  if (!TABS.includes(name) || (name === "alerts" && alertsState.disabled)
      || ((name === "quotes" || name === "customers") && agent.checked && !agent.enabled)) name = "flights";
  activeTab = name;
  $$(".mtab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.go === name)));
  $$(".panel").forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (remember) {
    const url = new URL(location.href);
    url.hash = name === "flights" ? "" : name;
    history.replaceState(null, "", url);
  }
  if (name === "trips") renderTrips();
  if (name === "quotes") { renderQuotes(); loadQuotesData(); }
  if (name === "customers") { renderCustomers(); loadCustomers(); }
  if (name === "alerts") { renderDrawer(); loadAlerts(); }
  if (name === "hotels") renderHotels();
  if (name === "flights" && state.step === "done") renderHotels();
  scrollTo({ top: 0 });
}

$$(".mtab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.go)));
switchTab((location.hash || "").slice(1) || "flights", { remember: false });
checkAgentTools().then(() => { if (!agent.enabled && ["quotes", "customers"].includes(activeTab)) switchTab("flights"); });
$("#multiCityBtn").addEventListener("click", openMultiCity);
