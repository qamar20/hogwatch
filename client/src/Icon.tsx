import { glyphPaths, type Glyph } from './icons';

export function Icon({ glyph, className }: { glyph: Glyph; className?: string }) {
  return (
    <svg
      className={`ico${className ? ` ${className}` : ''}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: glyphPaths[glyph] }}
    />
  );
}
