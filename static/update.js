"use strict";
// Auto-update (desktop app): checks GitHub Releases at start and offers a one-click update.

async function checkForUpdate() {
  if (!agent.enabled) return;
  let u;
  try { u = await api("/api/update", {}); } catch { return; }
  if (!u.available) return;
  const bar = document.createElement("div");
  bar.className = "update-bar";
  bar.innerHTML = `<span>🎉 <b>Tropira Travel ${esc(u.latest)}</b> is available (you have ${esc(u.current)}).</span>
    <span class="update-actions">
      ${u.page ? `<a class="text-btn" href="${esc(u.page)}" target="_blank" rel="noopener">What's new</a>` : ""}
      <button type="button" class="btn small-btn primary" data-up="go">Update now</button>
      <button type="button" class="text-btn" data-up="later">Later</button>
    </span>`;
  document.body.prepend(bar);
  bar.addEventListener("click", async e => {
    const b = e.target.closest("[data-up]");
    if (!b) return;
    if (b.dataset.up === "later") { bar.remove(); return; }
    b.disabled = true;
    bar.querySelector("span").innerHTML = "Downloading the update… Tropira Travel will close and reopen by itself.";
    try { await apiSend("POST", "/api/update/install", { asset: u.asset }); }
    catch (err) { bar.querySelector("span").textContent = err.message; b.disabled = false; }
  });
}
document.addEventListener("agent-ready", checkForUpdate);
