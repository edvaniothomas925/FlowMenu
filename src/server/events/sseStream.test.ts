import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { openBoundedSseStream, resolveSseStreamConfig } from './sseStream.ts';

test('resolveSseStreamConfig switches to immediate polling mode on Vercel/Lambda serverless runtimes', () => {
  const serverless = resolveSseStreamConfig({ VERCEL: '1' });
  assert.equal(serverless.mode, 'serverless');
  assert.equal(serverless.maxDurationMs, 0);

  const bounded = resolveSseStreamConfig({});
  assert.equal(bounded.mode, 'stream');
  assert.equal(bounded.maxDurationMs, 55_000);
  assert.equal(bounded.heartbeatMs, 25_000);
});

test('openBoundedSseStream closes immediately with serverless stream_end event under VERCEL=1', async () => {
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';

  const app = express();
  let subscribed = false;
  app.get('/stream', (req, res) => {
    openBoundedSseStream(req, res, {
      initialEvent: { name: 'ready', data: { connected: true } },
      subscribe: () => {
        subscribed = true;
        return () => {};
      },
    });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const startedAt = Date.now();
    const response = await fetch(`http://127.0.0.1:${address.port}/stream`);
    const body = await response.text();
    const elapsedMs = Date.now() - startedAt;

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
    assert.match(body, /event: ready/);
    assert.match(body, /event: stream_end/);
    assert.match(body, /"mode":"serverless"/);
    assert.equal(subscribed, false);
    assert.ok(elapsedMs < 2000, `Expected immediate close, took ${elapsedMs}ms`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = prevVercel;
    }
  }
});

test('openBoundedSseStream enforces maxDurationMs in stream mode and invokes cleanup cleanly', async () => {
  const prevVercel = process.env.VERCEL;
  const prevLambda = process.env.AWS_LAMBDA_FUNCTION_NAME;
  delete process.env.VERCEL;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;

  const app = express();
  let cleanedUp = false;

  app.get('/stream', (req, res) => {
    openBoundedSseStream(req, res, {
      initialEvent: { name: 'ready', data: { connected: true } },
      maxDurationMs: 140,
      heartbeatMs: 60,
      subscribe: (sendEvent) => {
        sendEvent('notification', { id: 'notif-1' });
        return () => {
          cleanedUp = true;
        };
      },
    });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const response = await fetch(`http://127.0.0.1:${address.port}/stream`);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(body, /event: ready/);
    assert.match(body, /event: notification/);
    assert.match(body, /notif-1/);
    assert.match(body, /event: stream_end/);
    assert.match(body, /"reason":"max_duration_reached"/);
    assert.equal(cleanedUp, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
    if (prevLambda !== undefined) process.env.AWS_LAMBDA_FUNCTION_NAME = prevLambda;
  }
});
