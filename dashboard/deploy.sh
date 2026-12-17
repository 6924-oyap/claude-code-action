#!/bin/sh
set -eu
cd "$(dirname "$0")"

mkdir -p data
log="data/deployments.log"
stamp() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }

echo "[$(stamp)] deploy: docker compose up --build started" | tee -a "$log"
if docker compose up -d --build 2>&1 | tee -a "$log"; then
  echo "[$(stamp)] deploy: finished successfully" | tee -a "$log"
else
  echo "[$(stamp)] deploy: failed" | tee -a "$log"
  exit 1
fi
