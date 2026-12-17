import {
  escapeHtml,
  formatBytes,
  getJson,
  setEngineStatus,
} from "../lib/api.js";
import { refreshMs } from "../lib/store.js";

const HISTORY_SIZE = 60;

function tone(percent) {
  if (percent >= 85) return "bad";
  if (percent >= 60) return "warn";
  return "";
}

function monitorRow(container) {
  const cpu = Number.isFinite(container.cpu) ? container.cpu : null;
  const memPercent = Number.isFinite(container.memPercent)
    ? container.memPercent
    : null;
  const cpuWidth = cpu === null ? 0 : Math.min(cpu, 100);
  const memWidth = memPercent === null ? 0 : Math.min(memPercent, 100);
  const memLabel = container.memLimit
    ? `${formatBytes(container.memUsed)} / ${formatBytes(container.memLimit)}`
    : "—";

  return `
    <div class="monitor-row">
      <div class="monitor-name">
        <span class="dot ${container.health === "unhealthy" ? "bad" : "ok"}"></span>
        <span title="${escapeHtml(container.name)}">${escapeHtml(container.name)}</span>
      </div>
      <div class="bar ${tone(cpu ?? 0)}"><span style="width: ${cpuWidth}%"></span></div>
      <div class="num">${cpu === null ? "—" : `${cpu.toFixed(1)}%`}</div>
      <div class="bar ${tone(memPercent ?? 0)}"><span style="width: ${memWidth}%"></span></div>
      <div class="num">${memLabel}</div>
    </div>`;
}

function drawChart(canvas, cpuHistory, memHistory) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  context.strokeStyle = "rgba(148, 163, 184, 0.12)";
  context.lineWidth = 1;
  for (let index = 0; index <= 4; index += 1) {
    const y = (height / 4) * index + 0.5;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  const plot = (history, stroke) => {
    if (history.length < 2) return;
    const step = width / (HISTORY_SIZE - 1);
    const offset = HISTORY_SIZE - history.length;
    context.beginPath();
    history.forEach((value, index) => {
      const x = (offset + index) * step;
      const clamped = Math.min(Math.max(value, 0), 100);
      const y = height - (clamped / 100) * (height - 8) - 4;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.strokeStyle = stroke;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.stroke();
  };

  plot(memHistory, "#60a5fa");
  plot(cpuHistory, "#2dd4bf");
}

export async function renderMonitor(view) {
  view.innerHTML = `
    <section class="page-head">
      <div>
        <h1>Resource Monitor</h1>
        <p class="sub">CPU and memory usage for containers managed by Docker</p>
      </div>
      <div class="head-actions">
        <span class="muted" id="monitor-updated">Loading…</span>
      </div>
    </section>
    <div class="panel">
      <div class="panel-head">
        <h2>Aggregate usage</h2>
        <div class="legend">
          <span><i style="background: #2dd4bf"></i>CPU % (avg)</span>
          <span><i style="background: #60a5fa"></i>Memory % of limit</span>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chart" role="img" aria-label="CPU and memory usage history"></canvas></div>
    </div>
    <div class="panel">
      <div class="panel-head">
        <h2>Containers</h2>
        <span class="muted" id="monitor-count"></span>
      </div>
      <div class="monitor-head">
        <span>Service</span><span>CPU</span><span></span><span>Memory</span><span></span>
      </div>
      <div id="monitor-rows"><div class="empty">Loading stats…</div></div>
    </div>`;

  const rowsElement = view.querySelector("#monitor-rows");
  const chart = view.querySelector("#chart");
  const updated = view.querySelector("#monitor-updated");
  const countElement = view.querySelector("#monitor-count");

  const cpuHistory = [];
  const memHistory = [];
  let loading = false;
  let timer = null;

  const handleResize = () => drawChart(chart, cpuHistory, memHistory);
  window.addEventListener("resize", handleResize);

  const load = async () => {
    if (loading) return;
    loading = true;

    try {
      const data = await getJson("/api/monitor");
      setEngineStatus(data.docker.available, data.docker.version);

      const containers = data.containers;
      if (!containers.length) {
        rowsElement.innerHTML = `<div class="empty"><strong>No running services</strong>Start a container to see its resource usage.</div>`;
        countElement.textContent = "";
      } else {
        rowsElement.innerHTML = containers.map(monitorRow).join("");
        countElement.textContent = `${containers.length} running`;
      }

      const cpuValues = containers
        .map((container) => container.cpu)
        .filter((value) => Number.isFinite(value));
      const averageCpu = cpuValues.length
        ? cpuValues.reduce((sum, value) => sum + value, 0) / cpuValues.length
        : 0;
      const memUsed = containers.reduce(
        (sum, container) =>
          sum + (Number.isFinite(container.memUsed) ? container.memUsed : 0),
        0,
      );
      const memLimit = containers.reduce(
        (sum, container) =>
          sum + (Number.isFinite(container.memLimit) ? container.memLimit : 0),
        0,
      );
      const memPercent = memLimit > 0 ? (memUsed / memLimit) * 100 : 0;

      cpuHistory.push(averageCpu);
      memHistory.push(memPercent);
      if (cpuHistory.length > HISTORY_SIZE) cpuHistory.shift();
      if (memHistory.length > HISTORY_SIZE) memHistory.shift();

      drawChart(chart, cpuHistory, memHistory);
      updated.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      rowsElement.innerHTML = `<div class="empty"><strong>Could not load stats</strong>${escapeHtml(error.message)}</div>`;
      updated.textContent = "Update failed";
    } finally {
      loading = false;
    }
  };

  await load();
  timer = window.setInterval(load, refreshMs());

  return () => {
    window.clearInterval(timer);
    window.removeEventListener("resize", handleResize);
  };
}
