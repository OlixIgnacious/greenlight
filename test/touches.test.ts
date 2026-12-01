import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { evaluate } from '../src/domain/evaluate';
import { applyOwnTouches, nextTouch } from '../src/domain/touches';
import { bundle, daysAgo, item, NOW } from './fixtures';

describe('Greenlight’s own writes do not hide stale items (E2E finding)', () => {
  const touchedAt = daysAgo(0.01); // ~15 minutes ago
  const stale = item('GL-30', { statusCategory: 'inprogress', updatedAt: daysAgo(0.009) }); // Jira bumped "updated" right after our comment

  it('uses the pre-touch "updated" time when the latest update is Greenlight’s own', () => {
    const [adjusted] = applyOwnTouches([stale], { 'GL-30': { before: daysAgo(40), at: touchedAt } });
    expect(adjusted!.updatedAt).toBe(daysAgo(40));
    const result = evaluate(bundle({ workItems: [adjusted!] }), DEFAULT_CONFIG, NOW);
    expect(result.gaps.map((g) => g.id)).toContain('G6:GL-30');
  });

  it('lets real activity after the touch win', () => {
    const active = item('GL-30', { statusCategory: 'inprogress', updatedAt: daysAgo(0) }); // edited well after our comment
    const [adjusted] = applyOwnTouches([active], { 'GL-30': { before: daysAgo(40), at: daysAgo(1) } });
    expect(adjusted!.updatedAt).toBe(daysAgo(0));
  });

  it('keeps the original "before" across chained writes (comment, then fix-ticket link)', () => {
    const first = nextTouch(undefined, daysAgo(40), daysAgo(0.02));
    const second = nextTouch(first, daysAgo(0.0199), daysAgo(0.01)); // "updated" is our first write
    expect(second).toEqual({ before: daysAgo(40), at: daysAgo(0.01) });
    const realEdit = nextTouch(first, daysAgo(0.005), daysAgo(0)); // someone edited ~21 min after our write: real activity
    expect(realEdit.before).toBe(daysAgo(0.005));
    const later = nextTouch({ before: daysAgo(40), at: daysAgo(5) }, daysAgo(1), NOW); // real edit long after the touch
    expect(later.before).toBe(daysAgo(1));
  });
});
