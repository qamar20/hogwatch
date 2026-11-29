# Security

## Reporting a problem

Please report security problems privately through GitHub: **Security → Report a vulnerability** on this repository. Please don't open a public issue. You'll get a reply within a week.

## What HogWatch does on your machine

- **Settings:** `hogwatch install` edits `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`). It backs the file up first, writes atomically, keeps the file's permissions, and adds or removes only hook entries whose command ends with `# hogwatch`. `hogwatch uninstall` removes them again.
- **Hooks:** each registered hook runs `node hook/forward.mjs` asynchronously. It sends the event to `127.0.0.1` only, prints nothing, always exits 0 and gives up after one second.
- **Network:** the server listens on `127.0.0.1` only (default port 4711). It rejects requests whose `Host` isn't the server itself and browser requests from other origins, so other web pages can't read it or post to it. HogWatch makes no outbound network requests.
- **Data at rest:** every event is appended to `~/.hogwatch/events.jsonl` (folder mode 700, file mode 600). Events can contain your prompts, tool inputs (including commands and file contents) and agent replies. Delete the folder at any time; set `HOGWATCH_HOME` to put it elsewhere.
- **The browser** receives the same event data, including tool inputs, from the local server.

Anything that could let a web page, another user on the machine, or a remote host read this data, or let HogWatch change Claude Code's behaviour, is in scope.
