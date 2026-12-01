import type { Request, Response } from 'express';

export type SseStreamMode = 'serverless' | 'stream';

export interface SseStreamConfig {
  mode: SseStreamMode;
  maxDurationMs: number;
  heartbeatMs: number;
}

export function resolveSseStreamConfig(
  rawEnv: Record<string, string | undefined> = process.env,
  overrides?: { maxDurationMs?: number; heartbeatMs?: number },
): SseStreamConfig {
  const isServerless = rawEnv.VERCEL === '1' || Boolean(rawEnv.AWS_LAMBDA_FUNCTION_NAME);
  if (isServerless) {
    return {
      mode: 'serverless',
      maxDurationMs: 0,
      heartbeatMs: 0,
    };
  }

  const maxDurationMs = Math.min(
    120_000,
    Math.max(100, overrides?.maxDurationMs ?? 55_000),
  );
  const heartbeatMs = Math.min(
    maxDurationMs,
    Math.max(50, overrides?.heartbeatMs ?? 25_000),
  );

  return {
    mode: 'stream',
    maxDurationMs,
    heartbeatMs,
  };
}

export interface BoundedSseStreamOptions {
  initialEvent?: { name: string; data: unknown };
  subscribe?: (sendEvent: (eventName: string, data: unknown) => void) => () => void;
  maxDurationMs?: number;
  heartbeatMs?: number;
}

export function openBoundedSseStream(
  req: Request,
  res: Response,
  options: BoundedSseStreamOptions,
): void {
  const config = resolveSseStreamConfig(process.env, {
    maxDurationMs: options.maxDurationMs,
    heartbeatMs: options.heartbeatMs,
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let unsubscribe = () => {};
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let maxLifetimeTimer: ReturnType<typeof setTimeout> | undefined;

  const writeEvent = (eventName: string, data: unknown) => {
    if (closed || res.writableEnded || res.destroyed) return;
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const closeStream = (reason?: string) => {
    if (closed) return;
    closed = true;
    if (heartbeatTimer !== undefined) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
    if (maxLifetimeTimer !== undefined) {
      clearTimeout(maxLifetimeTimer);
      maxLifetimeTimer = undefined;
    }
    try {
      unsubscribe();
    } catch {
      // Ignore cleanup errors
    }
    if (reason && !res.writableEnded && !res.destroyed) {
      res.write(
        `event: stream_end\ndata: ${JSON.stringify({ reason, mode: config.mode })}\n\n`,
      );
    }
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  };

  if (options.initialEvent) {
    writeEvent(options.initialEvent.name, options.initialEvent.data);
  } else {
    writeEvent('ready', { connected: true, mode: config.mode });
  }

  // On serverless platforms (e.g., Vercel), do not hold the invocation open until the 300s hard timeout;
  // notify the client to switch cleanly to adaptive REST polling right away.
  if (config.mode === 'serverless') {
    closeStream('serverless_polling_mode');
    return;
  }

  if (options.subscribe) {
    unsubscribe = options.subscribe(writeEvent);
  }

  heartbeatTimer = setInterval(() => {
    if (!closed && !res.writableEnded && !res.destroyed) {
      res.write(': ping\n\n');
    }
  }, config.heartbeatMs);
  heartbeatTimer.unref?.();

  maxLifetimeTimer = setTimeout(() => {
    closeStream('max_duration_reached');
  }, config.maxDurationMs);
  maxLifetimeTimer.unref?.();

  req.on('close', () => {
    closeStream();
  });
  res.on('close', () => {
    closeStream();
  });
}
