export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = /token|secret|password|authorization|api_?key|cookie/i;

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (REDACT_KEYS.test(k)) {
      clean[k] = '[REDACTED]';
    } else if (v instanceof Error) {
      clean[k] = { name: v.name, message: v.message };
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function writeLog(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>) {
  if (level === 'debug' && process.env.NODE_ENV === 'production') return;
  const safeMeta = sanitizeMeta(meta);
  if (process.env.NODE_ENV === 'production') {
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      scope,
      message,
      ...(safeMeta ? { meta: safeMeta } : {})
    });
    if (level === 'error') console.error(entry);
    else if (level === 'warn') console.warn(entry);
    else console.log(entry);
    return;
  }
  const prefix = `[${scope}]`;
  if (level === 'error') console.error(prefix, message, safeMeta || '');
  else if (level === 'warn') console.warn(prefix, message, safeMeta || '');
  else console.log(prefix, message, safeMeta || '');
}

export const logger = {
  debug: (scope: string, msg: string, meta?: Record<string, unknown>) => writeLog('debug', scope, msg, meta),
  info: (scope: string, msg: string, meta?: Record<string, unknown>) => writeLog('info', scope, msg, meta),
  warn: (scope: string, msg: string, meta?: Record<string, unknown>) => writeLog('warn', scope, msg, meta),
  error: (scope: string, msg: string, meta?: Record<string, unknown>) => writeLog('error', scope, msg, meta)
};
