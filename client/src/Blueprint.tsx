import type { WireSession } from '../../server/src/types';
import { blueprintView } from './state/blueprint';

export function Blueprint({ session }: { session: WireSession }) {
  const v = blueprintView(session);
  if (!v) return null;
  return (
    <section className="acard blueprint" aria-label="Blueprint">
      <div className="ah static">
        <span className="who">
          <b>Blueprint</b>
          <small>
            {v.done} of {v.total} tasks done
          </small>
        </span>
      </div>
      <ul>
        {v.items.map((t) => (
          <li key={t.id} className={t.done ? 'done' : undefined}>
            <span aria-hidden="true">{t.done ? '☑' : '☐'}</span> {t.subject}
          </li>
        ))}
      </ul>
    </section>
  );
}
