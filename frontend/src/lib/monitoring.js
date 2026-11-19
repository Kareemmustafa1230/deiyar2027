/** Sends front-end errors to Sentry when VITE_SENTRY_DSN is set at build time; otherwise does nothing (and loads nothing). */
export function initMonitoring() {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn) return
  import('@sentry/react').then((Sentry) => Sentry.init({ dsn, tracesSampleRate: 0.1, sendDefaultPii: false, environment: import.meta.env.MODE })).catch(() => {})
}
