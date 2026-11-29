# Architecture

HogWatch has three parts: a hook that forwards events, a local server that folds them into state, and a browser client that draws the state as a town.

```
Claude Code session ──hook──► hook/forward.mjs ──POST /events──► server (127.0.0.1:4711)
                                                                   │
                                     ~/.hogwatch/events.jsonl ◄── raw log
                                                                   │
                                                            reducer (pure)
                                                                   │
                                     browser ◄──WebSocket (snapshot + session updates)
                                             ◄──GET /api/agents/:id (full detail)
```

## Hook: `hook/forward.mjs`

`hogwatch install` registers this script for 15 events in `~/.claude/settings.json`, as `async: true` command hooks marked with a trailing `# hogwatch` comment:

SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied, Notification, SubagentStart, SubagentStop, TaskCreated, TaskCompleted, Stop, StopFailure.

The tool events get `matcher: "*"`. The script reads the payload from stdin, POSTs it to `http://127.0.0.1:${HOGWATCH_PORT || 4711}/events`, never prints, always exits 0 and gives up after one second. The install logic is in `server/src/install.ts`: a pure transform (`addHooks`, `removeHooks`, `hasHooks`) plus a file layer that backs up, writes atomically and follows symlinks.

## Server: `server/src`

| File | Role |
|---|---|
| `server.ts` | HTTP + WebSocket on 127.0.0.1 only. Checks `Host` and `Origin`. `POST /events`, `GET /api/agents/:id`, static client. Pushes debounced session updates. |
| `eventLog.ts` | Appends every received payload to `~/.hogwatch/events.jsonl` (folder 700, file 600; `HOGWATCH_HOME` overrides). At 50 MB it rotates to `events.1.jsonl`, keeping one old file. |
| `reducer.ts`, `workers.ts` | Pure fold from hook events to `EngineState`: sessions, the foreman (main agent), workers (subagents), tool history, feed, tasks. |
| `payload.ts` | Reads hook payloads: input summaries, dispatch tools, `<task-notification>` parsing, truncation. |
| `wire.ts` | The light `WireSession` / `WireAgent` shape sent over the WebSocket. |
| `replay.ts`, `cli.ts` | `hogwatch replay` and `demo` (re-send a recording), `start`, `serve`, `install`, `uninstall`. |

State lives in memory. On start the server rebuilds it by folding the saved log (`events.1.jsonl`, then `events.jsonl`, skipping unreadable lines), so a restart mid-session keeps its agents. Histories and the feed are capped at 500 entries per agent / session.

## Client: `client/src`

React for panels, three.js for the town (orthographic isometric camera, geometry built from primitives, CSS2D labels).

- `state/`: the store, the WebSocket connection, and pure view models (`feed`, `roster`, `inspector`, `detail`, `blueprint`, `progress`, `panels`, `mood`), each unit-tested. The feed folds back-to-back identical permission requests into one line with a count.
- `town/`: layout (districts per agent type, append-only lots spiralling around the foreman's HQ), roads with Dijkstra routing between lots, building and worker layers updated in place, worker motion as a pure function of start/end time and now, label cards, and the two moods (`moods.ts`, `atmosphere.ts`: lighting, shadows, night bloom).
- Rendering is on demand: frames run only while something rises, walks or animates (cranes, smoke, night paths, at most 30 fps), and stop when the session has ended or been quiet for 5 minutes.
- `Roster.tsx` / `AgentCard.tsx`: the agents panel. A card opened to full detail fetches `GET /api/agents/:id` again whenever the agent's status, tool count, files or report change, and drops stale responses.

## Hook facts the reducer relies on

Observed on Claude Code 2.1.330 (macOS). The scrubbed recording is `fixtures/probe-session.jsonl`, and `probe/` can record a new one (see `probe/SESSION.md`).

- Tool hooks and PermissionRequest inside a subagent carry that subagent's `agent_id` and `agent_type`.
- Every `Agent` launch is asynchronous. Its PostToolUse returns at once with `tool_response.agentId`; that is the only link between a dispatch and the worker it starts. The work ends with the worker's SubagentStop, followed by a `<task-notification>` prompt to whoever launched it.
- Events can arrive in a different order than they were emitted (one forwarder process per event), so the linking rules don't depend on order.
- Workers can launch their own subagents. A worker that waits for its subagent stops, starts again with the same `agent_id`, then stops for good.
- **Phantom stops:** internal calls fire SubagentStop with an empty `agent_type` and an id that never had a SubagentStart. Workers are therefore created only on SubagentStart, and a stop for an unknown id is ignored.
- The main agent fires Stop at the end of every turn, while workers may still be running.
- PermissionRequest has no `tool_use_id`. Notification (`permission_prompt`) fired only for the main agent.

Still unobserved: TaskCreated / TaskCompleted payloads, and `<task-notification>` statuses other than `completed`. If you record either, please share the scrubbed file in an issue.
