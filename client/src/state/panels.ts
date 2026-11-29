// Which side panels share the window with the town.

/** Below this width the feed and the roster take turns (matches styles.css). */
export const NARROW_QUERY = '(max-width: 1099px)';

/** The roster shows unless a narrow window has the feed open instead. */
export function rosterShown(opts: { narrow: boolean; feedOpen: boolean }): boolean {
  return !(opts.narrow && opts.feedOpen);
}

/** The feed shows while open; in narrow windows it then takes the roster's turn. */
export function feedShown(opts: { narrow: boolean; feedOpen: boolean }): boolean {
  return opts.feedOpen;
}
