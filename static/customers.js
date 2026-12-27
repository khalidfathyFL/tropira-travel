"use strict";
// Customers (simple CRM, desktop app): who they are, their quotes, and quick contact actions.

const cState = { list: [], q: "", open: null };

async function loadCustomers() {
  if (!agent.enabled) return;
  try {
    const r = await api("/api/customers", cState.q ? { q: cState.q } : {});
    cState.list = r.customers;
  } catch (e) { toast(e.message); }
  if (activeTab === "customers") renderCustomers();
}

function waLink(phone, text = "") {
  const p = (phone || "").replace(/\D/g, "").replace(/^0/, "20");
  return `https://wa.me/${p}${text ? "?text=" + encodeURIComponent(text) : ""}`;
}

function renderCustomers() {
  $("#customersPanel").innerHTML = `
    <div class="card cust-bar">
      <input id="custSearch" class="q-search" placeholder="Search by name, phone or email" value="${esc(cState.q)}">
      <button type="button" class="btn primary" data-c="new">+ New customer</button>
      <span class="muted small">${agent.storage === "mongodb" ? "Shared in MongoDB" : "Saved on this PC · connect MongoDB in Settings to share"}</span>
    </div>
    ${cState.list.length ? `<div class="cust-grid">${cState.list.map(c => `
      <article class="card cust" data-id="${esc(c.id)}">
        <div class="cust-avatar">${esc((c.name || "?").trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase())}</div>
        <div class="cust-main">
          <b>${esc(c.name)}</b>
          <div class="muted small">${[c.phone, c.email].filter(Boolean).map(esc).join(" · ") || "No contact details"}</div>
          <div class="muted small">${c.quotes || 0} quote${c.quotes === 1 ? "" : "s"}${c.nationality ? " · " + esc(c.nationality) : ""}</div>
        </div>
        <div class="cust-actions">
          <button type="button" class="btn small-btn" data-c="open">Open</button>
        </div>
      </article>`).join("")}</div>`
      : `<div class="empty-tab card"><img src="static/logo-mark.svg" alt=""><h3>No customers yet</h3>
         <p class="muted">Add your customers to keep their contact details, quotes and requests in one place.</p>
         <button type="button" class="btn primary" data-c="new">+ New customer</button></div>`}`;
}

function openCustomerForm(c, onSaved) {
  const body = openModal(c ? "Edit customer" : "New customer", `
    <form id="custForm" class="settings">
      <label class="set-field"><span>Name *</span><input name="name" required maxlength="120" value="${esc(c?.name || "")}"></label>
      <label class="set-field"><span>Phone / WhatsApp</span><input name="phone" maxlength="40" value="${esc(c?.phone || "")}" placeholder="01xxxxxxxxx"></label>
      <label class="set-field"><span>Email</span><input name="email" type="email" maxlength="120" value="${esc(c?.email || "")}"></label>
      <label class="set-field"><span>Nationality / passport</span><input name="nationality" maxlength="60" value="${esc(c?.nationality || "")}" placeholder="e.g. Egyptian"></label>
      <label class="set-field"><span>Notes</span><textarea name="notes" rows="3" maxlength="2000">${esc(c?.notes || "")}</textarea></label>
      <div class="set-foot"><span></span><button class="btn primary" type="submit">${c ? "Save" : "Add customer"}</button></div>
    </form>`);
  body.querySelector("#custForm").addEventListener("submit", async e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    try {
      const saved = c ? await apiSend("PUT", `/api/customers/${c.id}`, data) : await apiSend("POST", "/api/customers", data);
      closeModal();
      toast(c ? "Customer saved" : "Customer added ✓");
      onSaved?.(saved);
      loadCustomers();
    } catch (err) { toast(err.message); }
  });
}

async function openCustomer(id) {
  let c;
  try { c = await api(`/api/customers/${id}`, {}); } catch (e) { toast(e.message); return; }
  const body = openModal(c.name, `
    <div class="cust-detail">
      <div class="cust-contact">
        ${c.phone ? `<a class="btn small-btn primary" href="${esc(waLink(c.phone))}" target="_blank" rel="noopener">WhatsApp</a>
                     <a class="btn small-btn" href="tel:${esc(c.phone)}">Call ${esc(c.phone)}</a>` : ""}
        ${c.email ? `<a class="btn small-btn" href="mailto:${esc(c.email)}">Email</a>` : ""}
        <button type="button" class="btn small-btn" data-cd="edit">Edit</button>
        <button type="button" class="btn small-btn" data-cd="quote">+ New quote</button>
      </div>
      ${c.nationality ? `<p class="muted small">Nationality: ${esc(c.nationality)}</p>` : ""}
      ${c.notes ? `<p class="cust-notes">${esc(c.notes).replace(/\n/g, "<br>")}</p>` : ""}
      <h3>Quotes</h3>
      ${c.quote_list.length ? `<div class="q-list">${c.quote_list.map(q => `
        <div class="card q-row" data-qid="${esc(q.id)}"><div><b>${esc(q.title)}</b><div class="muted small">${esc(q.number || "")} · ${new Date(q.updated).toLocaleDateString("en-GB")}</div></div>
          <span class="q-status s-${esc(q.status)}">${esc(q.status)}</span>
          <div class="q-amt">${money(q.total_sell, false, q.currency)}</div></div>`).join("")}</div>`
      : `<p class="muted small">No quotes yet.</p>`}
      <div class="set-foot"><button type="button" class="text-btn danger" data-cd="delete">Delete customer</button><span></span></div>
    </div>`, { wide: true });
  body.addEventListener("click", async e => {
    const qrow = e.target.closest("[data-qid]");
    if (qrow) {
      const q = c.quote_list.find(x => x.id === qrow.dataset.qid);
      closeModal(); qState.draft = JSON.parse(JSON.stringify(q)); saveDraft(); switchTab("quotes"); return;
    }
    const b = e.target.closest("[data-cd]");
    if (!b) return;
    if (b.dataset.cd === "edit") openCustomerForm(c, () => openCustomer(c.id));
    if (b.dataset.cd === "quote") {
      closeModal();
      qState.draft = { ...blankDraft(), customer_id: c.id, customer_name: c.name };
      saveDraft(); switchTab("quotes");
    }
    if (b.dataset.cd === "delete" && confirm(`Delete ${c.name}? Their quotes stay saved.`)) {
      try { await apiSend("DELETE", `/api/customers/${c.id}`); closeModal(); toast("Customer deleted"); loadCustomers(); }
      catch (err) { toast(err.message); }
    }
  });
}

$("#customersPanel").addEventListener("click", e => {
  const b = e.target.closest("[data-c]");
  if (!b) return;
  if (b.dataset.c === "new") openCustomerForm(null);
  if (b.dataset.c === "open") openCustomer(b.closest(".cust").dataset.id);
});
$("#customersPanel").addEventListener("keydown", e => {
  if (e.target.id === "custSearch" && e.key === "Enter") { cState.q = e.target.value.trim(); loadCustomers(); }
});
document.addEventListener("agent-ready", () => { if (agent.enabled) loadCustomers(); });
document.addEventListener("storage-changed", loadCustomers);
