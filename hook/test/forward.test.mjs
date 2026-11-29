import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'forward.mjs');

function runForward(input, port) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, HOGWATCH_PORT: String(port) },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr, ms: Date.now() - started }));
    child.stdin.end(input);
  });
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function stop(server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

test('POSTs stdin unchanged to /events', async () => {
  let req;
  const server = await listen((r, res) => {
    let body = '';
    r.on('data', (d) => (body += d));
    r.on('end', () => {
      req = { method: r.method, url: r.url, headers: r.headers, body };
      res.writeHead(204).end();
    });
  });
  try {
    const r = await runForward('{"hook_event_name":"Stop"}', server.address().port);
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/events');
    assert.equal(req.headers['content-type'], 'application/json');
    assert.equal(req.body, '{"hook_event_name":"Stop"}');
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  } finally {
    await stop(server);
  }
});

test('exits 0 silently within 1500 ms when nothing listens', async () => {
  const server = await listen(() => {});
  const port = server.address().port;
  await stop(server);
  const r = await runForward('{"hook_event_name":"Stop"}', port);
  assert.equal(r.code, 0);
  assert.ok(r.ms < 1500, `took ${r.ms} ms`);
  assert.equal(r.stdout + r.stderr, '');
});

test('gives up within 1500 ms on a server that never answers', async () => {
  const server = await listen(() => {}); // accepts, never responds
  try {
    const r = await runForward('{"hook_event_name":"Stop"}', server.address().port);
    assert.equal(r.code, 0);
    assert.ok(r.ms < 1500, `took ${r.ms} ms`);
    assert.equal(r.stdout + r.stderr, '');
  } finally {
    await stop(server);
  }
});

test('exits 0 silently on empty stdin and on a non-numeric HOGWATCH_PORT', async () => {
  const server = await listen((r, res) => res.writeHead(204).end());
  try {
    const empty = await runForward('', server.address().port);
    assert.equal(empty.code, 0);
    assert.equal(empty.stdout + empty.stderr, '');
  } finally {
    await stop(server);
  }
  const badPort = await runForward('{"hook_event_name":"Stop"}', 'not-a-port');
  assert.equal(badPort.code, 0);
  assert.equal(badPort.stdout + badPort.stderr, '');
});
