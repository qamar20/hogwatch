// Raw event log: every accepted event as one JSON line, private to the user, size-capped.
import { appendFileSync, chmodSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ReceivedEvent } from './types';

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

export function openEventLog(opts: { dir?: string; maxBytes?: number } = {}): {
  append(event: ReceivedEvent): void;
  /** Every saved event, oldest first (rotated file, then current); unreadable lines are skipped. */
  readAll(): ReceivedEvent[];
  path: string;
} {
  const dir = opts.dir ?? process.env.HOGWATCH_HOME ?? join(homedir(), '.hogwatch');
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const path = join(dir, 'events.jsonl');
  const rotated = join(dir, 'events.1.jsonl');

  let size = 0;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    size = statSync(path).size;
  } catch {
    // Missing log file is normal; an unusable directory makes append a no-op below.
  }

  return {
    path,
    readAll() {
      const events: ReceivedEvent[] = [];
      for (const file of [rotated, path]) {
        let text = '';
        try {
          text = readFileSync(file, 'utf8');
        } catch {
          continue;
        }
        for (const line of text.split('\n')) {
          if (!line) continue;
          try {
            const e = JSON.parse(line) as ReceivedEvent;
            if (e && typeof e.seq === 'number' && typeof e.receivedAt === 'number' && e.payload && typeof e.payload === 'object') events.push(e);
          } catch {
            // A torn or corrupt line: skip it.
          }
        }
      }
      return events;
    },
    append(event) {
      try {
        const line = JSON.stringify(event) + '\n';
        const bytes = Buffer.byteLength(line);
        if (size > 0 && size + bytes > maxBytes) {
          renameSync(path, rotated);
          size = 0;
        }
        appendFileSync(path, line, { mode: 0o600 });
        size += bytes;
      } catch {
        // Logging must never take the server down.
      }
    },
  };
}
