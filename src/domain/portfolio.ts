/**
 * The overview page for senior stakeholders: every upcoming release across
 * the projects the viewer can see, grouped by department (Jira project
 * category), with its last checked verdict and current decision; who is
 * blocking whom across departments; what shipped recently and how it went;
 * the decisions waiting for approval; and how good ship decisions have been
 * per department and per quarter. Pure: the page and the tests feed it plain
 * data.
 */
import type { Decision, DecisionKind, OutcomeStatus, VerdictSnapshot } from './decision';
import { isEffective, type ApprovalStatus } from './governance';
import { calibrate, type Calibration } from './outcome';
import type { Evaluation, Severity, VerdictLevel } from './types';

/** The last verdict someone saw for a release, kept so the overview loads instantly. */
export interface VerdictRecord {
  projectKey: string;
  releaseId: string;
  releaseName: string;
  releaseDate?: string;
  released: boolean;
  level: VerdictLevel;
  counts: Record<Severity, number>;
  metrics: VerdictSnapshot['metrics'];
  checkedAt: string;
  /** Other projects with unfinished work blocking this release (G5), as project keys only. */
  blockedBy?: string[];
}

export interface PortfolioProject {
  key: string;
  name: string;
  /** Jira project category: Greenlight's "department". */
  category?: string;
}

/** A fix version (or, optionally, an open epic) that has not shipped yet. */
export interface UpcomingRelease {
  projectKey: string;
  releaseId: string;
  name: string;
  releaseDate?: string;
  kind?: 'version' | 'epic';
  epicKey?: string;
}

/** A released fix version. */
export interface ShippedRelease {
  projectKey: string;
  releaseId: string;
  name: string;
  releaseDate?: string;
}

export const NO_DEPARTMENT = 'No department';
/** A verdict older than this is shown as out of date. */
export const STALE_VERDICT_MS = 24 * 60 * 60 * 1000;
/** Below this many judged decisions, a success rate is labelled "early data". */
export const MIN_SAMPLE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Projects blocking this release, from its G5 gaps (keys only). */
export function blockingProjects(evaluation: Pick<Evaluation, 'gaps'>, projectKey: string): string[] {
  const keys = evaluation.gaps
    .filter((g) => g.ruleId === 'G5')
    .flatMap((g) => g.evidence.slice(1).map((e) => e.id.split('-')[0] ?? ''))
    .filter((k) => /^[A-Z][A-Z0-9_]{0,19}$/.test(k) && k !== projectKey);
  return [...new Set(keys)].sort();
}

export interface BlockerRef {
  key: string;
  /** Present when the viewer can see that project. */
  name?: string;
  department?: string;
}

export interface PortfolioRow {
  department: string;
  project: PortfolioProject;
  release: UpcomingRelease;
  /** Days until the release date (negative: overdue). Undefined without a date. */
  dueInDays?: number;
  verdict?: VerdictRecord & { stale: boolean };
  /** Other projects blocking this release, as of the last check. */
  blockedBy: BlockerRef[];
  /** The newest decision for the release, effective or not. */
  decision?: { kind: DecisionKind; approval?: ApprovalStatus; decidedBy: string; decidedAt: string; shipAllowed: boolean };
}

export interface Dependency {
  blocker: BlockerRef;
  /** Upcoming releases (in other projects) it is blocking. */
  blocked: PortfolioRow[];
}

export interface RecentRow {
  department: string;
  project: PortfolioProject;
  release: ShippedRelease;
  releasedDaysAgo?: number;
  /** The decision that took effect for the release (latest effective one). */
  decision?: Decision;
  /** True when a decision exists but never took effect (waiting for or refused approval). */
  onlyUnapproved: boolean;
  outcome?: OutcomeStatus;
}

export interface TrendRow {
  /** e.g. "2026 Q4" */
  quarter: string;
  shipped: number;
  good: number;
  bad: number;
  pending: number;
  goodRate: number | null;
  overrides: number;
  overridesBad: number;
}

export interface DepartmentScore {
  department: string;
  projects: { project: PortfolioProject; calibration: Calibration }[];
  calibration: Calibration;
  upcoming: number;
  red: number;
  /** Upcoming releases in other projects that this department's projects are blocking. */
  blocking: number;
}

export interface Portfolio {
  rows: PortfolioRow[];
  summary: {
    releases: number;
    green: number;
    amber: number;
    red: number;
    unchecked: number;
    overdue: number;
    noDecision: number;
    pendingApprovals: number;
    blockedByOthers: number;
    shipped: number;
    shippedWithoutDecision: number;
    shippedBad: number;
  };
  dependencies: Dependency[];
  recent: RecentRow[];
  trend: TrendRow[];
  pendingApprovals: Decision[];
  /** Effective ship decisions made against a Red verdict in the last 90 days, newest first. */
  recentOverrides: Decision[];
  departments: DepartmentScore[];
  calibration: Calibration;
}

const departmentOf = (p: PortfolioProject | undefined) => p?.category?.trim() || NO_DEPARTMENT;
const byDepartmentName = (a: string, b: string) => (a === NO_DEPARTMENT ? 1 : b === NO_DEPARTMENT ? -1 : a.localeCompare(b));

function daysFrom(date: string | undefined, now: string): number | undefined {
  if (!date) return undefined;
  const t = Date.parse(`${date}T00:00:00.000Z`);
  if (Number.isNaN(t)) return undefined;
  const today = Date.parse(`${now.slice(0, 10)}T00:00:00.000Z`);
  return Math.round((t - today) / DAY_MS);
}

/** Newest decision per release, keyed by "project:release". */
function latestByRelease(decisions: Decision[]): Map<string, Decision> {
  const latest = new Map<string, Decision>();
  for (const d of decisions) {
    const key = `${d.projectKey}:${d.releaseId}`;
    const current = latest.get(key);
    if (!current || d.decidedAt > current.decidedAt) latest.set(key, d);
  }
  return latest;
}

/** "2026-11-19T…" -> "2026 Q4". */
export function quarterOf(iso: string): string {
  return `${iso.slice(0, 4)} Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
}

/**
 * Ship-decision quality per quarter (by decision date): each release counts
 * once, by its latest decision that took effect. Last `quarters` quarters.
 */
export function quarterlyTrend(decisions: Decision[], quarters = 6): TrendRow[] {
  const current = [...latestByRelease(decisions.filter(isEffective)).values()].filter((d) => d.decision !== 'no_go');
  const byQuarter = new Map<string, Decision[]>();
  for (const d of current) {
    const q = quarterOf(d.decidedAt);
    if (!byQuarter.has(q)) byQuarter.set(q, []);
    byQuarter.get(q)!.push(d);
  }
  return [...byQuarter.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-quarters)
    .map(([quarter, ds]) => {
      const good = ds.filter((d) => d.outcome.status === 'good').length;
      const bad = ds.filter((d) => d.outcome.status === 'bad').length;
      const overrides = ds.filter((d) => d.verdictAtTime.level === 'red');
      return {
        quarter,
        shipped: ds.length,
        good,
        bad,
        pending: ds.length - good - bad,
        goodRate: good + bad === 0 ? null : good / (good + bad),
        overrides: overrides.length,
        overridesBad: overrides.filter((d) => d.outcome.status === 'bad').length,
      };
    });
}

export function buildPortfolio(input: {
  projects: PortfolioProject[];
  upcoming: UpcomingRelease[];
  /** Released versions (for "recently shipped"); optional. */
  shipped?: ShippedRelease[];
  verdicts: VerdictRecord[];
  decisions: Decision[];
  now: string;
  /** Only show releases due within this many days (undated and overdue releases always show). */
  horizonDays?: number;
  /** How far back "recently shipped" looks. */
  recentDays?: number;
  /** Only this department. */
  department?: string;
}): Portfolio {
  const { now } = input;
  const recentDays = input.recentDays ?? 90;
  const projects = new Map(input.projects.map((p) => [p.key, p]));
  const inDepartment = (key: string) => !input.department || departmentOf(projects.get(key)) === input.department;
  const visible = (key: string) => projects.has(key);
  const blockerRef = (key: string): BlockerRef => {
    const p = projects.get(key);
    return p ? { key, name: p.name, department: departmentOf(p) } : { key };
  };

  const allDecisions = input.decisions.filter((d) => visible(d.projectKey));
  const decisions = allDecisions.filter((d) => inDepartment(d.projectKey));
  const verdicts = new Map(input.verdicts.filter((v) => visible(v.projectKey)).map((v) => [`${v.projectKey}:${v.releaseId}`, v]));
  const latest = latestByRelease(allDecisions);
  const latestEffective = latestByRelease(allDecisions.filter(isEffective));

  // Every visible upcoming release in the period, before the department filter
  // (dependencies cross departments).
  const allRows: PortfolioRow[] = input.upcoming
    .filter((r) => visible(r.projectKey))
    .map((release) => {
      const project = projects.get(release.projectKey)!;
      const key = `${release.projectKey}:${release.releaseId}`;
      const v = verdicts.get(key);
      const d = latest.get(key);
      return {
        department: departmentOf(project),
        project,
        release,
        dueInDays: daysFrom(release.releaseDate, now),
        verdict: v ? { ...v, stale: Date.parse(now) - Date.parse(v.checkedAt) > STALE_VERDICT_MS } : undefined,
        blockedBy: (v?.blockedBy ?? []).filter((k) => k !== release.projectKey).map(blockerRef),
        decision: d
          ? {
              kind: d.decision,
              approval: d.approval?.status,
              decidedBy: d.decidedBy,
              decidedAt: d.decidedAt,
              shipAllowed: d.decision !== 'no_go' && isEffective(d),
            }
          : undefined,
      };
    })
    .filter((r) => input.horizonDays === undefined || r.dueInDays === undefined || r.dueInDays <= input.horizonDays)
    // Soonest first; undated releases last; then by department and project.
    .sort(
      (a, b) =>
        (a.dueInDays ?? Infinity) - (b.dueInDays ?? Infinity) ||
        byDepartmentName(a.department, b.department) ||
        a.project.key.localeCompare(b.project.key) ||
        a.release.name.localeCompare(b.release.name),
    );
  const rows = allRows.filter((r) => inDepartment(r.project.key));

  // Who is blocking whom: grouped by the blocking project. With a department
  // filter, keep dependencies where either side is in that department.
  const byBlocker = new Map<string, PortfolioRow[]>();
  for (const row of allRows) {
    for (const b of row.blockedBy) {
      if (!byBlocker.has(b.key)) byBlocker.set(b.key, []);
      byBlocker.get(b.key)!.push(row);
    }
  }
  const dependencies: Dependency[] = [...byBlocker.entries()]
    .map(([key, blocked]) => ({ blocker: blockerRef(key), blocked }))
    .filter((d) => !input.department || d.blocker.department === input.department || d.blocked.some((r) => r.department === input.department))
    .sort((a, b) => b.blocked.length - a.blocked.length || a.blocker.key.localeCompare(b.blocker.key));

  // Recently shipped: released versions with a release date in the look-back window.
  const recent: RecentRow[] = (input.shipped ?? [])
    .filter((r) => visible(r.projectKey) && inDepartment(r.projectKey))
    .map((release) => {
      const project = projects.get(release.projectKey)!;
      const key = `${release.projectKey}:${release.releaseId}`;
      const effective = latestEffective.get(key);
      const days = daysFrom(release.releaseDate, now);
      return {
        department: departmentOf(project),
        project,
        release,
        releasedDaysAgo: days === undefined ? undefined : -days,
        decision: effective,
        onlyUnapproved: !effective && latest.has(key),
        outcome: effective?.outcome.status,
      };
    })
    .filter((r) => r.releasedDaysAgo !== undefined && r.releasedDaysAgo >= 0 && r.releasedDaysAgo <= recentDays)
    .sort((a, b) => a.releasedDaysAgo! - b.releasedDaysAgo! || a.project.key.localeCompare(b.project.key));

  const pendingApprovals = decisions
    .filter((d) => d.approval?.status === 'pending')
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));

  const since = Date.parse(now) - 90 * DAY_MS;
  const recentOverrides = decisions
    .filter((d) => d.decision !== 'no_go' && d.verdictAtTime.level === 'red' && isEffective(d) && Date.parse(d.decidedAt) >= since)
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));

  // Departments: every department with a project that has decisions, upcoming
  // releases, or is blocking someone else's release.
  const blockingCount = new Map<string, number>(); // project key -> releases it blocks
  for (const dep of dependencies) blockingCount.set(dep.blocker.key, dep.blocked.length);
  const keysByDepartment = new Map<string, Set<string>>();
  const deptKeys = new Set([
    ...decisions.map((d) => d.projectKey),
    ...rows.map((r) => r.project.key),
    ...[...blockingCount.keys()].filter((k) => visible(k) && inDepartment(k)),
  ]);
  for (const key of deptKeys) {
    const dept = departmentOf(projects.get(key));
    if (!keysByDepartment.has(dept)) keysByDepartment.set(dept, new Set());
    keysByDepartment.get(dept)!.add(key);
  }
  const departments: DepartmentScore[] = [...keysByDepartment.entries()]
    .map(([department, keys]) => {
      const deptDecisions = decisions.filter((d) => keys.has(d.projectKey));
      const deptRows = rows.filter((r) => r.department === department);
      return {
        department,
        projects: [...keys]
          .sort()
          .map((key) => ({ project: projects.get(key)!, calibration: calibrate(deptDecisions.filter((d) => d.projectKey === key)) })),
        calibration: calibrate(deptDecisions),
        upcoming: deptRows.length,
        red: deptRows.filter((r) => r.verdict?.level === 'red').length,
        blocking: [...keys].reduce((n, k) => n + (blockingCount.get(k) ?? 0), 0),
      };
    })
    .sort((a, b) => byDepartmentName(a.department, b.department));

  const level = (l: VerdictLevel) => rows.filter((r) => r.verdict?.level === l).length;
  return {
    rows,
    summary: {
      releases: rows.length,
      green: level('green'),
      amber: level('amber'),
      red: level('red'),
      unchecked: rows.filter((r) => !r.verdict).length,
      overdue: rows.filter((r) => (r.dueInDays ?? 0) < 0).length,
      noDecision: rows.filter((r) => !r.decision).length,
      pendingApprovals: pendingApprovals.length,
      blockedByOthers: rows.filter((r) => r.blockedBy.length > 0).length,
      shipped: recent.length,
      shippedWithoutDecision: recent.filter((r) => !r.decision).length,
      shippedBad: recent.filter((r) => r.outcome === 'bad').length,
    },
    dependencies,
    recent,
    trend: quarterlyTrend(decisions),
    pendingApprovals,
    recentOverrides,
    departments,
    calibration: calibrate(decisions),
  };
}

/** Departments present in a project list, for the filter (named ones first, alphabetically). */
export function departmentsOf(projects: PortfolioProject[]): string[] {
  return [...new Set(projects.map(departmentOf))].sort(byDepartmentName);
}
