"use strict";

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const DEPLOY_LOG = path.join(DATA_DIR, "deployments.log");
const APP_VERSION = "1.0.0";

const DEFAULT_SETTINGS = {
  APP_NAME: "System Dashboard",
  DOCKER_SOCKET: process.env.DOCKER_SOCKET || "/var/run/docker.sock",
  REFRESH_INTERVAL_MS: "4000",
  LOG_TAIL_LINES: "200",
};

const SPA_ROUTES = new Set([
  "/",
  "/dashboard",
  "/logs",
  "/configuration",
  "/monitor",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

fs.mkdirSync(DATA_DIR, { recursive: true });

let settings = loadSettings();

function loadSettings() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) {
      fs.writeFileSync(
        CONFIG_FILE,
        `${JSON.stringify(DEFAULT_SETTINGS, null, 2)}\n`,
      );
    }
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    return parsed;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next) {
  settings = next;
  fs.writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`);
}

function appendDeployLog(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  fs.appendFileSync(DEPLOY_LOG, `${line}\n`);
  return line;
}

function dockerSocketPath() {
  return settings.DOCKER_SOCKET || DEFAULT_SETTINGS.DOCKER_SOCKET;
}

function dockerRequest(endpoint, { timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: dockerSocketPath(),
        path: endpoint,
        method: "GET",
        headers: { Host: "docker" },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          if (res.statusCode >= 400) {
            reject(
              new Error(
                `Docker API responded ${res.statusCode}: ${body
                  .toString("utf8")
                  .slice(0, 200)}`,
              ),
            );
          } else {
            resolve(body);
          }
        });
      },
    );
    req.setTimeout(timeout, () =>
      req.destroy(new Error("Docker API request timed out")),
    );
    req.on("error", reject);
    req.end();
  });
}

async function dockerJson(endpoint, options) {
  const body = await dockerRequest(endpoint, options);
  return JSON.parse(body.toString("utf8"));
}

function dockerStats(id) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const samples = [];

    const finish = (value, error) => {
      if (settled) return;
      settled = true;
      req.destroy();
      if (value) resolve(value);
      else reject(error);
    };

    const req = http.request(
      {
        socketPath: dockerSocketPath(),
        path: `/containers/${id}/stats?stream=true`,
        method: "GET",
        headers: { Host: "docker" },
      },
      (res) => {
        let buffer = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          buffer += chunk;
          let newline = buffer.indexOf("\n");
          while (newline >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (line) {
              try {
                samples.push(JSON.parse(line));
              } catch {
                // ignore partial frames
              }
            }
            if (samples.length >= 2) {
              finish({ current: samples[1], previous: samples[0] });
              return;
            }
            newline = buffer.indexOf("\n");
          }
        });
        res.on("end", () =>
          finish(null, new Error("Docker stats stream ended")),
        );
        res.on("error", (error) => finish(null, error));
      },
    );

    req.setTimeout(4000, () =>
      finish(null, new Error("Docker stats request timed out")),
    );
    req.on("error", (error) => finish(null, error));
    req.end();
  });
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function parseStats(sample) {
  const current = sample.current || sample;
  const previous = sample.previous || current.precpu_stats || {};
  const cpu = current.cpu_stats || {};
  const previousCpu = previous.cpu_stats || {};
  const cpuDelta =
    (cpu.cpu_usage?.total_usage || 0) -
    (previousCpu.cpu_usage?.total_usage || 0);
  const systemDelta =
    (cpu.system_cpu_usage || 0) - (previousCpu.system_cpu_usage || 0);
  const onlineCpus =
    cpu.online_cpus || cpu.cpu_usage?.percpu_usage?.length || 1;
  const cpuPercent =
    systemDelta > 0 && cpuDelta > 0
      ? (cpuDelta / systemDelta) * onlineCpus * 100
      : 0;

  const memory = current.memory_stats || {};
  const cache = memory.stats?.inactive_file ?? memory.stats?.cache ?? 0;
  const used = Math.max((memory.usage || 0) - cache, 0);
  const limit = memory.limit || 0;

  return {
    cpu: round(cpuPercent),
    memUsed: used,
    memLimit: limit,
    memPercent: limit > 0 ? round((used / limit) * 100) : 0,
  };
}

function parseHealth(status) {
  if (!status) return null;
  if (status.includes("(unhealthy)")) return "unhealthy";
  if (status.includes("(health: starting)")) return "starting";
  if (status.includes("(healthy)")) return "healthy";
  return null;
}

function containerView(container) {
  const name = (container.Names?.[0] || container.Id.slice(0, 12)).replace(
    /^\//,
    "",
  );
  return {
    id: container.Id,
    shortId: container.Id.slice(0, 12),
    name,
    image: container.Image,
    state: container.State,
    status: container.Status,
    health: parseHealth(container.Status),
    created: container.Created,
    ports: [
      ...new Set(
        (container.Ports || []).map((port) =>
          port.PublicPort
            ? `${port.PublicPort}→${port.PrivatePort}/${port.Type}`
            : `${port.PrivatePort}/${port.Type}`,
        ),
      ),
    ],
  };
}

async function getOverview() {
  const result = {
    docker: { available: false, version: null, error: null },
    settings: {
      appName: settings.APP_NAME || DEFAULT_SETTINGS.APP_NAME,
      refreshIntervalMs:
        Number(settings.REFRESH_INTERVAL_MS) ||
        Number(DEFAULT_SETTINGS.REFRESH_INTERVAL_MS),
    },
    containers: [],
    summary: { total: 0, running: 0, stopped: 0, unhealthy: 0 },
  };

  try {
    const version = await dockerJson("/version", { timeout: 3000 });
    result.docker.available = true;
    result.docker.version = version.Version || null;

    const containers = await dockerJson("/containers/json?all=1", {
      timeout: 5000,
    });
    result.containers = containers
      .map(containerView)
      .sort((a, b) => a.name.localeCompare(b.name));
    result.summary.total = result.containers.length;
    result.summary.running = result.containers.filter(
      (container) => container.state === "running",
    ).length;
    result.summary.stopped = result.summary.total - result.summary.running;
    result.summary.unhealthy = result.containers.filter(
      (container) => container.health === "unhealthy",
    ).length;
  } catch (error) {
    result.docker.error = error.message;
  }

  return result;
}

async function getMonitor() {
  const overview = await getOverview();
  const running = overview.containers.filter(
    (container) => container.state === "running",
  );

  const containers = await Promise.all(
    running.map(async (container) => {
      try {
        const sample = await dockerStats(container.id);
        return { ...container, ...parseStats(sample) };
      } catch {
        return {
          ...container,
          cpu: null,
          memUsed: null,
          memLimit: null,
          memPercent: null,
        };
      }
    }),
  );

  return { docker: overview.docker, containers };
}

function demuxDockerLogs(buffer) {
  const lines = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4);
    if (size === 0 || offset + 8 + size > buffer.length) break;
    lines.push(buffer.subarray(offset + 8, offset + 8 + size).toString("utf8"));
    offset += 8 + size;
  }
  if (offset === 0) return buffer.toString("utf8");
  return lines.join("");
}

async function readLogTail(filePath, count) {
  try {
    const content = await fsp.readFile(filePath, "utf8");
    return content
      .split("\n")
      .filter((line) => line.length > 0)
      .slice(-count);
  } catch {
    return [];
  }
}

function clampInt(raw, fallback, min, max) {
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error("Request body too large");
        error.statusCode = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("Invalid JSON body");
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    const error = new Error("settings must be an object");
    error.statusCode = 400;
    throw error;
  }

  const entries = Object.entries(input);
  if (entries.length > 50) {
    const error = new Error("Too many settings (max 50)");
    error.statusCode = 400;
    throw error;
  }

  const next = {};
  for (const [key, value] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) {
      const error = new Error(`Invalid setting name: ${key}`);
      error.statusCode = 400;
      throw error;
    }
    if (typeof value !== "string" || value.length > 500) {
      const error = new Error(`Invalid value for ${key}`);
      error.statusCode = 400;
      throw error;
    }
    next[key] = value.trim();
  }
  return next;
}

function configPayload() {
  return {
    settings,
    defaults: DEFAULT_SETTINGS,
    meta: {
      appVersion: APP_VERSION,
      nodeVersion: process.version,
      dockerSocket: dockerSocketPath(),
      dataDir: DATA_DIR,
      configFile: CONFIG_FILE,
      deploymentLog: DEPLOY_LOG,
    },
  };
}

function streamDeployments(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 3000\n\n");

  let position = 0;
  try {
    position = fs.statSync(DEPLOY_LOG).size;
  } catch {
    position = 0;
  }

  readLogTail(DEPLOY_LOG, 200)
    .then((lines) => {
      for (const line of lines) {
        res.write(`data: ${JSON.stringify({ line })}\n\n`);
      }
    })
    .catch(() => {});

  const timer = setInterval(() => {
    try {
      const stats = fs.statSync(DEPLOY_LOG);
      if (stats.size < position) position = 0;
      if (stats.size <= position) return;
      const length = stats.size - position;
      const buffer = Buffer.alloc(length);
      const fd = fs.openSync(DEPLOY_LOG, "r");
      try {
        fs.readSync(fd, buffer, 0, length, position);
      } finally {
        fs.closeSync(fd);
      }
      position = stats.size;
      for (const line of buffer.toString("utf8").split("\n")) {
        if (line.trim()) {
          res.write(`data: ${JSON.stringify({ line })}\n\n`);
        }
      }
    } catch {
      // the log file may not exist yet
    }
  }, 1000);

  const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 15000);

  req.on("close", () => {
    clearInterval(timer);
    clearInterval(heartbeat);
  });
}

async function serveFile(res, relativePath) {
  const filePath = path.resolve(PUBLIC_DIR, relativePath);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    sendError(res, 403, "Forbidden");
    return;
  }
  try {
    const data = await fsp.readFile(filePath);
    res.writeHead(200, {
      "Content-Type":
        MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  } catch {
    sendError(res, 404, "Not found");
  }
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    pathname = url.pathname;
  }

  if (req.method === "GET" && pathname === "/api/overview") {
    sendJson(res, 200, await getOverview());
    return;
  }

  if (req.method === "GET" && pathname === "/api/monitor") {
    sendJson(res, 200, await getMonitor());
    return;
  }

  if (req.method === "GET" && pathname === "/api/deployments") {
    const tail = clampInt(url.searchParams.get("tail"), 200, 10, 2000);
    const lines = await readLogTail(DEPLOY_LOG, tail);
    sendJson(res, 200, { lines });
    return;
  }

  if (req.method === "GET" && pathname === "/api/deployments/stream") {
    streamDeployments(req, res);
    return;
  }

  if (req.method === "GET" && pathname === "/api/config") {
    sendJson(res, 200, configPayload());
    return;
  }

  if (req.method === "PUT" && pathname === "/api/config") {
    const body = await readJsonBody(req);
    const next = validateSettings(body.settings);
    saveSettings(next);
    appendDeployLog(
      `configuration: ${Object.keys(next).length} settings saved`,
    );
    sendJson(res, 200, configPayload());
    return;
  }

  const logsMatch = pathname.match(/^\/api\/containers\/([^/]+)\/logs$/);
  if (req.method === "GET" && logsMatch) {
    const id = logsMatch[1];
    const fallbackTail =
      Number(settings.LOG_TAIL_LINES) ||
      Number(DEFAULT_SETTINGS.LOG_TAIL_LINES);
    const tail = clampInt(url.searchParams.get("tail"), fallbackTail, 10, 2000);
    const body = await dockerRequest(
      `/containers/${encodeURIComponent(id)}/logs?stdout=1&stderr=1&tail=${tail}`,
      { timeout: 8000 },
    );
    const text = demuxDockerLogs(body);
    const lines = text.split("\n").filter((line) => line.length > 0);
    sendJson(res, 200, { lines });
    return;
  }

  if (req.method === "GET" && SPA_ROUTES.has(pathname)) {
    await serveFile(res, "index.html");
    return;
  }

  if (req.method === "GET") {
    if (pathname.startsWith("/api/")) {
      sendError(res, 404, "Not found");
      return;
    }
    await serveFile(res, pathname.replace(/^\/+/, ""));
    return;
  }

  sendError(res, 405, "Method not allowed");
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    const statusCode = error.statusCode || 502;
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, statusCode, error.message || "Unexpected error");
  });
});

server.listen(PORT, HOST, () => {
  appendDeployLog(`dashboard: server started on ${HOST}:${PORT}`);
  console.log(`System Dashboard listening on http://${HOST}:${PORT}`);
});
