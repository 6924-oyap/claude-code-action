import { escapeHtml, getJson, setEngineStatus } from "../lib/api.js";
import { store } from "../lib/store.js";

export async function renderLogs(view) {
  view.innerHTML = `
    <section class="page-head">
      <div>
        <h1>Deployment Logs</h1>
        <p class="sub">Real-time output and history of the deployment process</p>
      </div>
      <div class="head-actions">
        <span class="badge" id="stream-state">connecting</span>
        <button class="btn ghost" id="pause" type="button">Pause</button>
        <button class="btn ghost" id="clear" type="button">Clear view</button>
      </div>
    </section>
    <div class="panel">
      <div class="panel-head">
        <h2>Deployment stream</h2>
        <span class="muted" id="deploy-count"></span>
      </div>
      <pre class="log" id="deploy-log">Waiting for deployment output…</pre>
    </div>
    <div class="panel">
      <div class="panel-head">
        <h2>Service logs</h2>
        <div class="row">
          <select id="container-select" class="select" aria-label="Service"><option value="">Loading services…</option></select>
          <button class="btn small" id="load-logs" type="button">Load logs</button>
        </div>
      </div>
      <pre class="log" id="service-log">Choose a service and load its recent output.</pre>
    </div>`;

  const logElement = view.querySelector("#deploy-log");
  const stateElement = view.querySelector("#stream-state");
  const countElement = view.querySelector("#deploy-count");
  const pauseButton = view.querySelector("#pause");
  const clearButton = view.querySelector("#clear");
  const select = view.querySelector("#container-select");
  const serviceLog = view.querySelector("#service-log");
  const loadButton = view.querySelector("#load-logs");

  let lines = [];
  let paused = false;
  let source = null;

  const paint = () => {
    logElement.textContent = lines.length
      ? lines.join("\n")
      : "Waiting for deployment output…";
    countElement.textContent = `${lines.length} lines`;
    logElement.scrollTop = logElement.scrollHeight;
  };

  const connect = () => {
    source = new EventSource("/api/deployments/stream");
    source.onopen = () => {
      stateElement.textContent = "live";
      stateElement.className = "badge green";
    };
    source.onerror = () => {
      stateElement.textContent = "reconnecting";
      stateElement.className = "badge amber";
    };
    source.onmessage = (event) => {
      if (paused) return;
      try {
        const payload = JSON.parse(event.data);
        if (payload && typeof payload.line === "string") {
          lines.push(payload.line);
          if (lines.length > 500) lines = lines.slice(-500);
          paint();
        }
      } catch {
        // ignore malformed frames
      }
    };
  };

  pauseButton.addEventListener("click", () => {
    paused = !paused;
    pauseButton.textContent = paused ? "Resume" : "Pause";
  });

  clearButton.addEventListener("click", () => {
    lines = [];
    paint();
  });

  const loadServiceLogs = async () => {
    const id = select.value;
    if (!id) return;
    serviceLog.textContent = "Loading…";
    try {
      const tail = Number(store.settings.LOG_TAIL_LINES) || 200;
      const data = await getJson(
        `/api/containers/${encodeURIComponent(id)}/logs?tail=${tail}`,
      );
      serviceLog.textContent = data.lines.length
        ? data.lines.join("\n")
        : "No output yet.";
      serviceLog.scrollTop = serviceLog.scrollHeight;
    } catch (error) {
      serviceLog.textContent = `Could not load logs: ${error.message}`;
    }
  };

  let containers = [];
  try {
    const overview = await getJson("/api/overview");
    setEngineStatus(overview.docker.available, overview.docker.version);
    containers = overview.containers;
    select.innerHTML = containers.length
      ? containers
          .map(
            (container) =>
              `<option value="${escapeHtml(container.id)}">${escapeHtml(container.name)}</option>`,
          )
          .join("")
      : '<option value="">No services</option>';
  } catch {
    select.innerHTML = '<option value="">Docker unavailable</option>';
  }

  const initial = new URLSearchParams(window.location.search).get("container");
  if (initial && containers.some((container) => container.id === initial)) {
    select.value = initial;
  }

  loadButton.addEventListener("click", loadServiceLogs);
  select.addEventListener("change", loadServiceLogs);
  if (initial) loadServiceLogs();

  connect();

  return () => {
    if (source) source.close();
  };
}
