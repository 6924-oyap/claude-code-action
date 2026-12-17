import { escapeHtml, getJson, toast } from "../lib/api.js";
import { store } from "../lib/store.js";

function rowHtml(key, value) {
  return `
    <div class="setting-row">
      <input class="setting-key" value="${escapeHtml(key)}" spellcheck="false" aria-label="Variable name" autocomplete="off" />
      <input class="setting-value" value="${escapeHtml(value)}" spellcheck="false" aria-label="Value for ${escapeHtml(key)}" autocomplete="off" />
      <button class="icon-btn" type="button" title="Remove ${escapeHtml(key)}" aria-label="Remove ${escapeHtml(key)}">×</button>
    </div>`;
}

export async function renderConfiguration(view) {
  let data;
  try {
    data = await getJson("/api/config");
  } catch (error) {
    view.innerHTML = `
      <section class="page-head">
        <div><h1>Service Configuration</h1><p class="sub">Application settings</p></div>
      </section>
      <div class="panel"><div class="empty"><strong>Could not load configuration</strong>${escapeHtml(error.message)}</div></div>`;
    return () => {};
  }

  view.innerHTML = `
    <section class="page-head">
      <div>
        <h1>Service Configuration</h1>
        <p class="sub">Environment variables and settings applied to this dashboard</p>
      </div>
      <div class="head-actions">
        <button class="btn" id="save" type="button">Save changes</button>
      </div>
    </section>
    <div class="panel">
      <div class="panel-head">
        <h2>Application settings</h2>
        <button class="btn small ghost" id="add" type="button">+ Add variable</button>
      </div>
      <p class="hint">
        Stored in <code>${escapeHtml(data.meta.configFile)}</code> and applied immediately.
        <code>REFRESH_INTERVAL_MS</code> controls page refresh, <code>LOG_TAIL_LINES</code> controls log depth and
        <code>DOCKER_SOCKET</code> points at the Docker API socket.
      </p>
      <div class="settings" id="rows"></div>
      <div class="panel-foot">
        <span class="muted" id="save-state">Changes are written to disk on save.</span>
      </div>
    </div>
    <div class="panel">
      <div class="panel-head"><h2>Runtime</h2></div>
      <dl class="kv">
        <dt>Docker socket</dt><dd>${escapeHtml(data.meta.dockerSocket)}</dd>
        <dt>Data directory</dt><dd>${escapeHtml(data.meta.dataDir)}</dd>
        <dt>Deployment log</dt><dd>${escapeHtml(data.meta.deploymentLog)}</dd>
        <dt>Node runtime</dt><dd>${escapeHtml(data.meta.nodeVersion)}</dd>
        <dt>App version</dt><dd>${escapeHtml(data.meta.appVersion)}</dd>
      </dl>
    </div>`;

  const rowsElement = view.querySelector("#rows");
  const saveButton = view.querySelector("#save");
  const saveState = view.querySelector("#save-state");

  const renderRows = (settings) => {
    rowsElement.innerHTML = Object.entries(settings)
      .map(([key, value]) => rowHtml(key, value))
      .join("");
  };

  renderRows(data.settings);

  rowsElement.addEventListener("click", (event) => {
    const button = event.target.closest(".icon-btn");
    if (!button) return;
    const row = button.closest(".setting-row");
    if (row) row.remove();
  });

  view.querySelector("#add").addEventListener("click", () => {
    rowsElement.insertAdjacentHTML("beforeend", rowHtml("NEW_SETTING", ""));
    const inputs = rowsElement.querySelectorAll(".setting-key");
    const last = inputs[inputs.length - 1];
    if (last) {
      last.focus();
      last.select();
    }
  });

  const collect = () => {
    const settings = {};
    for (const row of rowsElement.querySelectorAll(".setting-row")) {
      const key = row.querySelector(".setting-key").value.trim();
      const value = row.querySelector(".setting-value").value;
      if (!key) continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) {
        throw new Error(`"${key}" is not a valid variable name`);
      }
      if (Object.prototype.hasOwnProperty.call(settings, key)) {
        throw new Error(`Duplicate variable: ${key}`);
      }
      settings[key] = value;
    }
    return settings;
  };

  let saving = false;

  const save = async () => {
    if (saving) return;

    let settings;
    try {
      settings = collect();
    } catch (error) {
      toast(error.message, "error");
      return;
    }

    saving = true;
    saveButton.disabled = true;
    saveState.textContent = "Saving…";

    try {
      const saved = await getJson("/api/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      store.settings = saved.settings;
      renderRows(saved.settings);
      saveState.textContent = `Saved at ${new Date().toLocaleTimeString()}`;
      toast("Configuration saved");
    } catch (error) {
      saveState.textContent = "Save failed";
      toast(error.message, "error");
    } finally {
      saving = false;
      saveButton.disabled = false;
    }
  };

  saveButton.addEventListener("click", save);

  return () => {};
}
