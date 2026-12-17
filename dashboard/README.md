# System Dashboard

A standalone, zero-dependency dashboard for the Docker services running on a host. It is independent of the Claude Code Action code in this repository.

## Pages

| Route            | What it shows                                                      |
| ---------------- | ------------------------------------------------------------------ |
| `/dashboard`     | Status and health of every container, with image, ports and uptime |
| `/logs`          | Live deployment log stream plus per-service logs                   |
| `/configuration` | Editable application settings, stored on disk                      |
| `/monitor`       | CPU and memory usage per container, with a rolling aggregate chart |

## Run it

```bash
cd dashboard
docker compose up -d --build
```

Then open http://localhost:3000.

`./deploy.sh` runs the same compose build and writes its output to `data/deployments.log`, which the logs page streams in real time.

The container needs the Docker socket mounted read-only (`/var/run/docker.sock`). The app only issues GET requests to the Docker Engine API.

## Settings

Settings live in `data/config.json` (inside the `dashboard-data` volume when run with compose):

- `APP_NAME` — name shown in the sidebar and page title
- `DOCKER_SOCKET` — Docker Engine API socket path
- `REFRESH_INTERVAL_MS` — page refresh interval
- `LOG_TAIL_LINES` — number of log lines fetched per service

Saving on the configuration page writes the file and applies the values immediately.

## Security

The dashboard has no authentication and can edit its own settings. Run it on a trusted host or network only, and put an authenticating proxy in front of it before exposing it to the internet.

## Development

```bash
node server.js
```

No dependencies to install; Node 20 or newer is required.
