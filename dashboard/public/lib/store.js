const DEFAULT_SETTINGS = {
  APP_NAME: "System Dashboard",
  REFRESH_INTERVAL_MS: "4000",
  LOG_TAIL_LINES: "200",
};

export const store = {
  settings: { ...DEFAULT_SETTINGS },
};

export function refreshMs() {
  const value = Number(store.settings.REFRESH_INTERVAL_MS);
  if (!Number.isFinite(value)) return 4000;
  return Math.min(Math.max(value, 1500), 60000);
}
