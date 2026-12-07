// One agent's card in the roster: header; by default its status, assignment, latest 3 tool
// calls and subagents (from the wire); in full, today's inspector detail (fetched).
import { forwardRef, useEffect, useRef, useState } from 'react';
import type { RecentCall, WireAgent, WireSession } from '../../server/src/types';
import { Icon } from './Icon';
import { toolGlyph } from './icons';
import { detailKey, fetchAgentDetail, type DetailResult } from './state/detail';
import { formatDuration, inspectorView } from './state/inspector';
import { sessionProgress } from './state/progress';
import type { RosterCard } from './state/roster';
import { formatElapsed, tagContent } from './town/tags';

const OUTCOME_TEXT = { ok: 'ok', failed: 'failed', denied: 'denied', running: 'running' } as const;

interface Props {
  session: WireSession;
  card: RosterCard;
  now: number;
  selected: boolean;
  focus: 'report' | null;
  running: number;
  onSelect(agentId: string, focus?: 'report'): void;
  onToggle(agentId: string): void;
  onShowAll(agentId: string): void;
}

const agentOf = (s: WireSession, id: string): WireAgent | undefined => (s.foreman.id === id ? s.foreman : s.workers.find((w) => w.id === id));

function CallRow({ call }: { call: RecentCall }) {
  const outcome = call.outcome ?? 'running';
  return (
    <li>
      <Icon glyph={toolGlyph(call.name)} className={outcome === 'running' ? 'on' : ''} />
      <div>
        <b>{call.name}</b>
        <code>{call.inputSummary}</code>
      </div>
      <span className={`chip outcome-${outcome}`}>
        {call.outcome === 'ok' && call.durationMs !== undefined ? formatDuration(call.durationMs) : OUTCOME_TEXT[outcome]}
      </span>
    </li>
  );
}

/** The fetched, full detail: every tool call, files touched and the report. */
function FullDetail({ session, agent, focus, onSelect }: { session: WireSession; agent: WireAgent; focus: 'report' | null; onSelect(id: string): void }) {
  const [loaded, setLoaded] = useState<{ agentId: string; result: DetailResult } | null>(null);
  const reportRef = useRef<HTMLElement>(null);
  const scrolledFor = useRef<string | null>(null);
  const key = detailKey(agent);

  // Refetch when the agent's detail changes; a response for an older request is dropped.
  useEffect(() => {
    const controller = new AbortController();
    const id = agent.id;
    fetchAgentDetail(id, { signal: controller.signal }).then(
      (result) => setLoaded({ agentId: id, result }),
      () => {},
    );
    return () => controller.abort();
  }, [agent.id, key]);

  const result = loaded?.agentId === agent.id ? loaded.result : null;
  const detail = result?.state === 'ok' ? result.agent : null;
  const hasReport = Boolean(detail?.finalReport);
  useEffect(() => {
    if (focus !== 'report') {
      scrolledFor.current = null;
      return;
    }
    if (!hasReport || scrolledFor.current === agent.id) return;
    reportRef.current?.scrollIntoView({ block: 'start' });
    scrolledFor.current = agent.id;
  }, [focus, agent.id, hasReport]);

  const v = inspectorView(agent, session, detail, Date.now());
  return (
    <div className="full">
      {v.launchedBy && (
        <p className="launched">
          Launched by{' '}
          <button type="button" className="link" onClick={() => onSelect(v.launchedBy!.id)}>
            {v.launchedBy.name}
          </button>
        </p>
      )}
      {!result && <p className="note">Loading details…</p>}
      {result && result.state !== 'ok' && <p className="note">Details unavailable</p>}
      {detail && (
        <>
          <h4>Tools ({v.tools.length + v.hiddenTools})</h4>
          {v.hiddenTools > 0 && <p className="note">{v.hiddenTools} earlier calls not shown</p>}
          {v.tools.length > 0 ? (
            <ol className="hist">
              {v.tools.map((t) => (
                <li key={t.key}>
                  <Icon glyph={toolGlyph(t.name)} />
                  <div>
                    <b>{t.name}</b>
                    <code className="wrap">{t.summary}</code>
                  </div>
                  <span className={`chip outcome-${t.outcome}`}>{t.duration ?? OUTCOME_TEXT[t.outcome]}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="note">No tool calls yet</p>
          )}
          {v.files.length > 0 && (
            <>
              <h4>Files touched</h4>
              <ul className="files">
                {v.files.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
          {v.report && (
            <section ref={reportRef} className="report-section">
              <h4>{v.report.heading}</h4>
              <pre className="report">{v.report.text}</pre>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export const AgentCard = forwardRef<HTMLElement, Props>(function AgentCard(
  { session, card, now, selected, focus, running, onSelect, onToggle, onShowAll },
  ref,
) {
  const agent = agentOf(session, card.id);
  if (!agent) return null;
  const foreman = agent.kind === 'foreman';
  const tag = tagContent(agent, now, running);
  const waiting = agent.status === 'waiting';
  const district = session.buildings.find((b) => b.agentId === agent.id)?.district ?? agent.type;
  const subtitle = foreman
    ? 'main agent · in charge'
    : [district, card.parentName ? `under ${card.parentName}` : agent.assignment].filter(Boolean).join(' · ');
  const open = card.level !== 'collapsed';
  const progress = foreman ? sessionProgress(session) : undefined;
  const waitedFor = formatElapsed(Math.max(0, now - agent.statusSince));

  return (
    <section
      ref={ref}
      className={`acard tone-${tag.tone}${foreman ? ' boss' : ''}${selected ? ' selected' : ''} level-${card.level}`}
      aria-label={foreman ? 'Foreman' : agent.name}
    >
      <button type="button" className="ah" aria-expanded={open} onClick={() => onToggle(agent.id)}>
        {foreman ? (
          <span className="badge">
            <Icon glyph="clipboard" />
          </span>
        ) : (
          <span className="dot" aria-hidden="true" />
        )}
        <span className="who">
          <b>{foreman ? 'Foreman' : agent.name}</b>
          <small>{subtitle}</small>
        </span>
        <Icon glyph="chevron" className={`tog${open ? ' up' : ''}`} />
      </button>

      {waiting && (
        <div className={`ask${agent.permissionCheck ? ' check' : ''}${open ? '' : ' slim'}`}>
          <Icon glyph={toolGlyph(agent.waitingFor)} />
          <div>
            <b>{agent.permissionCheck ? 'Checking permission' : open ? 'Waiting for your permission' : 'Needs permission'}</b>
            {open && (
              <small>
                {agent.waitingFor ?? 'A tool'} ·{' '}
                {agent.permissionCheck ? 'auto mode, may be asking in your terminal' : 'answer in your terminal'}
              </small>
            )}
          </div>
          <span className="t">{waitedFor}</span>
        </div>
      )}
      {agent.status === 'failed' && <p className="failed-line">{tag.activity}</p>}

      {open && (
        <>
          {foreman ? (
            <>
              <div className="kv">
                <span>Current focus</span>
                <p>{tag.activity}</p>
              </div>
              {agent.recentCalls.length > 0 && (
                <div className="kv">
                  <span>Active tools</span>
                  <div className="tl">
                    {agent.recentCalls.map((c, i) => (
                      <Icon key={i} glyph={toolGlyph(c.name)} className={i === agent.recentCalls.length - 1 ? 'on' : ''} />
                    ))}
                  </div>
                </div>
              )}
              {progress && (
                <div className="built">
                  <span className="track">
                    <span style={{ width: progress.total ? `${(100 * progress.built) / progress.total}%` : '0%' }} />
                  </span>
                  <b>
                    {progress.built} of {progress.total} built
                  </b>
                </div>
              )}
            </>
          ) : (
            agent.assignment && (
              <div className="kv">
                <span>Assignment</span>
                <p>{agent.assignment}</p>
              </div>
            )
          )}
          {card.level === 'default' && !foreman && agent.recentCalls.length > 0 && (
            <>
              <div className="kv">
                <span>Latest tools</span>
              </div>
              <ol className="hist">
                {agent.recentCalls.map((c, i) => (
                  <CallRow key={i} call={c} />
                ))}
              </ol>
            </>
          )}
          {card.subagents.length > 0 && (
            <div className="sub">
              <span>Subagents</span>
              {card.subagents.map((id) => {
                const s = agentOf(session, id);
                if (!s) return null;
                return (
                  <button type="button" key={id} className={`subrow tone-${tagContent(s, now).tone}`} onClick={() => onSelect(id)}>
                    <span className="dot" aria-hidden="true" />
                    {s.name}
                    {s.assignment ? ` · ${s.assignment}` : ''}
                    <span className="chip">{tagContent(s, now).activity}</span>
                  </button>
                );
              })}
            </div>
          )}
          {card.level === 'full' ? (
            <FullDetail session={session} agent={agent} focus={focus} onSelect={onSelect} />
          ) : (
            <button type="button" className="more link" onClick={() => onShowAll(agent.id)}>
              Show all tools, files and report
            </button>
          )}
        </>
      )}
    </section>
  );
});
