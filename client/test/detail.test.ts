import { expect, test } from 'vitest';
import type { Agent, WireAgent } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { detailKey, fetchAgentDetail } from '../src/state/detail';

const full = fold(loadFixture()).sessions[FIXTURE_SESSION];
const agent: Agent = full.workers[0];
const live: WireAgent = toWireSession(full).workers[0];

const respond = (status: number, body: string) => (async () => new Response(body, { status })) as typeof fetch;

test('requests the encoded agent path', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(agent));
  }) as unknown as typeof fetch;
  await fetchAgentDetail('main:s 1', { fetchImpl });
  expect(urls).toEqual(['/api/agents/main%3As%201']);
});

test('200 gives the agent', async () => {
  expect(await fetchAgentDetail(agent.id, { fetchImpl: respond(200, JSON.stringify(agent)) })).toEqual({ state: 'ok', agent });
});

test('404 gives missing; other statuses and network errors give error', async () => {
  expect(await fetchAgentDetail('x', { fetchImpl: respond(404, '') })).toEqual({ state: 'missing' });
  expect(await fetchAgentDetail('x', { fetchImpl: respond(500, '') })).toEqual({ state: 'error' });
  const down = (async () => {
    throw new TypeError('network');
  }) as typeof fetch;
  expect(await fetchAgentDetail('x', { fetchImpl: down })).toEqual({ state: 'error' });
  expect(await fetchAgentDetail('x', { fetchImpl: respond(200, 'not json') })).toEqual({ state: 'error' });
});

test('an aborted request rejects with AbortError so callers can drop it', async () => {
  const fetchImpl = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
    })) as unknown as typeof fetch;
  const controller = new AbortController();
  const pending = fetchAgentDetail('x', { signal: controller.signal, fetchImpl });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

test('detailKey changes with status, tool count, files and report, not with the clock', () => {
  const key = detailKey(live);
  expect(detailKey({ ...live, status: 'thinking' })).not.toBe(key);
  expect(detailKey({ ...live, toolCount: live.toolCount + 1 })).not.toBe(key);
  expect(detailKey({ ...live, filesTouched: [...live.filesTouched, 'a.txt'] })).not.toBe(key);
  expect(detailKey({ ...live, hasReport: !live.hasReport })).not.toBe(key);
  expect(detailKey({ ...live, statusSince: live.statusSince + 5000 })).toBe(key);
});
