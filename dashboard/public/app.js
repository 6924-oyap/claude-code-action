import { getJson, setEngineStatus } from "./lib/api.js";
import { store } from "./lib/store.js";
import { renderDashboard } from "./pages/dashboard.js";
import { renderLogs } from "./pages/logs.js";
import { renderConfiguration } from "./pages/configuration.js";
import { renderMonitor } from "./pages/monitor.js";

const routes = {
  "/dashboard": renderDashboard,
  "/logs": renderLogs,
  "/configuration": renderConfiguration,
  "/monitor": renderMonitor,
};

let cleanup = null;

function normalizePath() {
  const path = window.location.pathname.replace(/\/+$/, "");
  return path === "" ? "/dashboard" : path;
}

function highlightNav(path) {
  document.querySelectorAll(".nav a").forEach((link) => {
    link.classList.toggle("active", link.getAttribute("href") === path);
  });
}

async function loadSettings() {
  try {
    const data = await getJson("/api/config");
    if (data && data.settings) store.settings = data.settings;
    const name = store.settings.APP_NAME || "System Dashboard";
    document.title = name;
    const brand = document.querySelector(".brand-name");
    if (brand) brand.textContent = name;
  } catch {
    // pages surface their own errors
  }

  try {
    const overview = await getJson("/api/overview");
    setEngineStatus(overview.docker.available, overview.docker.version);
  } catch {
    setEngineStatus(false, null);
  }
}

async function renderRoute() {
  if (typeof cleanup === "function") cleanup();
  cleanup = null;

  const path = normalizePath();
  highlightNav(path);

  const view = document.getElementById("view");
  if (!view) return;
  view.innerHTML = "";

  const render = routes[path] || renderDashboard;
  cleanup = (await render(view)) || null;
  window.scrollTo({ top: 0 });
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-link]");
  if (!link) return;
  const href = link.getAttribute("href");
  if (!href || href.startsWith("http")) return;
  event.preventDefault();
  window.history.pushState({}, "", href);
  renderRoute();
});

window.addEventListener("popstate", renderRoute);

loadSettings().then(renderRoute);
