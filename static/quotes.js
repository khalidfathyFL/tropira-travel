"use strict";
// Quote builder (desktop app): combine flights, hotel, transfer and extras, add Tropira's margin,
// save to the database, and export a branded quote PDF with prices for the customer.

const DRAFT_KEY = "tropira.quoteDraft";
const TYPE_ICON = { flight: "✈", hotel: "🏨", transfer: "🚕", other: "＋" };
const qState = { draft: null, list: [], customers: [], search: "" };

function defaultMargin() { return 10; }
function blankDraft() {
  return {
    id: null, title: "", customer_id: null, customer_name: "", currency: $("#currency").value,
    margin_pct: agent.defaultMargin ?? defaultMargin(), items: [], valid_until: addDays(today(), 3),
    notes: "", status: "draft", trip: null,
  };
}
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || blankDraft(); } catch { return blankDraft(); }
}
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(qState.draft)); } catch { /* storage blocked */ }
  drawQuoteBadge();
}
function drawQuoteBadge() {
  const n = qState.draft?.items.length || 0;
  $("#quoteCount").hidden = !n;
  $("#quoteCount").textContent = n;
}

const unitSell = (it, d) => Math.round(it.cost * (1 + ((it.margin_pct ?? d.margin_pct) || 0) / 100));
function quoteTotals(d) {
  let cost = 0, sell = 0;
  for (const it of d.items) { cost += it.cost * it.qty; sell += unitSell(it, d) * it.qty; }
  return { cost: Math.round(cost), sell: Math.round(sell), profit: Math.round(sell - cost) };
}

// Called from flights, hotels and transfers.
function addQuoteItem(item, { title, trip } = {}) {
  if (!agent.enabled) { toast("Quotes are available in the Tropira Travel desktop app"); return; }
  const d = qState.draft || (qState.draft = blankDraft());
  d.items.push({ type: "other", details: "", qty: 1, margin_pct: null, ...item, cost: Math.max(0, Math.round(item.cost || 0)) });
  if (!d.title && title) d.title = title;
  if (trip) d.trip = { ...(d.trip || {}), ...trip };
  saveDraft();
  toast(`Added to quote (${d.items.length} item${d.items.length > 1 ? "s" : ""}) ✓`);
}

async function loadQuotesData() {
  if (!agent.enabled) return;
  try {
    const [q, c] = await Promise.all([api("/api/quotes", qState.search ? { q: qState.search } : {}), api("/api/customers", {})]);
    qState.list = q.quotes;
    qState.customers = c.customers;
  } catch (e) { toast(e.message); }
  if (activeTab === "quotes") renderQuotes();
}

function renderQuotes() {
  const d = qState.draft || (qState.draft = loadDraft());
  const t = quoteTotals(d);
  const cur = d.currency;
  const m = n => money(n, false, cur);
  const custOptions = qState.customers.map(c => `<option value="${esc(c.id)}" ${c.id === d.customer_id ? "selected" : ""}>${esc(c.name)}${c.phone ? " · " + esc(c.phone) : ""}</option>`).join("");
  $("#quotesPanel").innerHTML = `
    <div class="card q-editor">
      <div class="q-head">
        <div>
          <h2>${d.id ? `Quote ${esc(d.number || "")}` : "New quote"}</h2>
          <span class="muted small">${agent.storage === "mongodb" ? "Saved to MongoDB (shared)" : "Saved on this PC"} · ${d.status}</span>
        </div>
        <div class="q-actions-top">
          <button type="button" class="btn small-btn" data-q="new">New quote</button>
        </div>
      </div>
      <div class="q-grid">
        <label class="tf tf-wide"><span>Quote title</span><input data-f="title" value="${esc(d.title)}" placeholder="e.g. Dubai family trip, Feb 2027"></label>
        <label class="tf"><span>Customer</span>
          <select data-f="customer_id"><option value="">— Choose customer —</option>${custOptions}</select></label>
        <button type="button" class="btn small-btn q-newcust" data-q="newcust">+ New customer</button>
        <label class="tf tf-sm"><span>Currency</span><input data-f="currency" value="${esc(cur)}" maxlength="3"></label>
        <label class="tf tf-sm"><span>Margin %</span><input data-f="margin_pct" type="number" min="0" max="500" step="0.5" value="${d.margin_pct}"></label>
        <label class="tf"><span>Valid until</span><input data-f="valid_until" type="date" value="${esc(d.valid_until || "")}"></label>
        <label class="tf"><span>Status</span><select data-f="status">${["draft", "sent", "accepted", "declined"].map(s => `<option ${s === d.status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      </div>

      <table class="q-items">
        <thead><tr><th></th><th>Item</th><th class="num">Qty</th><th class="num">Cost / unit</th><th class="num">Margin %</th><th class="num">Customer price</th><th></th></tr></thead>
        <tbody>${d.items.length ? d.items.map((it, i) => `
          <tr data-i="${i}">
            <td class="q-ico">${TYPE_ICON[it.type] || "＋"}</td>
            <td><input class="q-in" data-it="title" value="${esc(it.title)}"><input class="q-in q-det" data-it="details" value="${esc(it.details || "")}" placeholder="Details shown to the customer"></td>
            <td class="num"><input class="q-in q-num" data-it="qty" type="number" min="1" step="1" value="${it.qty}"></td>
            <td class="num"><input class="q-in q-num" data-it="cost" type="number" min="0" step="1" value="${it.cost}"></td>
            <td class="num"><input class="q-in q-num" data-it="margin_pct" type="number" min="0" step="0.5" value="${it.margin_pct ?? ""}" placeholder="${d.margin_pct}"></td>
            <td class="num"><b>${m(unitSell(it, d) * it.qty)}</b></td>
            <td><button type="button" class="text-btn danger" data-q="rm" aria-label="Remove item">✕</button></td>
          </tr>`).join("") : `<tr><td colspan="7" class="muted q-empty">No items yet. Use <b>Add to quote</b> on flights, hotels or transfers, or add a custom item.</td></tr>`}
        </tbody>
      </table>
      <div class="q-add">
        <button type="button" class="btn small-btn" data-q="add-other">+ Custom item</button>
        <button type="button" class="btn small-btn" data-q="add-transfer">+ Transfer</button>
        <button type="button" class="btn small-btn" data-q="add-visa">+ Visa service</button>
        <button type="button" class="btn small-btn" data-q="add-insurance">+ Travel insurance</button>
      </div>
      <label class="tf"><span>Notes for the customer</span><textarea data-f="notes" rows="3" placeholder="e.g. Prices include breakfast. Payment due within 48 hours.">${esc(d.notes)}</textarea></label>

      <div class="q-totals">
        <div><span class="muted">Our cost</span><b>${m(t.cost)}</b></div>
        <div><span class="muted">Profit</span><b class="down">${m(t.profit)}</b></div>
        <div class="q-sell"><span>Customer pays</span><b>${m(t.sell)}</b></div>
      </div>
      <div class="q-foot">
        <button type="button" class="btn primary" data-q="save">${d.id ? "Save changes" : "Save quote"}</button>
        <button type="button" class="btn" data-q="pdf">${ICON.pdf} Quote PDF</button>
        <button type="button" class="btn" data-q="wa">WhatsApp to customer</button>
        <button type="button" class="btn" data-q="mail">Email</button>
        ${d.id ? `<button type="button" class="text-btn danger" data-q="delete">Delete quote</button>` : ""}
      </div>
    </div>

    <div class="q-list-head">
      <h2 class="section-label">Saved quotes</h2>
      <input id="quoteSearch" class="q-search" placeholder="Search quotes or customers" value="${esc(qState.search)}">
    </div>
    <div class="q-list">${qState.list.length ? qState.list.map(q => `
      <article class="card q-row ${q.id === d.id ? "on" : ""}" data-id="${esc(q.id)}">
        <div><b>${esc(q.title)}</b><div class="muted small">${esc(q.number || "")} · ${esc(q.customer_name || "No customer")} · ${new Date(q.updated).toLocaleDateString("en-GB")}</div></div>
        <span class="q-status s-${esc(q.status)}">${esc(q.status)}</span>
        <div class="q-amt">${money(q.total_sell, false, q.currency)}<span class="muted small">profit ${money(q.profit, false, q.currency)}</span></div>
      </article>`).join("") : `<div class="muted small q-none">No saved quotes yet.</div>`}</div>`;
}

function quoteBody() {
  const d = qState.draft;
  return {
    title: d.title || "Travel quote", customer_id: d.customer_id || null, customer_name: d.customer_name || "",
    currency: (d.currency || "EGP").toUpperCase(), margin_pct: +d.margin_pct || 0,
    items: d.items.map(it => ({ type: it.type, title: it.title || "Item", details: it.details || "", cost: +it.cost || 0, qty: +it.qty || 1,
      margin_pct: it.margin_pct === "" || it.margin_pct == null ? null : +it.margin_pct })),
    valid_until: d.valid_until || null, notes: d.notes || "", status: d.status, trip: d.trip || null,
  };
}

function quoteText(d) {
  const t = quoteTotals(d), m = n => money(n, false, d.currency);
  const lines = [`Hello ${d.customer_name || ""}, here is your Tropira Travel quote${d.number ? " " + d.number : ""}:`, "", d.title || ""];
  d.items.forEach(it => lines.push(`• ${it.title}${it.details ? " (" + it.details + ")" : ""}${it.qty > 1 ? " × " + it.qty : ""}: ${m(unitSell(it, d) * it.qty)}`));
  lines.push("", `Total: ${m(t.sell)}`);
  if (d.valid_until) lines.push(`Valid until ${niceDate(d.valid_until)}.`);
  if (d.notes) lines.push("", d.notes);
  lines.push("", `Payment: ${CO.payments.join(", ")}.`, `${CO.name} · ${CO.phone}`);
  return lines.join("\n");
}

function printQuote() {
  const d = qState.draft, t = quoteTotals(d), m = n => money(n, false, d.currency);
  const cust = qState.customers.find(c => c.id === d.customer_id);
  $("#quotePrint").innerHTML = `
    <div class="qp-head">
      <div class="qp-brand"><img src="static/logo-mark.svg" alt=""><div><div class="qp-script">Tropira</div><div class="qp-sub">TRAVEL</div></div></div>
      <div class="qp-co">${esc(CO.address)}<br>${esc(CO.phone)} · ${esc(CO.email)}</div>
    </div>
    <div class="qp-title">
      <div><h1>Quotation</h1><div>${esc(d.title || "")}</div></div>
      <table class="qp-meta"><tr><td>Quote no.</td><td>${esc(d.number || "Draft")}</td></tr>
        <tr><td>Date</td><td>${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</td></tr>
        ${d.valid_until ? `<tr><td>Valid until</td><td>${niceDate(d.valid_until)}</td></tr>` : ""}</table>
    </div>
    <div class="qp-cust"><span>Prepared for</span><b>${esc(d.customer_name || cust?.name || "Customer")}</b>
      ${cust?.phone ? `<div>${esc(cust.phone)}</div>` : ""}${cust?.email ? `<div>${esc(cust.email)}</div>` : ""}</div>
    <table class="qp-items">
      <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead>
      <tbody>${d.items.map(it => `<tr><td><b>${esc(it.title)}</b>${it.details ? `<div class="qp-det">${esc(it.details)}</div>` : ""}</td>
        <td class="num">${it.qty}</td><td class="num">${m(unitSell(it, d))}</td><td class="num">${m(unitSell(it, d) * it.qty)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="num">${m(t.sell)}</td></tr></tfoot>
    </table>
    ${d.notes ? `<div class="qp-notes"><b>Notes</b><p>${esc(d.notes).replace(/\n/g, "<br>")}</p></div>` : ""}
    <div class="qp-terms">
      <div><b>Payment methods</b><p>${CO.payments.map(esc).join(" · ")}</p></div>
      <div><b>Terms</b><p>Prices are subject to availability until booking is confirmed. Airline and hotel fares can change before payment.</p></div>
    </div>
    <div class="qp-foot">${esc(CO.name)} · ${CO.hours.map(([dd, h]) => `${esc(dd)}: ${esc(h)}`).join(" · ")}</div>`;
  const title = document.title;
  document.title = `Tropira quote ${d.number || ""} ${d.customer_name || ""}`.trim();
  document.body.classList.add("print-quote");
  addEventListener("afterprint", () => { document.body.classList.remove("print-quote"); document.title = title; }, { once: true });
  print();
}

$("#quotesPanel").addEventListener("input", e => {
  const d = qState.draft;
  const f = e.target.dataset.f, k = e.target.dataset.it;
  if (f) {
    d[f] = f === "margin_pct" ? +e.target.value : f === "currency" ? e.target.value.toUpperCase() : e.target.value;
    if (f === "customer_id") d.customer_name = qState.customers.find(c => c.id === e.target.value)?.name || "";
  } else if (k) {
    const it = d.items[+e.target.closest("tr").dataset.i];
    it[k] = k === "title" || k === "details" ? e.target.value : e.target.value === "" && k === "margin_pct" ? null : +e.target.value;
  } else return;
  saveDraft();
  // re-render on change (not on every key) for numbers, so typing isn't interrupted
  if (e.type === "input" && (k === "title" || k === "details" || f === "title" || f === "notes")) return;
  clearTimeout(renderQuotes.t);
  renderQuotes.t = setTimeout(() => { const pos = document.activeElement?.dataset; renderQuotes(); refocus(pos); }, 350);
});
function refocus(ds) {
  if (!ds) return;
  const sel = ds.f ? `[data-f="${ds.f}"]` : ds.it ? `tr[data-i] [data-it="${ds.it}"]` : null;
  if (sel) $("#quotesPanel " + sel)?.focus();
}
$("#quotesPanel").addEventListener("change", e => { if (e.target.dataset.f || e.target.dataset.it) renderQuotes(); });

$("#quotesPanel").addEventListener("click", async e => {
  const row = e.target.closest(".q-row");
  if (row) {
    const q = qState.list.find(x => x.id === row.dataset.id);
    if (q) { qState.draft = JSON.parse(JSON.stringify(q)); saveDraft(); renderQuotes(); scrollTo({ top: 0, behavior: "smooth" }); }
    return;
  }
  const b = e.target.closest("[data-q]");
  if (!b) return;
  const d = qState.draft;
  const act = b.dataset.q;
  if (act === "new") { qState.draft = blankDraft(); saveDraft(); renderQuotes(); }
  if (act === "rm") { d.items.splice(+b.closest("tr").dataset.i, 1); saveDraft(); renderQuotes(); }
  if (act === "add-other") { d.items.push({ type: "other", title: "Custom item", details: "", cost: 0, qty: 1, margin_pct: null }); saveDraft(); renderQuotes(); }
  if (act === "add-transfer") { d.items.push({ type: "transfer", title: "Airport transfer", details: "Private car, meet at arrivals", cost: 0, qty: 1, margin_pct: null }); saveDraft(); renderQuotes(); }
  if (act === "add-visa") { d.items.push({ type: "other", title: "Visa service", details: "", cost: 0, qty: 1, margin_pct: null }); saveDraft(); renderQuotes(); }
  if (act === "add-insurance") { d.items.push({ type: "other", title: "Travel insurance", details: "", cost: 0, qty: 1, margin_pct: null }); saveDraft(); renderQuotes(); }
  if (act === "newcust") openCustomerForm(null, c => { d.customer_id = c.id; d.customer_name = c.name; saveDraft(); loadQuotesData(); });
  if (act === "pdf") { if (!d.items.length) return toast("Add items first"); printQuote(); }
  if (act === "wa" || act === "mail") {
    if (!d.items.length) return toast("Add items first");
    const cust = qState.customers.find(c => c.id === d.customer_id);
    const text = quoteText(d);
    if (act === "wa") {
      const phone = (cust?.phone || "").replace(/\D/g, "").replace(/^0/, "20");
      open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    } else {
      location.href = `mailto:${encodeURIComponent(cust?.email || "")}?subject=${encodeURIComponent("Your Tropira Travel quote " + (d.number || ""))}&body=${encodeURIComponent(text)}`;
    }
    if (d.id && d.status === "draft") { d.status = "sent"; saveDraft(); }
  }
  if (act === "save") {
    if (!d.items.length) return toast("Add items first");
    b.disabled = true;
    try {
      const saved = d.id ? await apiSend("PUT", `/api/quotes/${d.id}`, quoteBody()) : await apiSend("POST", "/api/quotes", quoteBody());
      qState.draft = saved; saveDraft();
      toast(`Quote ${saved.number} saved ✓`);
      await loadQuotesData();
    } catch (err) { toast(err.message); b.disabled = false; }
  }
  if (act === "delete" && d.id && confirm("Delete this quote?")) {
    try { await apiSend("DELETE", `/api/quotes/${d.id}`); qState.draft = blankDraft(); saveDraft(); toast("Quote deleted"); loadQuotesData(); }
    catch (err) { toast(err.message); }
  }
});
$("#quotesPanel").addEventListener("keydown", e => {
  if (e.target.id === "quoteSearch" && e.key === "Enter") { qState.search = e.target.value.trim(); loadQuotesData(); }
});

qState.draft = loadDraft();
drawQuoteBadge();
document.addEventListener("agent-ready", () => { if (agent.enabled) loadQuotesData(); });
document.addEventListener("storage-changed", loadQuotesData);
