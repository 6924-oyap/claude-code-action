export async function getJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body && typeof body.error === "string") message = body.error;
    } catch {
      // keep the status text
    }
    throw new Error(message);
  }
  return response.json();
}

export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatUptime(createdSeconds) {
  if (!Number.isFinite(createdSeconds)) return "—";
  let seconds = Math.max(Math.floor(Date.now() / 1000 - createdSeconds), 0);
  const days = Math.floor(seconds / 86400);
  seconds -= days * 86400;
  const hours = Math.floor(seconds / 3600);
  seconds -= hours * 3600;
  const minutes = Math.floor(seconds / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

export function setEngineStatus(available, version) {
  const dot = document.getElementById("engine-dot");
  const label = document.getElementById("engine-label");
  const versionEl = document.getElementById("engine-version");
  if (!dot) return;
  dot.classList.toggle("ok", Boolean(available));
  dot.classList.toggle("bad", !available);
  if (label) {
    label.textContent = available
      ? "Docker engine connected"
      : "Docker engine unavailable";
  }
  if (versionEl) {
    versionEl.textContent = available
      ? `API v${version || "?"}`
      : "Check the socket mount";
  }
}

let toastTimer = null;

export function toast(message, kind = "ok") {
  const element = document.getElementById("toast");
  if (!element) return;
  element.textContent = message;
  element.className = `toast show${kind === "error" ? " error" : ""}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    element.className = "toast";
  }, 2600);
}
