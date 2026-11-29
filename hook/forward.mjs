// HogWatch hook: forwards one Claude Code hook payload to the local HogWatch server.
// Registered as an async command hook. Never prints, always exits 0, and gives up
// after one second, so a stopped, slow or hung server cannot affect the session.
const port = process.env.HOGWATCH_PORT || 4711;

try {
  let body = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) body += chunk;

  await fetch(`http://127.0.0.1:${port}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(1000),
  });
} catch {
  // Swallow everything: unreachable, refused, timed out, bad port.
}
process.exit(0);
