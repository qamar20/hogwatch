// Our own tool glyphs: 24×24 strokes in the text colour. No product logos.

export type Glyph =
  | 'terminal' | 'page' | 'pencil' | 'magnifier' | 'globe' | 'robot' | 'spark' | 'checklist'
  | 'plug' | 'wrench' | 'clipboard' | 'dots' | 'alert' | 'sun' | 'moon' | 'chevron';

const PATHS: Record<Glyph, string> = {
  terminal: '<path d="M4 6l5 5-5 5M11 17h8"/>',
  page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  magnifier: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
  robot: '<rect x="6" y="8" width="12" height="10" rx="3"/><path d="M12 4v4M9.5 13h.01M14.5 13h.01"/>',
  spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
  checklist: '<path d="M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  wrench: '<path d="M15 5a4 4 0 0 0-5 5L4 16l4 4 6-6a4 4 0 0 0 5-5l-3 3-3-3z"/>',
  clipboard: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2M9 11h6M9 15h4"/>',
  dots: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
};

const BY_TOOL: Record<string, Glyph> = {
  Bash: 'terminal',
  Read: 'page',
  NotebookRead: 'page',
  Edit: 'pencil',
  MultiEdit: 'pencil',
  Write: 'pencil',
  NotebookEdit: 'pencil',
  Grep: 'magnifier',
  Glob: 'magnifier',
  ToolSearch: 'magnifier',
  WebFetch: 'globe',
  WebSearch: 'globe',
  Agent: 'robot',
  Task: 'robot',
  Skill: 'spark',
  TodoWrite: 'checklist',
  TaskCreate: 'checklist',
  TaskUpdate: 'checklist',
};

/** The glyph for a tool name; `undefined` (no tool, e.g. thinking) gives three dots. */
export function toolGlyph(tool: string | undefined): Glyph {
  if (tool === undefined) return 'dots';
  if (BY_TOOL[tool]) return BY_TOOL[tool];
  if (tool.startsWith('mcp__')) return 'plug';
  return 'wrench';
}

/** Fixed SVG markup for a glyph (safe to put in innerHTML: no user text inside). */
export function iconSvg(glyph: Glyph, cls = ''): string {
  return `<svg class="ico${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[glyph]}</svg>`;
}

export const glyphPaths = PATHS;
