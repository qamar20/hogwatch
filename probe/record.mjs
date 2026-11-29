// HogWatch probe recorder (Milestone 0, throwaway).
// Claude Code hook: appends each hook payload as one JSON line to probe/out/events.jsonl.
// Never prints, always exits 0, so it cannot change the session it records.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out =
  process.env.HOGWATCH_PROBE_OUT ||
  join(dirname(fileURLToPath(import.meta.url)), 'out', 'events.jsonl');

try {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += chunk;

  const record = { receivedAt: Date.now() };
  try {
    record.payload = JSON.parse(text);
  } catch {
    record.raw = text;
  }

  mkdirSync(dirname(out), { recursive: true });
  // One write per record keeps concurrent recorders from interleaving lines.
  appendFileSync(out, JSON.stringify(record) + '\n');
} catch {
  // Swallow everything: a hook must never disturb the session.
}
process.exit(0);
