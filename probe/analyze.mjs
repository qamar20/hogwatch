// Answers open questions about hook payloads (see docs/architecture.md) from a probe recording.
// Usage: node probe/analyze.mjs <file.jsonl>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// 'Task' is the older name of the subagent tool; recognise both.
const DISPATCH_TOOLS = new Set(['Agent', 'Task']);
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure']);

const bump = (obj, key) => (obj[key] = (obj[key] ?? 0) + 1);

export function analyze(records) {
  const findings = {
    total: records.length,
    rawLines: 0,
    eventCounts: {},
    fieldsByEvent: {},
    agents: [],
    toolEventsWithAgentId: 0,
    dispatches: [],
    phantomStops: 0,
    toolFailures: [],
    notificationTypes: {},
    permissionRequests: 0,
  };

  const fields = new Map(); // event -> Set of keys
  const startIndex = new Map(); // agentId -> line index of its SubagentStart
  const toolEventsByAgent = new Map();
  const dispatches = new Map(); // toolUseId -> { dispatch, preIndex }
  const stoppedIds = [];
  const failures = new Map();

  records.forEach((record, index) => {
    const p = record?.payload;
    if (!p || typeof p !== 'object') {
      findings.rawLines += 1;
      return;
    }
    const event = p.hook_event_name ?? '(none)';
    bump(findings.eventCounts, event);
    if (!fields.has(event)) fields.set(event, new Set());
    for (const key of Object.keys(p)) fields.get(event).add(key);

    if (TOOL_EVENTS.has(event) && p.agent_id) {
      findings.toolEventsWithAgentId += 1;
      toolEventsByAgent.set(p.agent_id, (toolEventsByAgent.get(p.agent_id) ?? 0) + 1);
    }

    switch (event) {
      case 'SubagentStart':
        if (!startIndex.has(p.agent_id)) {
          startIndex.set(p.agent_id, index);
          findings.agents.push({ agentId: p.agent_id, agentType: p.agent_type ?? '', toolEvents: 0 });
        }
        break;
      case 'SubagentStop':
        stoppedIds.push(p.agent_id);
        break;
      case 'PreToolUse':
        if (DISPATCH_TOOLS.has(p.tool_name) && p.tool_use_id && !dispatches.has(p.tool_use_id)) {
          const input = p.tool_input && typeof p.tool_input === 'object' ? p.tool_input : {};
          dispatches.set(p.tool_use_id, {
            preIndex: index,
            dispatch: {
              toolUseId: p.tool_use_id,
              subagentType: input.subagent_type ?? null,
              inputKeys: Object.keys(input).sort(),
              agentId: null,
              startSeen: false,
              order: 'unknown',
              dispatchedBy: p.agent_id ?? null,
            },
          });
        }
        break;
      case 'PostToolUse':
        if (DISPATCH_TOOLS.has(p.tool_name) && dispatches.has(p.tool_use_id)) {
          dispatches.get(p.tool_use_id).dispatch.agentId = p.tool_response?.agentId ?? null;
        }
        break;
      case 'PostToolUseFailure':
        failures.set(p.tool_name, (failures.get(p.tool_name) ?? 0) + 1);
        break;
      case 'Notification':
        bump(findings.notificationTypes, p.notification_type ?? '(none)');
        break;
      case 'PermissionRequest':
        findings.permissionRequests += 1;
        break;
    }
  });

  for (const agent of findings.agents) agent.toolEvents = toolEventsByAgent.get(agent.agentId) ?? 0;

  for (const { dispatch, preIndex } of dispatches.values()) {
    if (dispatch.agentId && startIndex.has(dispatch.agentId)) {
      dispatch.startSeen = true;
      dispatch.order = preIndex < startIndex.get(dispatch.agentId) ? 'pre-first' : 'start-first';
    }
    findings.dispatches.push(dispatch);
  }

  findings.phantomStops = stoppedIds.filter((id) => !startIndex.has(id)).length;
  findings.toolFailures = [...failures]
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => String(a.tool).localeCompare(String(b.tool)));
  for (const [event, keys] of fields) findings.fieldsByEvent[event] = [...keys].sort();

  return findings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node probe/analyze.mjs <file.jsonl>');
    process.exit(2);
  }
  const records = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { raw: line };
      }
    });
  console.log(JSON.stringify(analyze(records), null, 2));
}
