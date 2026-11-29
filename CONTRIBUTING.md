# Contributing to HogWatch

Thanks for helping. Bug reports, recordings of hook behaviour, and small focused pull requests are all welcome.

## Setup

```bash
git clone https://github.com/qamar20/hogwatch.git
cd hogwatch
npm install
npm link        # optional: puts `hogwatch` on your PATH
```

You need Node 22.12 or later to run the tests (HogWatch itself runs on Node 20 or later).

## Checks

Run all three before opening a pull request; CI runs them on macOS and Ubuntu:

```bash
npm run typecheck
npm test          # node:test for probe/ and hook/, Vitest for server/ and client/
npm run build
```

To look at the UI without a live Claude Code session:

```bash
hogwatch demo     # or: npm run demo
```

## How the code is organised

See [`docs/architecture.md`](docs/architecture.md). In short:

- `hook/forward.mjs`: the hook Claude Code runs. Keep it dependency-free, silent, and always exiting 0.
- `server/src`: ingest, raw log, the pure reducer, WebSocket and HTTP, the CLI and the installer.
- `client/src`: React panels and the three.js town. Logic lives in pure modules under `state/` and `town/` with unit tests; components stay thin.

## Guidelines

- **Never let HogWatch affect Claude Code.** Hooks stay `async`, print nothing and give up after one second. Nothing may return a hook decision.
- **Never change a user's settings without being asked.** Installer changes keep the backup, touch only `# hogwatch` entries, and stay idempotent.
- **Local only.** The server binds to 127.0.0.1 and makes no outbound requests.
- **Write a failing test first** for bug fixes and new behaviour. The reducer, view models and installer are all pure and quick to test.
- Show only what the hooks report: no invented activity, no fake progress.
- Keep pull requests small and describe how you checked them.

## Recording hook behaviour

If your Claude Code version behaves differently, or you hit an event HogWatch hasn't seen (TaskCreated, TaskCompleted, or a failed worker), a recording is the most useful thing you can send. `probe/SESSION.md` walks through recording one session and scrubbing it. **Only ever share the scrubbed file**, and read it before sharing: the scrubber removes home paths, your username and common secret patterns, but it can't know everything that's private to you.
