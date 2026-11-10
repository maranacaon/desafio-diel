import { errorFields, writeLog } from './logger';

// Logs ECS para scripts de linha de comando, com o nome do serviço do próprio processo.
export function createScriptLogger(service: string) {
  const base = { 'service.name': service };

  return {
    info: (message: string, fields: Record<string, unknown> = {}) => writeLog('info', message, { ...base, ...fields }),
    warn: (message: string, fields: Record<string, unknown> = {}) => writeLog('warn', message, { ...base, ...fields }),
    error: (message: string, error?: unknown, fields: Record<string, unknown> = {}) =>
      writeLog('error', message, { ...base, ...(error === undefined ? {} : errorFields(error)), ...fields }),
  };
}
