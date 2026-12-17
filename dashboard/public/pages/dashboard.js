import {
  escapeHtml,
  formatUptime,
  getJson,
  setEngineStatus,
} from "../lib/api.js";
import { refreshMs } from "../lib/store.js";

function stateBadge(container) {
  if (container.state === "running") {
    if (container.health === "unhealthy")
      return '<span class="badge red">unhealthy</span>';
    if (container.health === "starting")
      return '<span class="badge amber">starting</span>';
    return '<span class="badge green">running</span>';
  }
  if (container.state === "exited" || container.state === "dead") {
    return `<span class="badge">${escapeHtml(container.state)}</span>`;
  }
  return `<span class="badge blue">${escapeHtml(container.state)}</span>`;
}

function containerCard(container) {
  const ports = container.ports.length
    ? escapeHtml(container.ports.join(", "))
    : "—";
  const health = container.health ? escapeHtml(container.health) : "—";
  const uptime =
    container.state === "running"
      ? escapeHtml(formatUptime(container.created))
      : "—";
  const dotClass =
    container.state === "running"
      ? container.health === "unhealthy"
        ? "bad"
        : "ok"
      : "";

  return `
    <article class="card">
      <div class="service-top">
        <span class="dot ${dotClass}"></span>
        <h3 title="${escapeHtml(container.name)}">${escapeHtml(container.name)}</h3>
        ${stateBadge(container)}
      </div>
      <p class="image" title="${escapeHtml(container.image)}">${escapeHtml(container.image)}</p>
      <dl class="meta">
        <div><dt>Health</dt><dd>${health}</dd></div>
        <div><dt>Uptime</dt><dd>${uptime}</dd></div>
        <div><dt>Ports</dt><dd title="${ports}">${ports}</dd></div>
      </dl>
      <div class="service-actions">
        <a class="btn small ghost" href="/logs?container=${encodeURIComponent(container.id)}" data-link>View logs</a>
        <a class="btn small ghost" href="/monitor" data-link>Monitor</a>
      </div>
    </article>`;
}

function summaryHtml(summary, docker) {
  const healthTone =
    summary.unhealthy > 0 ? "bad" : summary.running > 0 ? "good" : "warn";
  const healthValue =
    summary.unhealthy > 0
      ? `${summary.unhealthy} unhealthy`
      : summary.running > 0
        ? "All healthy"
        : "No services";
  const refreshSeconds = Math.round(refreshMs() / 1000);

  return `
    <div class="stat-grid">
      <div class="stat">
        <div class="label">Running services</div>
        <div class="value">${summary.running}<small> / ${summary.total}</small></div>
        <div class="note">${summary.stopped} stopped</div>
      </div>
      <div class="stat ${healthTone}">
        <div class="label">Health</div>
        <div class="value text">${healthValue}</div>
        <div class="note">${summary.unhealthy > 0 ? "Needs attention" : "Health checks passing"}</div>
      </div>
      <div class="stat">
        <div class="label">Docker engine</div>
        <div class="value text">${docker.available ? "Online" : "Offline"}</div>
        <div class="note">${docker.available ? `API v${escapeHtml(docker.version || "?")}` : "Socket not reachable"}</div>
      </div>
      <div class="stat">
        <div class="label">Refresh</div>
        <div class="value">${refreshSeconds}s</div>
        <div class="note">Auto-updating</div>
      </div>
    </div>`;
}

export async function renderDashboard(view) {
  view.innerHTML = `
    <section class="page-head">
      <div>
        <h1>System Dashboard</h1>
        <p class="sub">Live status and health of the Docker services on this host</p>
      </div>
      <div class="head-actions">
        <span class="muted" id="dash-updated">Loading…</span>
        <button class="btn ghost" id="dash-refresh" type="button">Refresh</button>
      </div>
    </section>
    <div id="dash-body"><div class="empty">Loading services…</div></div>`;

  const body = view.querySelector("#dash-body");
  const updated = view.querySelector("#dash-updated");
  const refreshButton = view.querySelector("#dash-refresh");

  const load = async () => {
    try {
      const data = await getJson("/api/overview");
      setEngineStatus(data.docker.available, data.docker.version);

      if (!data.docker.available) {
        body.innerHTML = `
          <div class="panel">
            <div class="empty">
              <strong>Docker engine unavailable</strong>
              ${escapeHtml(data.docker.error || "Could not reach the Docker socket.")}
              <br /><br />
              Mount <code>/var/run/docker.sock</code> into the container.
            </div>
          </div>`;
      } else {
        const cards = data.containers.length
          ? `<div class="card-grid">${data.containers.map(containerCard).join("")}</div>`
          : `<div class="panel"><div class="empty"><strong>No services found</strong>Start a container and it will appear here.</div></div>`;
        body.innerHTML = summaryHtml(data.summary, data.docker) + cards;
      }

      updated.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      body.innerHTML = `<div class="panel"><div class="empty"><strong>Could not load services</strong>${escapeHtml(error.message)}</div></div>`;
      updated.textContent = "Update failed";
    }
  };

  refreshButton.addEventListener("click", load);
  await load();
  const timer = window.setInterval(load, refreshMs());

  return () => {
    window.clearInterval(timer);
    refreshButton.removeEventListener("click", load);
  };
}
