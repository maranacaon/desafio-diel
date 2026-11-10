import apm = require('elastic-apm-node');

export const apmEnabled = Boolean(process.env.ELASTIC_APM_SERVER_URL);

// Importado primeiro em main.ts: o agente precisa iniciar antes de http, express e pg.
if (apmEnabled && !apm.isStarted()) {
  apm.start({
    serviceName: process.env.ELASTIC_APM_SERVICE_NAME ?? 'celsius-360-api',
    environment: process.env.ELASTIC_APM_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    captureHeaders: false,
    centralConfig: false,
  });
}

export function traceIds(): Record<string, string> {
  if (!apmEnabled) return {};

  const ids = apm.currentTraceIds as Record<string, string | undefined>;
  const fields: Record<string, string> = {};
  if (ids['trace.id']) fields['trace.id'] = ids['trace.id'];
  if (ids['transaction.id']) fields['transaction.id'] = ids['transaction.id'];
  return fields;
}

export function captureError(error: unknown): void {
  if (apmEnabled) apm.captureError(error instanceof Error ? error : String(error));
}
