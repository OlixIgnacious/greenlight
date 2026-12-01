/**
 * The overview page for senior stakeholders: every upcoming release across
 * the projects the viewer can see, grouped by department (Jira project
 * category), with its last checked verdict and current decision, the
 * decisions waiting for approval, and how good ship decisions have been per
 * department. Pure: the page and the tests feed it plain data.
 */
import type { Decision, DecisionKind, VerdictSnapshot } from './decision';
import { isEffective, type ApprovalStatus } from './governance';
import { calibrate, type Calibration } from './outcome';
import type { Severity, VerdictLevel } from './types';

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
}

export interface PortfolioProject {
  key: string;
  name: string;
  /** Jira project category: Greenlight's "department". */
  category?: string;
}

export interface UpcomingRelease {
  projectKey: string;
  releaseId: string;
  name: string;
  releaseDate?: string;
}

export const NO_DEPARTMENT = 'No department';
/** A verdict older than this is shown as out of date. */
export const STALE_VERDICT_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PortfolioRow {
  department: string;
  project: PortfolioProject;
  release: UpcomingRelease;
  /** Days until the release date (negative: overdue). Undefined without a date. */
  dueInDays?: number;
  verdict?: VerdictRecord & { stale: boolean };
  /** The newest decision for the release, effective or not. */
  decision?: { kind: DecisionKind; approval?: ApprovalStatus; decidedBy: string; decidedAt: string; shipAllowed: boolean };
}

export interface DepartmentScore {
  department: string;
  projects: { project: PortfolioProject; calibration: Calibration }[];
  calibration: Calibration;
  upcoming: number;
  red: number;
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
  };
  pendingApprovals: Decision[];
  /** Effective ship decisions made against a Red verdict in the last 90 days, newest first. */
  recentOverrides: Decision[];
  departments: DepartmentScore[];
  calibration: Calibration;
}

const departmentOf = (p: PortfolioProject | undefined) => p?.category?.trim() || NO_DEPARTMENT;

function daysUntil(date: string | undefined, now: string): number | undefined {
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

export function buildPortfolio(input: {
  projects: PortfolioProject[];
  upcoming: UpcomingRelease[];
  verdicts: VerdictRecord[];
  decisions: Decision[];
  now: string;
  /** Only show releases due within this many days (undated and overdue releases always show). */
  horizonDays?: number;
  /** Only this department. */
  department?: string;
}): Portfolio {
  const { now } = input;
  const projects = new Map(input.projects.map((p) => [p.key, p]));
  const inDepartment = (key: string) => !input.department || departmentOf(projects.get(key)) === input.department;
  const visible = (key: string) => projects.has(key) && inDepartment(key);

  const decisions = input.decisions.filter((d) => visible(d.projectKey));
  const verdicts = new Map(input.verdicts.filter((v) => visible(v.projectKey)).map((v) => [`${v.projectKey}:${v.releaseId}`, v]));
  const latest = latestByRelease(decisions);

  const rows: PortfolioRow[] = input.upcoming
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
        dueInDays: daysUntil(release.releaseDate, now),
        verdict: v ? { ...v, stale: Date.parse(now) - Date.parse(v.checkedAt) > STALE_VERDICT_MS } : undefined,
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
        a.department.localeCompare(b.department) ||
        a.project.key.localeCompare(b.project.key) ||
        a.release.name.localeCompare(b.release.name),
    );

  const pendingApprovals = decisions
    .filter((d) => d.approval?.status === 'pending')
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));

  const since = Date.parse(now) - 90 * DAY_MS;
  const recentOverrides = decisions
    .filter((d) => d.decision !== 'no_go' && d.verdictAtTime.level === 'red' && isEffective(d) && Date.parse(d.decidedAt) >= since)
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));

  // Departments: every department with a project that has decisions or upcoming releases.
  const byDepartment = new Map<string, Set<string>>();
  for (const key of new Set([...decisions.map((d) => d.projectKey), ...rows.map((r) => r.project.key)])) {
    const dept = departmentOf(projects.get(key));
    if (!byDepartment.has(dept)) byDepartment.set(dept, new Set());
    byDepartment.get(dept)!.add(key);
  }
  const departments: DepartmentScore[] = [...byDepartment.entries()]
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
      };
    })
    .sort((a, b) => (a.department === NO_DEPARTMENT ? 1 : b.department === NO_DEPARTMENT ? -1 : a.department.localeCompare(b.department)));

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
    },
    pendingApprovals,
    recentOverrides,
    departments,
    calibration: calibrate(decisions),
  };
}

/** Departments present in a project list, for the filter (named ones first, alphabetically). */
export function departmentsOf(projects: PortfolioProject[]): string[] {
  const names = [...new Set(projects.map(departmentOf))];
  return names.sort((a, b) => (a === NO_DEPARTMENT ? 1 : b === NO_DEPARTMENT ? -1 : a.localeCompare(b)));
}
