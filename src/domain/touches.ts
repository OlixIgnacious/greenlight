/**
 * Greenlight's own writes (owner comments, fix-ticket links) bump a Jira
 * issue's "updated" time. Without correction that would hide the very gap it
 * just reported: a stale item (G6) would look fresh after Greenlight
 * commented on it. Found in end-to-end testing.
 *
 * Before writing to an issue, the backend records the issue's previous
 * "updated" time and when Greenlight touched it. When evaluating, an item
 * whose latest update is Greenlight's own (within a short grace period of the
 * touch) is evaluated with its previous "updated" time instead. Any later,
 * real activity wins.
 */
import type { WorkItem } from './types';

export interface OwnTouch {
  /** The issue's "updated" time before Greenlight's first write. */
  before: string;
  /** When Greenlight last wrote to the issue. */
  at: string;
}

/** Updates within this long after Greenlight's write are treated as Greenlight's own. */
export const TOUCH_GRACE_MS = 10 * 60 * 1000;

export function applyOwnTouches<T extends WorkItem>(items: T[], touches: Record<string, OwnTouch> | undefined): T[] {
  if (!touches) return items;
  return items.map((item) => {
    const t = touches[item.key];
    if (!t) return item;
    const updated = Date.parse(item.updatedAt);
    const at = Date.parse(t.at);
    // Only Greenlight touched it since `before`: use the earlier time.
    if (updated >= Date.parse(t.before) && updated <= at + TOUCH_GRACE_MS) return { ...item, updatedAt: t.before };
    return item;
  });
}

/**
 * The touch to store before writing to an issue whose current "updated" time
 * is `currentUpdated`. If Greenlight already touched it and nothing else
 * happened since, the original `before` is kept (so chained writes don't
 * launder staleness).
 */
export function nextTouch(existing: OwnTouch | undefined, currentUpdated: string, now: string): OwnTouch {
  if (existing && Date.parse(currentUpdated) <= Date.parse(existing.at) + TOUCH_GRACE_MS) {
    return { before: existing.before, at: now };
  }
  return { before: currentUpdated, at: now };
}
