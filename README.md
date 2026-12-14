<div align="center">

# HogWatch

**Watch your Claude Code agents and subagents at work, live, as a little town.**

[![CI](https://github.com/qamar20/hogwatch/actions/workflows/ci.yml/badge.svg)](https://github.com/qamar20/hogwatch/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%E2%89%A520-339933)
![Claude Code](https://img.shields.io/badge/Claude%20Code-2.1.330-6c5ce7)

<img src="docs/images/town-night.jpg" alt="HogWatch at night: a town of 51 agents across two districts, the foreman waiting for one worker, the activity feed and the agents panel" width="900">

</div>

When Claude Code fans out to subagents, the work disappears into a spinner. HogWatch turns a running session into a small isometric town:
- the **main agent** is the foreman, in a workshop with a smoking chimney;
- every **subagent** is a robot worker in a hard hat that walks the roads to its own lot;
- each piece of dispatched work is a **building**, which rises from scaffold and crane to finished as the worker completes it.

Everything stays on your machine.

<p align="center"><img src="docs/images/hero.gif" alt="A town filling in as Claude Code subagents join, work, ask for permission and finish" width="720"></p>

## Quick start

You need **macOS**, **Node 20+** and **Claude Code**.

```bash
git clone https://github.com/qamar20/hogwatch.git
cd hogwatch
npm install
npm link            # makes `hogwatch` a command in any terminal
hogwatch install    # registers the hook in ~/.claude/settings.json (with a backup)
hogwatch start      # builds the page, serves http://127.0.0.1:4711 and opens it
```

Then **start or restart a Claude Code session** in any project, since Claude Code reads hooks only when a session starts. It appears in HogWatch within about a second.

To see the most, ask for parallel work, for example: *"use three Explore subagents in parallel to summarise three folders of this repo"*.

### Try it without Claude Code

```bash
hogwatch demo
```

This replays a real recorded session as a fresh town: three parallel Explore workers, plus a general-purpose worker that launches its own subagent. It includes permission prompts and two failed tool calls.

## What you see

| | |
|---|---|
| <img src="docs/images/town.png" alt="Finished town by day: districts, buildings, the foreman's workshop, the activity feed and the agents panel" width="420"> | **Town, feed and agents.** One district per agent type, with a signpost counting finished buildings. On the left, the feed lists who joined, finished, failed or is waiting; repeated permission requests fold into one line with a count. On the right, the agents panel shows the foreman and every worker that is busy, with its assignment and latest tools. |
| <img src="docs/images/waiting.png" alt="Two workers with red Needs permission cards and the foreman with an amber Permission check card" width="420"> | **Live cards.** Each agent's card above its robot follows its tool calls as they happen. A **red card with a timer** means that agent is waiting for your permission, and the agents panel lists it under "need you", so you can spot it from across the room. In auto mode, a request Claude Code hasn't settled within a few seconds shows as an **amber "Permission check"**: it may be asking you in the terminal or still deciding on its own, so it isn't counted under "need you". |
| <img src="docs/images/agent-card.png" alt="An agent card opened to full detail: assignment, tool calls, final report" width="420"> | **Full detail.** Click any robot, building, card or feed line to open that agent's card: its assignment, status and time, every tool call with its result and duration, the files it touched, and its final report. "Read the report" in the feed opens it directly. |
| <img src="docs/images/night.png" alt="The same town at night: lit windows, street lamps and glowing paths to working agents" width="420"> | **Day and night shift.** The town follows your local time: day from 07:00, night from 19:00, with lit windows, street lamps and glowing paths from the foreman to each working agent. The switch at the top right picks Day, Night or Auto. |

A **blueprint** card shows the session's task list when there is one, and the picker at the top left switches between sessions. Restarting HogWatch keeps what it has seen: it rebuilds sessions from its log.

## How it works

```
Claude Code session (any project)
        │  async hooks, one POST per event
        ▼
HogWatch server  127.0.0.1:4711
   ingest ──► raw event log (~/.hogwatch)
      │
      ▼
   reducer (pure) ──► session state
      │
      ▼
   WebSocket ──► browser: three.js town + React panels
```

`hogwatch install` registers a tiny forwarder (`hook/forward.mjs`) for 15 Claude Code hook events. The server folds the events into agents, tool calls and reports, and the browser draws them. See [`docs/architecture.md`](docs/architecture.md) for the details, including the hook behaviour HogWatch relies on.

## Safety and privacy

HogWatch is built to be safe to leave installed.

- **It never affects Claude Code.** The hooks run asynchronously, print nothing, always exit 0 and give up after one second. When HogWatch isn't running, nothing changes for Claude Code.
- **It only touches its own settings.**
  - `hogwatch install` backs up `settings.json` first (`settings.json.hogwatch-backup-<date>-<time>`, beside it) and writes atomically.
  - It adds or removes only hook entries whose command ends with `# hogwatch`. Your own hooks and settings are kept, though the file is rewritten with 2-space indentation.
  - Running it twice changes nothing.
  - It refuses to edit a file that isn't valid JSON, or that is a symlink to a missing file.
- **It's local only.** The server listens on `127.0.0.1`, rejects requests from other web pages, and makes no outbound requests.
- **It keeps a raw log.** Every event is appended to `~/.hogwatch/events.jsonl` (readable only by you). Events can include your prompts, tool inputs such as commands and file contents, and agent replies. Delete the folder whenever you like, or set `HOGWATCH_HOME` to keep it elsewhere.

See [SECURITY.md](SECURITY.md) to report a problem privately.

## Commands

| Command | What it does |
|---|---|
| `hogwatch install` | Register the hook in `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`). |
| `hogwatch uninstall` | Remove HogWatch's hook entries, with a backup. |
| `hogwatch start [--port N] [--no-open]` | Build the page and serve it. |
| `hogwatch demo [--speed N] [--port N]` | Replay the bundled recording as a new session. |
| `hogwatch replay <file> [--speed N]` | Replay a recorded `events.jsonl` into a running HogWatch. |

## Uninstall

```bash
hogwatch uninstall      # removes only HogWatch's hook entries
npm unlink -g hogwatch  # removes the command
rm -rf ~/.hogwatch      # optional: deletes the raw event log
```

## Troubleshooting

- **A session doesn't appear.**
  - Check `hogwatch start` is running and `hogwatch install` said "installed" or "already installed".
  - Then restart the Claude Code session.
- **Sessions started from outside a terminal don't appear.** Hooks need `node` on the PATH that Claude Code sees. Start Claude Code from a terminal where `node --version` works.
- **Port 4711 is in use.** Run `hogwatch start --port 4800`, and export `HOGWATCH_PORT=4800` in the shell you start Claude Code from, so the hook sends to the same port.
- **You moved the folder.** Run `hogwatch install` again; it replaces the old hook path.
- **The output says `Note: "disableAllHooks" is set`.** Claude Code runs no hooks at all while that setting is on.

## FAQ

**Does it slow Claude Code down?**
Not noticeably: in testing, sessions ran the same with and without HogWatch. Hooks run in the background, with a one-second limit.

**Does it send my data anywhere?**
No. Data goes from the hook to `127.0.0.1` and on to your browser. There's no telemetry and no outbound traffic.

**Which Claude Code versions work?**
It was developed and tested on 2.1.330 on macOS. Newer versions should work as long as the hook payloads stay the same. If something looks off, `probe/SESSION.md` explains how to record a session so we can compare.

**Linux? Windows?**
Untested. The server and hook are plain Node, and opening the browser uses `xdg-open` or `start`, so Linux will probably work. Reports are welcome.

**Can I control agents from it?**
No. HogWatch is deliberately watch-only.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). The most useful contributions are **recordings of hook behaviour HogWatch hasn't seen yet**, such as task-list events or a failed worker.

```bash
npm run typecheck && npm test && npm run build
```

## License

[MIT](LICENSE)
