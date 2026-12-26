"use strict";
// Agency footer, "Book this trip with Tropira" box, and the PDF contact block.
// Uses helpers from app.js / hotels.js (esc, $, state, pax, niceDate, clock, money, hotelState, stayFor...).

const CO = window.TROPIRA_COMPANY;
const ICONS = {
  phone: '<svg viewBox="0 0 24 24"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 10.41V7h-2v6.24l4.39 2.64 1.03-1.71L13 12.41z"/></svg>',
  card: '<svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z"/></svg>',
  wa: '<svg viewBox="0 0 24 24"><path d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.4 5 5.1-1.34A9.9 9.9 0 1 0 12.04 2zm5.8 14.1c-.24.68-1.42 1.3-1.95 1.34-.5.05-.97.23-3.27-.68-2.77-1.09-4.52-3.93-4.65-4.11-.14-.18-1.1-1.47-1.1-2.8 0-1.33.7-1.98.95-2.25.24-.27.53-.34.71-.34h.51c.16 0 .38-.06.6.46.23.54.77 1.87.84 2 .07.14.11.3.02.48-.09.18-.14.3-.27.46l-.41.48c-.14.13-.28.28-.12.55.16.27.7 1.16 1.51 1.88 1.04.93 1.92 1.21 2.19 1.35.27.14.43.11.59-.07.16-.18.68-.79.86-1.06.18-.27.36-.23.6-.14.25.09 1.57.74 1.84.88.27.13.45.2.52.31.07.11.07.65-.17 1.33z"/></svg>',
  fb: '<svg viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 22 12z"/></svg>',
  ig: '<svg viewBox="0 0 24 24"><path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.2 5.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM21.94 7.1c-.05-1.07-.29-2.02-1.07-2.8s-1.73-1.02-2.8-1.07C16.97 3.17 7.03 3.17 5.93 3.23c-1.07.05-2.02.29-2.8 1.07S2.11 6.03 2.06 7.1c-.06 1.1-.06 8.7 0 9.8.05 1.07.29 2.02 1.07 2.8s1.73 1.02 2.8 1.07c1.1.06 11.04.06 12.14 0 1.07-.05 2.02-.29 2.8-1.07s1.02-1.73 1.07-2.8c.06-1.1.06-8.7 0-9.8z"/></svg>',
};

function renderCompanyFooter() {
  if (!CO) return;
  $("#company").innerHTML = `
    <div class="co-wrap">
      <div class="co-brand">
        <div class="co-name">${esc(CO.name)}</div>
        <p class="muted">${esc(CO.tagline)}</p>
        <div class="co-social">
          <a href="${esc(CO.facebook)}" target="_blank" rel="noopener" aria-label="Facebook">${ICONS.fb}</a>
          <a href="${esc(CO.instagram)}" target="_blank" rel="noopener" aria-label="Instagram">${ICONS.ig}</a>
          <a href="https://wa.me/${esc(CO.whatsapp)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ICONS.wa}</a>
        </div>
      </div>
      <div class="co-col">
        <h4>${ICONS.clock} Working hours</h4>
        ${CO.hours.map(([d, h]) => `<div class="co-row"><span>${esc(d)}</span><b>${esc(h)}</b></div>`).join("")}
      </div>
      <div class="co-col">
        <h4>${ICONS.pin} Visit us</h4>
        <p>${esc(CO.address)}</p>
        <a class="co-link" href="${esc(CO.mapUrl)}" target="_blank" rel="noopener">Open in Google Maps ↗</a>
      </div>
      <div class="co-col">
        <h4>${ICONS.phone} Contact</h4>
        <a class="co-link" href="tel:${esc(CO.phoneIntl)}">${esc(CO.phone)}</a>
        <a class="co-link" href="mailto:${esc(CO.email)}">${esc(CO.email)}</a>
        <h4 class="co-pay-h">${ICONS.card} Payment</h4>
        <div class="co-pay">${CO.payments.map(p => `<span>${esc(p)}</span>`).join("")}</div>
      </div>
    </div>`;
}

// Plain-text summary of the chosen trip, for WhatsApp and email.
function tripMessage() {
  const p = state.params, out = state.chosenOut, ret = state.chosenRet;
  if (!p || !out) return "";
  const leg = f => `${niceDate(f.departure)}: ${f.legs[0].from} ${clock(f.departure)} → ${f.legs[f.legs.length - 1].to} ${clock(f.arrival)} (${f.legs.map(l => l.flight_number).join(", ")})`;
  const people = [pax.adults && `${pax.adults} adult${pax.adults > 1 ? "s" : ""}`,
    pax.children && `${pax.children} child${pax.children > 1 ? "ren" : ""}`,
    (pax.infants_in_seat + pax.infants_on_lap) && `${pax.infants_in_seat + pax.infants_on_lap} infant(s)`].filter(Boolean).join(", ");
  const lines = [
    `Hello ${CO.name}, I'd like to book this trip:`,
    "",
    `Flights (${SEATS[p.seat]}, ${people}):`,
    `• Departing ${leg(out)}`,
    ...(ret ? [`• Returning ${leg(ret)}`] : []),
    `Price seen: ${money((ret || out).price)} ${ret ? "round trip" : "one way"}`,
  ];
  const h = typeof hotelState !== "undefined" ? hotelState.chosen : null;
  const s = h && typeof stayFor === "function" ? stayFor() : null;
  if (h && s) {
    lines.push("", `Hotel: ${h.hotel.name}${h.hotel.stars ? ` (${h.hotel.stars}★)` : ""}`,
      `• ${niceDate(s.checkIn)} – ${niceDate(s.checkOut)}`, `• Price seen: ${money(h.hotel.price)} per night`);
  }
  lines.push("", "Please confirm availability and the final price. Thank you!");
  return lines.join("\n");
}

function bookWithTropiraHTML() {
  if (!CO) return "";
  const msg = tripMessage();
  const wa = `https://wa.me/${encodeURIComponent(CO.whatsapp)}?text=${encodeURIComponent(msg)}`;
  const mail = `mailto:${CO.email}?subject=${encodeURIComponent("Booking request: " + state.params.origin + " → " + state.params.destination)}&body=${encodeURIComponent(msg)}`;
  return `<div class="book-co">
    <div class="book-co-text">
      <b>Book this trip with ${esc(CO.name)}</b>
      <span class="muted">Send us your flights${typeof hotelState !== "undefined" && hotelState.chosen ? " and hotel" : ""} and we'll confirm the final price. Pay by cash, bank transfer, Vodafone Cash or InstaPay.</span>
    </div>
    <div class="book-co-actions">
      <a class="btn primary" href="${esc(wa)}" target="_blank" rel="noopener">${ICONS.wa} WhatsApp</a>
      <a class="btn" href="tel:${esc(CO.phoneIntl)}">${ICONS.phone} Call</a>
      <a class="btn" href="${esc(mail)}">${ICONS.mail} Email</a>
    </div>
  </div>`;
}

// Contact block printed at the bottom of the itinerary PDF.
function printCompanyBlock() {
  if (!CO) return;
  $("#printCompany").innerHTML = `
    <div class="pc-name">${esc(CO.name)}</div>
    <div>${esc(CO.address)}</div>
    <div>Phone ${esc(CO.phone)} · ${esc(CO.email)}</div>
    <div>${CO.hours.map(([d, h]) => `${esc(d)}: ${esc(h)}`).join(" · ")}</div>`;
}

renderCompanyFooter();
printCompanyBlock();
