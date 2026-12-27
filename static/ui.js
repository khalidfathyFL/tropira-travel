"use strict";
// Small shared UI pieces: a modal dialog and an "agent tools" check (desktop app only).

function openModal(title, bodyHTML, { wide = false, onClose } = {}) {
  closeModal();
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap";
  wrap.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">
          <svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button></div>
      <div class="modal-body">${bodyHTML}</div>
    </div>`;
  wrap.addEventListener("mousedown", e => { if (e.target === wrap) closeModal(); });
  wrap.querySelector("[data-close]").addEventListener("click", closeModal);
  wrap._onClose = onClose;
  document.body.appendChild(wrap);
  document.body.classList.add("modal-open");
  wrap.querySelector("input, select, textarea, button:not([data-close])")?.focus();
  return wrap.querySelector(".modal-body");
}
function closeModal() {
  const w = $(".modal-wrap");
  if (!w) return;
  w._onClose?.();
  w.remove();
  document.body.classList.remove("modal-open");
}
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

// Agent tools (customers, quotes, settings) exist only in the desktop app, never on the public site.
const agent = { enabled: false, storage: "local", checked: false };
async function checkAgentTools() {
  try {
    const s = await api("/api/settings", {});
    agent.enabled = true;
    agent.storage = s.storage;
    agent.storageError = s.storage_error;
  } catch {
    agent.enabled = false;
  }
  agent.checked = true;
  $$(".agent-only").forEach(el => { el.hidden = !agent.enabled; });
  document.dispatchEvent(new CustomEvent("agent-ready"));
}
