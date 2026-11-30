/**
 * Evidence graph model (FR-4): turns an evidence bundle and its gaps into
 * positioned nodes and edges. Pure, so it is unit tested; the SVG component
 * only draws what this returns.
 *
 * Columns, left to right:
 *   0 blockers (unfinished items from other teams)  1 work items
 *   2 pull requests                                 3 deployments
 * Rows: work items with the worst gaps first, then by key. PRs, deployments
 * and blockers follow the row of the first item they connect to, so edges
 * stay short and mostly horizontal.
 */
import { mergedPrStatuses } from '../../../src/domain/rules/codeRules';
import type { EvidenceBundle, Gap, RuleId, Severity } from '../../../src/domain/types';

export type NodeKind = 'blocker' | 'item' | 'pr' | 'deployment';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  sublabel: string;
  url?: string;
  column: number;
  row: number;
  /** Worst severity of gaps that mention this node, if any. */
  severity?: Severity;
  gapIds: string[];
  ruleIds: RuleId[];
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: 'blocks' | 'code' | 'shipped' | 'deployed';
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  rows: number;
}

const SEVERITY_RANK: Record<Severity, number> = { blocker: 0, warning: 1, info: 2 };

function worse(a: Severity | undefined, b: Severity): Severity {
  return a === undefined || SEVERITY_RANK[b] < SEVERITY_RANK[a] ? b : a;
}

const PR_STATE_LABEL = { open: 'Open', merged: 'Merged', declined: 'Declined' } as const;
const DEPLOY_STATE_LABEL = { success: 'Succeeded', failed: 'Failed', rolledback: 'Rolled back', unknown: 'Unknown' } as const;

export function buildGraph(bundle: EvidenceBundle, gaps: Gap[]): GraphModel {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  const add = (node: Omit<GraphNode, 'gapIds' | 'ruleIds' | 'row'>) => {
    if (!nodes.has(node.id)) nodes.set(node.id, { ...node, row: 0, gapIds: [], ruleIds: [] });
    return nodes.get(node.id)!;
  };

  // Work items
  for (const item of bundle.workItems) {
    add({
      id: `item:${item.key}`,
      kind: 'item',
      label: item.key,
      sublabel: `${item.status} · ${item.summary}`,
      url: item.url,
      column: 1,
    });
  }

  // External blockers (unfinished items from another project or team)
  for (const item of bundle.workItems) {
    for (const link of item.links) {
      if (link.type !== 'isBlockedBy' || link.otherStatusCategory === 'done') continue;
      const external =
        link.otherProjectKey !== item.projectKey || (!!item.teamId && !!link.otherTeamId && item.teamId !== link.otherTeamId);
      if (!external) continue;
      add({
        id: `item:${link.otherKey}`,
        kind: 'blocker',
        label: link.otherKey,
        sublabel: `Other team · ${link.otherStatusCategory === 'todo' ? 'To do' : 'In progress'}`,
        url: link.otherUrl,
        column: 0,
      });
      edges.push({ id: `blocks:${link.otherKey}:${item.key}`, from: `item:${link.otherKey}`, to: `item:${item.key}`, kind: 'blocks' });
    }
  }

  // Pull requests
  const releaseKeys = new Set(bundle.workItems.map((i) => i.key));
  for (const pr of bundle.pullRequests) {
    const keys = pr.workItemKeys.filter((k) => releaseKeys.has(k));
    if (keys.length === 0) continue;
    add({
      id: `pr:${pr.id}`,
      kind: 'pr',
      label: pr.displayId ? `PR ${pr.displayId}` : 'Pull request',
      sublabel: `${PR_STATE_LABEL[pr.state]} · ${pr.title}`,
      url: pr.url,
      column: 2,
    });
    for (const key of keys) edges.push({ id: `code:${key}:${pr.id}`, from: `item:${key}`, to: `pr:${pr.id}`, kind: 'code' });
  }

  // Deployments: connect to the merged PRs they shipped (same rule as G3), or to their items otherwise.
  const shippedBy = new Map<string, string[]>(); // deployment id -> pr ids
  const prodOk = bundle.deployments.filter((d) => d.environment === 'production' && d.state === 'success');
  for (const status of mergedPrStatuses(bundle)) {
    if (!status.deployed) continue;
    for (const d of prodOk) {
      const sameItem = d.workItemKeys.some((k) => status.keys.includes(k));
      const after = Date.parse(d.deployedAt) >= Date.parse(status.pr.lastUpdatedAt);
      if (sameItem && (status.exact ? d.commitIds.some((c) => status.pr.commitIds.includes(c)) : after)) {
        shippedBy.set(d.id, [...(shippedBy.get(d.id) ?? []), status.pr.id]);
      }
    }
  }
  for (const d of bundle.deployments) {
    const keys = d.workItemKeys.filter((k) => releaseKeys.has(k));
    if (keys.length === 0) continue;
    add({
      id: `deploy:${d.id}`,
      kind: 'deployment',
      label: d.environment === 'production' ? 'Production' : d.environment === 'staging' ? 'Staging' : 'Deployment',
      sublabel: `${DEPLOY_STATE_LABEL[d.state]} · ${d.deployedAt.slice(0, 10)}`,
      url: d.url,
      column: 3,
    });
    const prs = shippedBy.get(d.id);
    if (prs) {
      for (const prId of prs) edges.push({ id: `deployed:${prId}:${d.id}`, from: `pr:${prId}`, to: `deploy:${d.id}`, kind: 'deployed' });
    } else {
      for (const key of keys) edges.push({ id: `shipped:${key}:${d.id}`, from: `item:${key}`, to: `deploy:${d.id}`, kind: 'shipped' });
    }
  }

  // Attach gaps to nodes (work items by key, PRs and blockers by evidence).
  for (const gap of gaps) {
    const targets = new Set<string>(gap.workItemKeys.map((k) => `item:${k}`));
    for (const ref of gap.evidence) {
      if (ref.type === 'pullRequest') targets.add(`pr:${ref.id}`);
      if (ref.type === 'workItem' && gap.ruleId === 'G5') targets.add(`item:${ref.id}`);
    }
    for (const id of targets) {
      const node = nodes.get(id);
      if (!node) continue;
      node.gapIds.push(gap.id);
      if (!node.ruleIds.includes(gap.ruleId)) node.ruleIds.push(gap.ruleId);
      node.severity = worse(node.severity, gap.severity);
    }
  }

  // Rows. Items: worst severity first, then key order.
  const all = [...nodes.values()];
  const rank = (n: GraphNode) => (n.severity === undefined ? 3 : SEVERITY_RANK[n.severity]);
  const items = all
    .filter((n) => n.kind === 'item')
    .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, undefined, { numeric: true }));
  items.forEach((n, i) => (n.row = i));

  // Other columns: order by the row of the first connected node to their left, then stack without overlap.
  const anchorRow = (n: GraphNode): number => {
    const rows = edges
      .filter((e) => e.to === n.id || e.from === n.id)
      .map((e) => nodes.get(e.to === n.id ? e.from : e.to))
      .filter((m): m is GraphNode => !!m && m.kind !== n.kind && (n.kind === 'blocker' ? m.kind === 'item' : m.column < n.column))
      .map((m) => m.row);
    return rows.length ? Math.min(...rows) : Number.MAX_SAFE_INTEGER;
  };
  for (const kind of ['pr', 'deployment', 'blocker'] as const) {
    const column = all.filter((n) => n.kind === kind).sort((a, b) => anchorRow(a) - anchorRow(b) || a.id.localeCompare(b.id));
    let next = 0;
    for (const n of column) {
      const wanted = anchorRow(n);
      n.row = Math.max(next, wanted === Number.MAX_SAFE_INTEGER ? next : wanted);
      next = n.row + 1;
    }
  }

  const rows = Math.max(0, ...all.map((n) => n.row + 1));
  return { nodes: all, edges: edges.filter((e) => nodes.has(e.from) && nodes.has(e.to)), rows };
}
