import { expect, test } from 'vitest';
import { NARROW_QUERY, feedShown, rosterShown } from '../src/state/panels';

test('wide windows show both panels (the feed only while open)', () => {
  expect(rosterShown({ narrow: false, feedOpen: true })).toBe(true);
  expect(feedShown({ narrow: false, feedOpen: true })).toBe(true);
  expect(feedShown({ narrow: false, feedOpen: false })).toBe(false);
});

test('narrow windows show the roster by default and the feed only when opened', () => {
  expect(rosterShown({ narrow: true, feedOpen: false })).toBe(true);
  expect(feedShown({ narrow: true, feedOpen: false })).toBe(false);
  expect(rosterShown({ narrow: true, feedOpen: true })).toBe(false);
  expect(feedShown({ narrow: true, feedOpen: true })).toBe(true);
  expect(NARROW_QUERY).toBe('(max-width: 1099px)');
});
