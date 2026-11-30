import type { RuleConfig } from '../config';
import type { EvidenceRef, PullRequest, WorkItem } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days between two ISO timestamps (later minus earlier), rounded down. */
export function daysBetween(earlierIso: string, laterIso: string): number {
  return Math.floor((Date.parse(laterIso) - Date.parse(earlierIso)) / DAY_MS);
}

export function isCodeItem(item: WorkItem, config: RuleConfig): boolean {
  const type = item.type.toLowerCase();
  return config.codeItemTypes.some((t) => t.toLowerCase() === type);
}

/** Map of work item key -> PRs that reference it. */
export function prsByItem(prs: PullRequest[]): Map<string, PullRequest[]> {
  const map = new Map<string, PullRequest[]>();
  for (const pr of prs) {
    for (const key of pr.workItemKeys) {
      const list = map.get(key) ?? [];
      list.push(pr);
      map.set(key, list);
    }
  }
  return map;
}

export function itemRef(item: WorkItem): EvidenceRef {
  return { type: 'workItem', id: item.key, label: `${item.key} ${item.summary}`, url: item.url };
}

export function prRef(pr: PullRequest): EvidenceRef {
  const name = pr.displayId ? `${pr.displayId} ${pr.title}` : pr.title;
  return { type: 'pullRequest', id: pr.id, label: name, url: pr.url };
}

/** "1 item" / "3 items". */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
