# Changelog

## Unreleased

- In auto mode, a permission request that is still unresolved after 6 seconds shows as an amber "Permission check" instead of the red "Needs permission" alert, and doesn't count as "need you". Claude Code may be asking you, or still deciding on its own; its events don't say which. Requests it settles sooner no longer show at all. Other permission modes keep the red alert.
- The session picker shows each session's start date as well as its time.

## 0.1.0 (2026-11-29)

First public release.

- Live 3D isometric town of a Claude Code session: the foreman (main agent) in a workshop, one robot worker per subagent, and a building per piece of dispatched work, rising from scaffold and crane, grouped into districts by agent type with roads, lamps, trees and signposts.
- Day and night shift, following local time (07:00 to 19:00 is day), with a Day / Night / Auto switch.
- Cards above each agent that follow its tool calls, turning red with a timer when an agent waits for permission.
- Agents panel: the foreman and busy workers with assignment and latest tools; any card opens to full detail (tool history, files touched, final report). A waiting agent is listed under "need you".
- Activity feed, with repeated permission requests folded into one line, and a blueprint card for the session's task list.
- Restarting HogWatch rebuilds sessions from its event log, so a session already running keeps its agents.
- `hogwatch install` / `uninstall` (backed-up, idempotent edits to `~/.claude/settings.json`), `start`, `demo`, `replay`.
- Tested with Claude Code 2.1.330 on macOS.
