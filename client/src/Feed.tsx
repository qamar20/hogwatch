import { useLayoutEffect, useRef } from 'react';
import type { WireSession } from '../../server/src/types';
import { Icon } from './Icon';
import { type Glyph, toolGlyph } from './icons';
import { feedLines } from './state/feed';

/** The icon for a feed line: joined robot, finished page, failed alert, waiting the tool's own. */
function lineGlyph(kind: string, text: string): Glyph {
  if (kind === 'joined') return 'robot';
  if (kind === 'finished') return 'page';
  if (kind === 'failed') return 'alert';
  return toolGlyph(/permission(?: check)?: (\S+)/.exec(text)?.[1]);
}

const STICK_PX = 40;

export function Feed({
  session,
  selectedAgentId,
  onSelectAgent,
  onHide,
}: {
  session: WireSession;
  selectedAgentId: string | null;
  onSelectAgent(agentId: string, focus?: 'report'): void;
  onHide(): void;
}) {
  const lines = feedLines(session);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);

  // Follow new lines unless the user has scrolled up to read.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines.at(-1)?.key, lines.at(-1)?.count, session.id]);

  return (
    <aside className="feed panel" aria-label="Activity feed">
      <header>
        <h2>Activity</h2>
        <button type="button" className="quiet" onClick={onHide}>
          Hide feed
        </button>
      </header>
      {lines.length === 0 ? (
        <p className="feed-empty">Nothing has happened yet.</p>
      ) : (
        <ol
          ref={list}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_PX;
          }}
        >
          {lines.map((line) => (
            <li key={line.key}>
              <button
                type="button"
                className={`feed-line kind-${line.kind}${line.agentId === selectedAgentId ? ' selected' : ''}`}
                onClick={() => onSelectAgent(line.agentId)}
              >
                <Icon glyph={lineGlyph(line.kind, line.text)} />
                <span>
                  <span className="who">{line.name}</span> {line.text}
                  {line.count > 1 && <span className="count"> ×{line.count}</span>}
                </span>
              </button>
              {line.hasReport && (
                <button type="button" className="report-link" onClick={() => onSelectAgent(line.agentId, 'report')}>
                  Read the report
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
