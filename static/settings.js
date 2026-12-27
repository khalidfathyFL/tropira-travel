"use strict";
// Settings dialog (desktop app): MongoDB connection, messages for price alerts, default margin.

async function openSettings() {
  let s;
  try { s = await api("/api/settings", {}); } catch (e) { toast(e.message); return; }
  const v = s.values;
  const field = (key, label, { type = "text", hint = "", placeholder = "" } = {}) => `
    <label class="set-field"><span>${label}</span>
      <input name="${key}" type="${type}" value="${esc(v[key] || "")}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">
      ${hint ? `<small class="muted">${hint}</small>` : ""}</label>`;
  const body = openModal("Settings", `
    <form id="settingsForm" class="settings">
      <section>
        <h3>Database</h3>
        <p class="muted small">Customers and quotes are saved
          <b>${s.storage === "mongodb" ? "in MongoDB (shared by all agents)" : "on this PC only"}</b>.
          ${s.storage_error ? `<br><span class="up">${esc(s.storage_error)}</span>` : ""}</p>
        ${field("MONGODB_URI", "MongoDB connection string", { type: "password", placeholder: "mongodb+srv://user:password@cluster0.xxxxx.mongodb.net/" })}
        <details class="small"><summary>How to get a free MongoDB database (5 minutes)</summary>
          <ol>
            <li>Go to <b>mongodb.com/cloud/atlas/register</b> and sign up (free).</li>
            <li>Create a cluster and choose the <b>M0 Free</b> plan.</li>
            <li>Under <b>Database Access</b>, add a user with a password.</li>
            <li>Under <b>Network Access</b>, add the IP addresses your agents use (or <b>0.0.0.0/0</b> to allow any).</li>
            <li>Click <b>Connect → Drivers</b>, copy the connection string, put your password in it, and paste it above.</li>
          </ol></details>
      </section>
      <section>
        <h3>Quotes</h3>
        ${field("DEFAULT_MARGIN_PCT", "Default margin (%)", { type: "number", placeholder: "10" })}
      </section>
      <section>
        <h3>Price alert messages</h3>
        ${field("TELEGRAM_BOT_TOKEN", "Telegram bot token", { type: "password", hint: "From @BotFather in Telegram." })}
        ${field("TELEGRAM_CHAT_ID", "Telegram chat ID")}
        ${field("SMTP_HOST", "Email server", { placeholder: "smtp.gmail.com" })}
        ${field("SMTP_PORT", "Port", { placeholder: "587" })}
        ${field("SMTP_USER", "Email user")}
        ${field("SMTP_PASSWORD", "Email password / app password", { type: "password" })}
        ${field("ALERT_EMAIL_TO", "Send alerts to")}
      </section>
      <div class="set-foot">
        <span class="muted small">Saved in ${esc(s.env_file)}</span>
        <button class="btn primary" type="submit">Save settings</button>
      </div>
    </form>`, { wide: true });
  body.querySelector("#settingsForm").addEventListener("submit", async e => {
    e.preventDefault();
    const btn = e.target.querySelector("[type=submit]");
    btn.disabled = true; btn.textContent = "Saving…";
    const values = Object.fromEntries(new FormData(e.target));
    try {
      const r = await apiSend("POST", "/api/settings", { values });
      agent.storage = r.storage;
      toast(r.storage === "mongodb" ? "Saved. Connected to MongoDB ✓" : "Settings saved");
      closeModal();
      document.dispatchEvent(new CustomEvent("storage-changed"));
    } catch (err) {
      toast(err.message);
      btn.disabled = false; btn.textContent = "Save settings";
    }
  });
}
$("#settingsBtn").addEventListener("click", openSettings);
