import { describe, expect, it } from 'vitest';
import { pickRelease } from '../src/mcp/match';

const releases = [
  { id: '10104', name: '2.4.0' },
  { id: '10103', name: '2.3.0' },
  { id: '777', name: '10104' }, // a release whose name looks like another release's id
];

describe('pickRelease', () => {
  it('finds a release by name, ignoring case and spaces', () => {
    expect(pickRelease(releases, ' 2.4.0 ')?.id).toBe('10104');
  });

  it('finds a release by its id, as read from a page URL', () => {
    expect(pickRelease(releases, '10103')?.name).toBe('2.3.0');
  });

  it('prefers a name over an id when both match', () => {
    expect(pickRelease(releases, '10104')?.id).toBe('777');
  });

  it('returns nothing for an unknown or empty request', () => {
    expect(pickRelease(releases, '9.9.9')).toBeUndefined();
    expect(pickRelease(releases, '  ')).toBeUndefined();
  });
});
