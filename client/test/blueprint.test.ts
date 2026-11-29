import { expect, test } from 'vitest';
import type { WireSession } from '../../server/src/types';
import { toWireSession } from '../../server/src/wire';
import { FIXTURE_SESSION, fold, loadFixture } from '../../server/test/helpers';
import { blueprintView } from '../src/state/blueprint';

const fixture = toWireSession(fold(loadFixture()).sessions[FIXTURE_SESSION]);
const withTasks = (tasks: WireSession['tasks']): WireSession => ({ ...fixture, tasks });

test('no tasks means no blueprint', () => {
  expect(blueprintView(fixture)).toBeNull();
});

test('tasks keep their order and count completed ones', () => {
  const view = blueprintView(
    withTasks([
      { id: '1', subject: 'Survey', status: 'completed' },
      { id: '2', subject: 'Write note', status: 'pending' },
    ]),
  );
  expect(view).toEqual({
    items: [
      { id: '1', subject: 'Survey', done: true },
      { id: '2', subject: 'Write note', done: false },
    ],
    done: 1,
    total: 2,
  });
});

test('a task with an empty subject reads "Task <id>"', () => {
  expect(blueprintView(withTasks([{ id: '7', subject: '', status: 'pending' }]))?.items[0].subject).toBe('Task 7');
});
