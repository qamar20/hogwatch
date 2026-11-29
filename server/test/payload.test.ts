import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  foremanId,
  inputSummary,
  isDispatchTool,
  parseTaskNotification,
  truncateStrings,
} from '../src/payload';

const fixtureLines = readFileSync(new URL('../../fixtures/probe-session.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n');
const fixturePrompt40 = JSON.parse(fixtureLines[40]).payload.prompt as string;

describe('inputSummary', () => {
  test('picks the meaningful field per tool', () => {
    expect(inputSummary('Bash', { command: 'cat probe/out/does-not-exist.txt', description: 'x' })).toBe(
      'cat probe/out/does-not-exist.txt',
    );
    expect(inputSummary('Read', { file_path: '~/dev/hogwatch/probe/out/also-missing.txt' })).toBe(
      '~/dev/hogwatch/probe/out/also-missing.txt',
    );
    expect(inputSummary('Agent', { description: 'Summarize docs directory', prompt: 'p' })).toBe(
      'Summarize docs directory',
    );
    expect(inputSummary('ToolSearch', { query: 'task todo list', max_results: 5 })).toBe('task todo list');
    expect(inputSummary('Grep', { pattern: 'foo', path: '.' })).toBe('foo');
  });

  test('falls back to the first string value, or empty', () => {
    expect(inputSummary('Mystery', { n: 1, s: 'hello' })).toBe('hello');
    expect(inputSummary('Bash', null)).toBe('');
    expect(inputSummary('Mystery', { n: 1 })).toBe('');
  });

  test('caps the summary at 120 characters', () => {
    expect(inputSummary('Bash', { command: 'x'.repeat(300) })).toHaveLength(120);
  });
});

test('isDispatchTool accepts Agent and the older Task name', () => {
  expect(isDispatchTool('Agent')).toBe(true);
  expect(isDispatchTool('Task')).toBe(true);
  expect(isDispatchTool('Bash')).toBe(false);
  expect(isDispatchTool(undefined)).toBe(false);
});

test('foremanId prefixes the session id', () => {
  expect(foremanId('s1')).toBe('main:s1');
});

test('truncateStrings cuts long strings at any depth without mutating', () => {
  const input = { a: ['y'.repeat(10)], n: 3, ok: 'abc' };
  expect(truncateStrings(input, 4)).toEqual({ a: ['yyyy…'], n: 3, ok: 'abc' });
  expect(input.a[0]).toBe('y'.repeat(10));
});

describe('parseTaskNotification', () => {
  test('reads the real notification from the recording', () => {
    expect(parseTaskNotification(fixturePrompt40)).toEqual({
      taskId: 'afa9c6041c2351fc9',
      toolUseId: 'toolu_01FNWS4eYt2Zm5aKcZ7tSES9',
      status: 'completed',
    });
  });

  test('returns null for ordinary prompts and notifications without a task id', () => {
    expect(parseTaskNotification('hello')).toBeNull();
    expect(parseTaskNotification(42)).toBeNull();
    expect(parseTaskNotification('<task-notification>\n<status>completed</status>')).toBeNull();
  });
});
