"use strict";
// Destination info card: local time, weather for the travel dates, currency rate, entry-rule links.

const destCache = {};

async function renderDestination(el, city, start, end) {
  if (!el || !city || !start) { if (el) el.innerHTML = ""; return; }
  const cur = $("#currency").value;
  const key = [city, start, end, cur].join("|");
  el.innerHTML = `<div class="card dest skel-dest"><span class="spinner"></span> Loading info about ${esc(city)}…</div>`;
  let d = destCache[key];
  if (!d) {
    try { d = destCache[key] = await api("/api/destination", { city, start, end: end || start, currency: cur }); }
    catch { el.innerHTML = ""; return; }
  }
  if (el.dataset.key && el.dataset.key !== key) return;  // a newer request replaced this one
  const w = d.weather;
  const tz = d.timezone;
  let localTime = "", diff = "";
  if (tz) {
    try {
      localTime = new Date().toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
      const there = new Date(new Date().toLocaleString("en-US", { timeZone: tz }));
      const here = new Date(new Date().toLocaleString("en-US"));
      const h = Math.round((there - here) / 36e5);
      diff = h === 0 ? "same time as you" : `${Math.abs(h)} hr ${h > 0 ? "ahead of" : "behind"} you`;
    } catch { /* unknown zone */ }
  }
  const f = d.facts || {};
  el.innerHTML = `
    <div class="card dest">
      <div class="dest-title"><span class="dest-flag">${esc(f.flag || "🌍")}</span>
        <div><b>${esc(d.city)}, ${esc(d.country || "")}</b><span class="muted small">Good to know before you go</span></div></div>
      <div class="dest-grid">
        ${localTime ? `<div class="dest-item"><span class="t-label">Local time</span><b>${esc(localTime)}</b><span class="muted small">${esc(diff)}</span></div>` : ""}
        ${w && w.days?.length ? `<div class="dest-item"><span class="t-label">${w.kind === "forecast" ? "Forecast" : "Weather last year, same dates"}</span>
          <b>${w.high}° / ${w.low}°C</b><span class="muted small">${esc(w.summary || "")}${w.rain_days ? ` · ${w.rain_days} rainy day${w.rain_days > 1 ? "s" : ""}` : " · dry"}</span></div>` : ""}
        ${f.currency ? `<div class="dest-item"><span class="t-label">Currency</span><b>${esc(f.currency)}</b>
          <span class="muted small">${d.rate ? `1 ${esc(d.rate.from)} = ${d.rate.value} ${esc(d.rate.to)}` : ""}</span></div>` : ""}
        <div class="dest-item"><span class="t-label">Entry & visa rules</span>
          ${d.entry_links.map(l => `<a class="co-link small" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)} ↗</a>`).join("")}
          <span class="muted small">Rules depend on your passport. Always check before you book.</span></div>
      </div>
    </div>`;
}
