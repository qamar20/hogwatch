import { expect, test } from 'vitest';
import { iconSvg, toolGlyph } from '../src/icons';

test('toolGlyph maps every tool family in the spec', () => {
  const cases: Record<string, string> = {
    Bash: 'terminal', Read: 'page', NotebookRead: 'page',
    Edit: 'pencil', MultiEdit: 'pencil', Write: 'pencil', NotebookEdit: 'pencil',
    Grep: 'magnifier', Glob: 'magnifier', ToolSearch: 'magnifier',
    WebFetch: 'globe', WebSearch: 'globe', Agent: 'robot', Task: 'robot', Skill: 'spark',
    TodoWrite: 'checklist', TaskCreate: 'checklist', TaskUpdate: 'checklist',
    mcp__github__create_issue: 'plug', SomethingNew: 'wrench',
  };
  for (const [tool, glyph] of Object.entries(cases)) expect(toolGlyph(tool), tool).toBe(glyph);
  expect(toolGlyph(undefined)).toBe('dots');
});

test('iconSvg is fixed SVG markup that follows the text colour', () => {
  const svg = iconSvg('terminal', 'on');
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg).toContain('stroke="currentColor"');
  expect(svg).toContain('class="ico on"');
  expect(svg).not.toContain('<script');
});
