type LogLevel = 'info' | 'warn' | 'error';

interface LogContext {
  [key: string]: unknown;
}

function serializeError(error: unknown): Record<string, unknown> | undefined {
  if (!error) return undefined;
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack:
        process.env.NODE_ENV === 'production'
          ? error.stack?.split('\n').slice(0, 6).join('\n')
          : error.stack,
    };
  }
  return { raw: String(error) };
}

function emitLog(
  level: LogLevel,
  scope: string,
  message: string,
  context?: LogContext,
  error?: unknown
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(context ? { context } : {}),
    ...(error ? { error: serializeError(error) } : {}),
  };

  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }

  // Optional non-blocking critical alert forwarding (Discord/Slack/custom monitoring webhook)
  if (level === 'error') {
    const webhookUrl = process.env.ERROR_REPORTING_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      const text = `[JadiKuis ERROR][${scope}] ${message}${
        error instanceof Error ? `: ${error.message}` : ''
      }`;
      void fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: text,
          text,
          payload,
        }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => {
        // Never break request flow if monitoring webhook fails
      });
    }
  }
}

export function logInfo(scope: string, message: string, context?: LogContext): void {
  emitLog('info', scope, message, context);
}

export function logWarn(
  scope: string,
  message: string,
  context?: LogContext,
  error?: unknown
): void {
  emitLog('warn', scope, message, context, error);
}

export function logError(
  scope: string,
  message: string,
  error?: unknown,
  context?: LogContext
): void {
  emitLog('error', scope, message, context, error);
}
