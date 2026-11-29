// Makes a probe recording safe to commit: home path → "~", long strings truncated,
// secret-looking keys redacted.
// Usage: node probe/scrub.mjs <in.jsonl> <out.jsonl> [--home <path>]
// --home defaults to this machine's home directory; pass the recording machine's
// home (e.g. /Users/name) when scrubbing anywhere else.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const SECRET_KEY = /token|secret|password|api[_-]?key|authorization|cookie/i;
const COUNT_KEY = /tokens$/i; // context_tokens, input_tokens: counts, not secrets

const isSecretKey = (key) => SECRET_KEY.test(key) && !COUNT_KEY.test(key);

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function scrubString(s, home, maxString) {
  let replaced = s;
  if (home) {
    // Claude Code also stores the cwd with '/' turned into '-' in transcript paths
    // (~/.claude/projects/-Users-name-dev-x/), so scrub that form as well.
    replaced = replaced.replaceAll(home, '~').replaceAll(home.replaceAll('/', '-'), '~');
    // The bare username shows up in tool output, e.g. the owner column of `ls -l`.
    const user = basename(home);
    if (user) replaced = replaced.replace(new RegExp(`\\b${escapeRegExp(user)}\\b`, 'g'), 'user');
  }
  if (replaced.length <= maxString) return replaced;
  const removed = replaced.length - maxString;
  return `${replaced.slice(0, maxString)}…[truncated ${removed} chars]`;
}

function scrubValue(value, home, maxString) {
  if (typeof value === 'string') return scrubString(value, home, maxString);
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, home, maxString));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = isSecretKey(k) ? '[redacted]' : scrubValue(v, home, maxString);
    }
    return out;
  }
  return value;
}

export function scrubRecord(record, { home = homedir(), maxString = 2000 } = {}) {
  return scrubValue(record, home, maxString);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const homeAt = args.indexOf('--home');
  const home = homeAt >= 0 ? args.splice(homeAt, 2)[1] : homedir();
  const [inFile, outFile] = args;
  if (!inFile || !outFile || !home) {
    console.error('usage: node probe/scrub.mjs <in.jsonl> <out.jsonl> [--home <path>]');
    process.exit(2);
  }
  const kept = [];
  let dropped = 0;
  for (const line of readFileSync(inFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      kept.push(JSON.stringify(scrubRecord(JSON.parse(line), { home })));
    } catch {
      dropped += 1;
    }
  }
  writeFileSync(outFile, kept.length ? kept.join('\n') + '\n' : '');
  console.log(`scrubbed ${kept.length} lines, dropped ${dropped} unparseable`);
}
