// Replays a recording (probe format or raw log) into a running HogWatch server, in order.
import { readFileSync } from 'node:fs';
import type { HookPayload } from './types';

const MAX_GAP_MS = 5_000;

export function readRecording(file: string): { receivedAt: number; payload: HookPayload }[] {
  const records: { receivedAt: number; payload: HookPayload }[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r === 'object' && r.payload && typeof r.payload === 'object') {
        records.push({ receivedAt: typeof r.receivedAt === 'number' ? r.receivedAt : 0, payload: r.payload });
      }
    } catch {
      // skip unparseable lines
    }
  }
  return records;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `sessionId` replaces every payload's session id, so a recording can be shown again as a new session. */
export async function replayFile(file: string, opts: { url: string; speed?: number; sessionId?: string }): Promise<number> {
  const speed = opts.speed ?? 1;
  const records = readRecording(file);
  let previous: number | undefined;
  let sent = 0;
  for (const record of records) {
    if (speed > 0 && previous !== undefined) {
      const wait = Math.min((record.receivedAt - previous) / speed, MAX_GAP_MS);
      if (wait > 0) await sleep(wait);
    }
    previous = record.receivedAt;
    const res = await fetch(`${opts.url}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts.sessionId ? { ...record.payload, session_id: opts.sessionId } : record.payload),
    });
    await res.arrayBuffer();
    sent += 1;
  }
  return sent;
}
