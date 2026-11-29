import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { startServer } from '../src/server';

type Srv = Awaited<ReturnType<typeof startServer>>;
let srv: Srv | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

function clientDir(withIndex = true): string {
  const dir = mkdtempSync(join(tmpdir(), 'hw-client-'));
  mkdirSync(join(dir, 'assets'));
  if (withIndex) writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'assets', 'app.css'), 'body{}');
  return dir;
}

async function boot(dir = clientDir()) {
  srv = await startServer({ port: 0, logDir: join(mkdtempSync(join(tmpdir(), 'hw-log-')), 'log'), clientDir: dir });
  return srv;
}

/** Raw request: keeps the path exactly as written (fetch would normalise '..'). */
function get(path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; type: string; cache: string; body: string }>((resolve, reject) => {
    const req = request(`${srv!.url}${path}`, { headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          type: String(res.headers['content-type'] ?? ''),
          cache: String(res.headers['cache-control'] ?? ''),
          body,
        }),
      );
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves index.html at /', async () => {
  await boot();
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(res.type).toContain('text/html');
  expect(res.body).toContain('<div id="root">');
  expect(res.cache).toBe('no-cache');
});

test('serves assets with a content type', async () => {
  await boot();
  const js = await get('/assets/app.js');
  expect([js.status, js.type, js.cache]).toEqual([200, 'text/javascript', 'no-cache']);
  expect(js.body).toBe('console.log(1)');
  expect((await get('/assets/app.css')).type).toBe('text/css');
});

test('404s missing files and paths outside the client folder', async () => {
  await boot();
  for (const path of ['/assets/nope.js', '/assets/..%2F..%2Fpackage.json', '/assets/../../package.json', '/../package.json', '/assets/', '/index.html/x']) {
    expect((await get(path)).status, path).toBe(404);
  }
});

test('explains when the client is not built', async () => {
  await boot(clientDir(false));
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(res.body).toContain('npm run build');
});

test('refuses a foreign Host', async () => {
  await boot();
  expect((await get('/', { Host: 'attacker.example' })).status).toBe(403);
  expect((await get('/assets/app.js', { Host: 'attacker.example' })).status).toBe(403);
});
