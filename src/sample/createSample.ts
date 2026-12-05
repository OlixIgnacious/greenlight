/* eslint-disable @typescript-eslint/no-explicit-any -- Jira's REST answers are loosely typed JSON that this file only reads a few fields from; modelling all of them would add noise, not safety. */
/**
 * Self-serve sample data: creates two small Jira projects so anyone who installs
 * Greenlight can see it work in a few minutes, without cloning a repo or using an
 * API token.
 *
 *   GLS  "Greenlight Sample: Checkout Web"          the team that ships releases
 *   GLP  "Greenlight Sample: Payments (other team)"  a different team that blocks one of them
 *
 * GLS gets five releases (2.0.0 to 2.4.0). Release 2.4.0 is deliberately messy so
 * the verdict is RED for three reasons that need no code tool at all:
 *   G1  a requirement page that no work item implements,
 *   G5  an item blocked by unfinished work owned by the other team,
 *   G7  items added after the scope freeze (the freeze is loaded by the demo history step).
 * Code checks (G2 to G4) need GitHub, Bitbucket or GitLab connected to Jira, so on a
 * fresh site Greenlight runs in "Jira-only mode" and says which checks it skipped.
 *
 * The dataset is plain data and the function takes the Jira caller as an argument,
 * so it runs in the browser (Forge Custom UI, as the logged-in admin, no 25 second
 * limit) and is unit tested here without Forge.
 *
 * Every issue carries the label `greenlight-demo`. Greenlight offers the demo
 * history tools only in projects that have it, so a real project is never touched.
 */

/** Calls Jira as the signed-in user. GET returns null when Jira answers 404. */
export type JiraCall = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) => Promise<any>;

export const DEMO_LABEL = 'greenlight-demo';
const ITEM_LABEL_PREFIX = 'gls-sample-';

export const SAMPLE_PROJECTS = [
  { key: 'GLS', name: 'Greenlight Sample: Checkout Web' },
  { key: 'GLP', name: 'Greenlight Sample: Payments (other team)' },
] as const;

/** `daysFromNow` keeps the overview sensible whenever the sample is created. */
const VERSIONS = [
  { name: '2.0.0', released: true, daysFromNow: -51, description: 'Historical release (sample)' },
  { name: '2.1.0', released: true, daysFromNow: -34, description: 'Historical release (sample)' },
  { name: '2.2.0', released: true, daysFromNow: -15, description: 'Historical release (sample)' },
  { name: '2.3.0', released: false, daysFromNow: 1, description: 'Clean release (sample)' },
  { name: '2.4.0', released: false, daysFromNow: 3, description: 'Messy release: expected Red (sample)' },
] as const;

type Status = 'todo' | 'inprogress' | 'done';

interface IssueSpec {
  id: string;
  project: 'GLS' | 'GLP';
  type: 'Story' | 'Task' | 'Bug';
  status: Status;
  summary: string;
  version?: string;
  /** Bugs filed against a shipped release make its "Go" decision look bad. */
  affectsVersion?: string;
  /** Id of the issue that blocks this one. */
  blockedBy?: string;
  /** Extra label. The late additions use the labels the demo history step looks for. */
  extraLabel?: string;
  /** Title of a requirement page this item implements (linked as a web link). */
  implements?: string;
}

const ISSUES: IssueSpec[] = [
  // The other team's work that blocks 2.4.0.
  { id: 'p1', project: 'GLP', type: 'Story', status: 'inprogress', summary: 'Expose refund status API for checkout' },

  { id: '200-1', project: 'GLS', version: '2.0.0', type: 'Story', status: 'done', summary: 'Checkout redesign: new step indicator' },
  { id: '200-2', project: 'GLS', version: '2.0.0', type: 'Task', status: 'done', summary: 'Move checkout to the new design system' },
  { id: '210-1', project: 'GLS', version: '2.1.0', type: 'Story', status: 'done', summary: 'PayPal express checkout' },
  { id: '210-2', project: 'GLS', version: '2.1.0', type: 'Story', status: 'done', summary: 'Order confirmation email redesign' },
  { id: '220-1', project: 'GLS', version: '2.2.0', type: 'Story', status: 'done', summary: 'Guest checkout: remember shipping address' },
  { id: '220-2', project: 'GLS', version: '2.2.0', type: 'Story', status: 'done', summary: 'Apple Pay button on product page' },
  // Filed after 2.2.0 shipped: the "Go on Red" decision for 2.2.0 turns out bad.
  { id: '220-b1', project: 'GLS', affectsVersion: '2.2.0', type: 'Bug', status: 'todo', summary: 'Apple Pay button hidden on small screens' },
  { id: '220-b2', project: 'GLS', affectsVersion: '2.2.0', type: 'Bug', status: 'todo', summary: 'Guest address not remembered after a refresh' },

  { id: '230-1', project: 'GLS', version: '2.3.0', type: 'Story', status: 'done', summary: 'Gift card balance check' },
  { id: '230-2', project: 'GLS', version: '2.3.0', type: 'Story', status: 'done', summary: 'Rate-limit promo code attempts' },
  { id: '230-3', project: 'GLS', version: '2.3.0', type: 'Task', status: 'done', summary: 'Split payments between two cards' },

  { id: '240-1', project: 'GLS', version: '2.4.0', type: 'Story', status: 'done', summary: 'Save card for later (tokenised)' },
  { id: '240-2', project: 'GLS', version: '2.4.0', type: 'Story', status: 'done', summary: 'Show refund status in order history', implements: 'REQ: Refunds in order history' },
  { id: '240-3', project: 'GLS', version: '2.4.0', type: 'Task', status: 'done', summary: 'Update checkout terms copy' },
  { id: '240-4', project: 'GLS', version: '2.4.0', type: 'Bug', status: 'done', summary: 'Address form crashes on long postcodes' },
  { id: '240-9', project: 'GLS', version: '2.4.0', type: 'Story', status: 'inprogress', summary: 'Refund button in order details', blockedBy: 'p1' },
  // Added after the scope freeze. Labels match the ones the demo history step excludes from the freeze.
  { id: '240-10', project: 'GLS', version: '2.4.0', type: 'Story', status: 'todo', summary: 'Buy now, pay later badge', extraLabel: 'gl-seed-240-10' },
  { id: '240-11', project: 'GLS', version: '2.4.0', type: 'Task', status: 'todo', summary: 'Checkout A/B test harness', extraLabel: 'gl-seed-240-11' },
  { id: '240-12', project: 'GLS', version: '2.4.0', type: 'Story', status: 'todo', summary: 'Address lookup for Ireland', extraLabel: 'gl-seed-240-12' },
];

/** Requirement pages for release 2.4.0. The first is implemented by an item; the second by none (G1). */
const REQUIREMENTS = [
  { title: 'REQ: Refunds in order history', url: 'https://github.com/OlixIgnacious/greenlight/blob/main/docs/sample-requirements.md#refunds-in-order-history' },
  { title: 'REQ: Buy now, pay later', url: 'https://github.com/OlixIgnacious/greenlight/blob/main/docs/sample-requirements.md#buy-now-pay-later' },
];

export interface SampleResult {
  /** Project and release to open first. */
  projectKey: string;
  releaseId: string;
  /** What this run created (zero for everything when it was already there). */
  created: { projects: number; versions: number; issues: number; links: number };
}

const isoDay = (now: Date, daysFromNow: number): string => new Date(now.getTime() + daysFromNow * 86_400_000).toISOString().slice(0, 10);

/**
 * Create (or complete) the sample projects. Safe to run again: everything is
 * looked up first, so a second run creates nothing.
 */
export async function createSampleProjects(args: {
  jira: JiraCall;
  now?: Date;
  onProgress?: (message: string) => void;
}): Promise<SampleResult> {
  const { jira, now = new Date() } = args;
  const progress = args.onProgress ?? (() => undefined);
  const created = { projects: 0, versions: 0, issues: 0, links: 0 };
  const search = (jql: string, fields = 'summary') => jira('GET', `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${fields}&maxResults=1`);

  // ---- Projects ----
  progress('Creating the sample projects…');
  const me = await jira('GET', '/rest/api/3/myself');
  const projects: Record<string, { id: string; key: string }> = {};
  for (const spec of SAMPLE_PROJECTS) {
    let project = await jira('GET', `/rest/api/3/project/${spec.key}`);
    if (!project) {
      await jira('POST', '/rest/api/3/project', {
        key: spec.key,
        name: spec.name,
        projectTypeKey: 'software',
        projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
        leadAccountId: me.accountId,
        assigneeType: 'UNASSIGNED',
      });
      project = await jira('GET', `/rest/api/3/project/${spec.key}`);
      created.projects += 1;
    } else {
      // Never write into a real project that happens to use our key.
      const demo = await search(`project = "${spec.key}" AND labels = "${DEMO_LABEL}"`);
      const any = await search(`project = "${spec.key}"`);
      if ((demo.issues ?? []).length === 0 && (any.issues ?? []).length > 0) {
        throw new Error(`The project key ${spec.key} is already used by a project that is not a Greenlight sample. Rename or remove it, then try again.`);
      }
    }
    projects[spec.key] = { id: String(project.id), key: spec.key };
  }

  // ---- Releases (versions of GLS) ----
  progress('Creating releases 2.0.0 to 2.4.0…');
  const versions: Record<string, { id: string }> = {};
  const existing: { id: string; name: string }[] = (await jira('GET', '/rest/api/3/project/GLS/versions')) ?? [];
  for (const v of VERSIONS) {
    let version = existing.find((x) => x.name === v.name);
    if (!version) {
      version = await jira('POST', '/rest/api/3/version', {
        name: v.name,
        description: v.description,
        projectId: Number(projects.GLS!.id),
        released: v.released,
        releaseDate: isoDay(now, v.daysFromNow),
      });
      created.versions += 1;
    }
    versions[v.name] = { id: String(version!.id) };
  }

  // ---- Issues ----
  const typeIds = new Map<string, string>();
  const issueTypeId = async (projectKey: string, wanted: string): Promise<string> => {
    const cacheKey = `${projectKey}:${wanted}`;
    const cached = typeIds.get(cacheKey);
    if (cached) return cached;
    const meta = await jira('GET', `/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
    const types: { id: string; name: string; subtask?: boolean }[] = meta.issueTypes ?? meta.values ?? [];
    const pick = (name: string) => types.find((t) => t.name.toLowerCase() === name.toLowerCase() && !t.subtask);
    const type = pick(wanted) ?? pick('Story') ?? pick('Task');
    if (!type) throw new Error(`No usable issue type in ${projectKey}.`);
    typeIds.set(cacheKey, type.id);
    return type.id;
  };

  /** Move an issue toward a status category, following the project's own workflow. */
  const moveTo = async (key: string, wanted: Status): Promise<void> => {
    const target = { todo: 'new', inprogress: 'indeterminate', done: 'done' }[wanted];
    const issue = await jira('GET', `/rest/api/3/issue/${key}?fields=status`);
    if (issue.fields.status.statusCategory.key === target) return;
    for (let step = 0; step < 3; step++) {
      const { transitions } = await jira('GET', `/rest/api/3/issue/${key}/transitions`);
      const direct = transitions.find((t: any) => t.to.statusCategory.key === target);
      const next = direct ?? transitions.find((t: any) => t.to.statusCategory.key === 'indeterminate');
      if (!next) throw new Error(`No workflow transition toward "${wanted}" for ${key}.`);
      await jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: next.id } });
      if (direct) return;
    }
  };

  const keys: Record<string, string> = {};
  let n = 0;
  for (const spec of ISSUES) {
    n += 1;
    progress(`Creating work items (${n} of ${ISSUES.length})…`);
    const label = `${ITEM_LABEL_PREFIX}${spec.id}`;
    const found = await search(`labels = "${label}"`);
    let key: string = found.issues?.[0]?.key;
    if (!key) {
      const fields: Record<string, unknown> = {
        project: { key: spec.project },
        issuetype: { id: await issueTypeId(spec.project, spec.type) },
        summary: spec.summary,
        labels: [label, DEMO_LABEL, ...(spec.extraLabel ? [spec.extraLabel] : [])],
      };
      if (spec.version) fields.fixVersions = [{ id: versions[spec.version]!.id }];
      if (spec.affectsVersion) fields.versions = [{ id: versions[spec.affectsVersion]!.id }];
      key = (await jira('POST', '/rest/api/3/issue', { fields })).key;
      created.issues += 1;
    }
    keys[spec.id] = key;
    await moveTo(key, spec.status);
  }

  // ---- "<blocked> is blocked by <blocker>" ----
  progress('Linking the cross-team blocker…');
  for (const spec of ISSUES.filter((s) => s.blockedBy)) {
    const blocked = keys[spec.id]!;
    const blocker = keys[spec.blockedBy!]!;
    const hasLink = async () => {
      const current = await jira('GET', `/rest/api/3/issue/${blocked}?fields=issuelinks`);
      return (current.fields.issuelinks ?? []).some((l: any) => l.type.name === 'Blocks' && l.inwardIssue?.key === blocker);
    };
    if (await hasLink()) continue;
    await jira('POST', '/rest/api/3/issueLink', { type: { name: 'Blocks' }, inwardIssue: { key: blocked }, outwardIssue: { key: blocker } });
    if (!(await hasLink())) {
      // Jira's inward and outward naming is easy to get backwards: swap if the link points the wrong way.
      const after = await jira('GET', `/rest/api/3/issue/${blocked}?fields=issuelinks`);
      const wrong = (after.fields.issuelinks ?? []).find((l: any) => l.type.name === 'Blocks' && l.outwardIssue?.key === blocker);
      if (wrong) await jira('DELETE', `/rest/api/3/issueLink/${wrong.id}`);
      await jira('POST', '/rest/api/3/issueLink', { type: { name: 'Blocks' }, inwardIssue: { key: blocker }, outwardIssue: { key: blocked } });
    }
    created.links += 1;
  }

  // ---- Requirement pages: release "Related work" plus a web link on the item that implements one ----
  progress('Adding requirement pages…');
  const releaseId = versions['2.4.0']!.id;
  const related: { title?: string; url?: string }[] = (await jira('GET', `/rest/api/3/version/${releaseId}/relatedwork`)) ?? [];
  for (const req of REQUIREMENTS) {
    if (!related.some((r) => r.url === req.url)) {
      await jira('POST', `/rest/api/3/version/${releaseId}/relatedwork`, { category: 'Requirements', title: req.title, url: req.url });
      created.links += 1;
    }
  }
  for (const spec of ISSUES.filter((s) => s.implements)) {
    const req = REQUIREMENTS.find((r) => r.title === spec.implements)!;
    const key = keys[spec.id]!;
    const links: { object?: { url?: string } }[] = (await jira('GET', `/rest/api/3/issue/${key}/remotelink`)) ?? [];
    if (!links.some((l) => l.object?.url === req.url)) {
      await jira('POST', `/rest/api/3/issue/${key}/remotelink`, { globalId: `greenlight-req:${req.url}`, object: { url: req.url, title: req.title } });
      created.links += 1;
    }
  }

  return { projectKey: 'GLS', releaseId, created };
}
