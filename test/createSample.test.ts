/* eslint-disable @typescript-eslint/no-explicit-any -- The fake Jira answers loosely typed JSON, like the real one. */
import { describe, expect, it } from 'vitest';
import { createSampleProjects, DEMO_LABEL, type JiraCall } from '../src/sample/createSample';

/** A tiny in-memory Jira: just the endpoints the sample setup uses. */
function fakeJira(options: { realProject?: boolean } = {}) {
  const projects = new Map<string, { id: string; key: string }>();
  const versions: { id: string; name: string; projectId: number }[] = [];
  const issues: { key: string; project: string; labels: string[]; status: 'new' | 'indeterminate' | 'done'; links: any[]; remote: string[] }[] = [];
  const related: { title: string; url: string }[] = [];
  let counter = 0;
  if (options.realProject) {
    projects.set('GLS', { id: '5', key: 'GLS' });
    issues.push({ key: 'GLS-1', project: 'GLS', labels: ['unrelated'], status: 'new', links: [], remote: [] });
  }
  const calls: string[] = [];

  const jira: JiraCall = async (method, path, body: any) => {
    calls.push(`${method} ${path.split('?')[0]}`);
    const url = new URL(path, 'https://x');
    const p = url.pathname;
    if (p === '/rest/api/3/myself') return { accountId: 'me' };
    let m: RegExpMatchArray | null;
    if ((m = p.match(/^\/rest\/api\/3\/project\/(\w+)$/))) return projects.get(m[1]!) ?? null;
    if (method === 'POST' && p === '/rest/api/3/project') {
      projects.set(body.key, { id: String(++counter + 100), key: body.key });
      return {};
    }
    if (p === '/rest/api/3/project/GLS/versions') return versions.filter((v) => v.projectId === Number(projects.get('GLS')!.id));
    if (method === 'POST' && p === '/rest/api/3/version') {
      const v = { id: String(++counter + 200), name: body.name, projectId: body.projectId };
      versions.push(v);
      return v;
    }
    if (p.startsWith('/rest/api/3/issue/createmeta/')) return { issueTypes: [{ id: '1', name: 'Story' }, { id: '2', name: 'Task' }, { id: '3', name: 'Bug' }] };
    if (p === '/rest/api/3/search/jql') {
      const jql = url.searchParams.get('jql')!;
      const label = jql.match(/labels = "([^"]+)"/)?.[1];
      const project = jql.match(/project = "(\w+)"/)?.[1];
      const hits = issues.filter((i) => (!label || i.labels.includes(label)) && (!project || i.project === project));
      return { issues: hits.slice(0, 1).map((i) => ({ key: i.key })) };
    }
    if (method === 'POST' && p === '/rest/api/3/issue') {
      const key = `${body.fields.project.key}-${issues.filter((i) => i.project === body.fields.project.key).length + 1}`;
      issues.push({ key, project: body.fields.project.key, labels: body.fields.labels, status: 'new', links: [], remote: [] });
      return { key };
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([\w-]+)\/transitions$/))) {
      if (method === 'GET') return { transitions: [{ id: 'a', to: { statusCategory: { key: 'indeterminate' } } }, { id: 'b', to: { statusCategory: { key: 'done' } } }] };
      issues.find((i) => i.key === m![1])!.status = body.transition.id === 'a' ? 'indeterminate' : 'done';
      return null;
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([\w-]+)\/remotelink$/))) {
      const issue = issues.find((i) => i.key === m![1])!;
      if (method === 'GET') return issue.remote.map((url) => ({ object: { url } }));
      issue.remote.push(body.object.url);
      return {};
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([\w-]+)$/))) {
      const issue = issues.find((i) => i.key === m![1])!;
      return { fields: { status: { statusCategory: { key: issue.status } }, issuelinks: issue.links } };
    }
    if (method === 'POST' && p === '/rest/api/3/issueLink') {
      const blocked = issues.find((i) => i.key === body.inwardIssue.key)!;
      blocked.links.push({ id: 'l1', type: { name: 'Blocks' }, inwardIssue: { key: body.outwardIssue.key } });
      return {};
    }
    if ((m = p.match(/^\/rest\/api\/3\/version\/(\d+)\/relatedwork$/))) {
      if (method === 'GET') return related;
      related.push({ title: body.title, url: body.url });
      return {};
    }
    throw new Error(`Unexpected call ${method} ${path}`);
  };
  return { jira, projects, versions, issues, related, calls };
}

describe('createSampleProjects', () => {
  it('creates the projects, five releases, the blocker, requirements and the demo label', async () => {
    const fake = fakeJira();
    const progress: string[] = [];
    const result = await createSampleProjects({ jira: fake.jira, now: new Date('2026-12-05T00:00:00Z'), onProgress: (m) => progress.push(m) });

    expect([...fake.projects.keys()].sort()).toEqual(['GLP', 'GLS']);
    expect(fake.versions.map((v) => v.name)).toEqual(['2.0.0', '2.1.0', '2.2.0', '2.3.0', '2.4.0']);
    expect(result.projectKey).toBe('GLS');
    expect(result.releaseId).toBe(fake.versions.find((v) => v.name === '2.4.0')!.id);
    expect(result.created.projects).toBe(2);
    expect(fake.issues.length).toBe(20);
    expect(fake.issues.every((i) => i.labels.includes(DEMO_LABEL))).toBe(true); // so demo tools are allowed
    // The three late additions carry the labels the history seeding step excludes from the scope freeze.
    expect(fake.issues.filter((i) => i.labels.includes('gl-seed-240-10') || i.labels.includes('gl-seed-240-11') || i.labels.includes('gl-seed-240-12'))).toHaveLength(3);
    // The cross-team blocker: a GLS item is blocked by the GLP item.
    const blocked = fake.issues.find((i) => i.links.length > 0)!;
    expect(blocked.project).toBe('GLS');
    expect(blocked.links[0].inwardIssue.key.startsWith('GLP-')).toBe(true);
    // Two requirement pages on the release, one implemented by an item via a web link.
    expect(fake.related.map((r) => r.title)).toEqual(['REQ: Refunds in order history', 'REQ: Buy now, pay later']);
    expect(fake.issues.flatMap((i) => i.remote)).toHaveLength(1);
    expect(progress[0]).toMatch(/Creating the sample projects/);
    expect(progress.some((m) => /work items \(20 of 20\)/.test(m))).toBe(true);
  });

  it('puts release dates relative to now', async () => {
    const fake = fakeJira();
    const dates: string[] = [];
    const base = fake.jira;
    const spy: JiraCall = async (method, path, body: any) => {
      if (method === 'POST' && path === '/rest/api/3/version') dates.push(body.releaseDate);
      return base(method, path, body);
    };
    await createSampleProjects({ jira: spy, now: new Date('2026-12-05T10:00:00Z') });
    expect(dates).toEqual(['2026-10-15', '2026-11-01', '2026-11-20', '2026-12-06', '2026-12-08']);
  });

  it('creates nothing the second time', async () => {
    const fake = fakeJira();
    await createSampleProjects({ jira: fake.jira });
    const again = await createSampleProjects({ jira: fake.jira });
    expect(again.created).toEqual({ projects: 0, versions: 0, issues: 0, links: 0 });
    expect(fake.issues.length).toBe(20);
    expect(fake.related).toHaveLength(2);
  });

  it('refuses to write into a real project that already uses the key', async () => {
    const fake = fakeJira({ realProject: true });
    await expect(createSampleProjects({ jira: fake.jira })).rejects.toThrow(/already used by a project that is not a Greenlight sample/);
    expect(fake.versions).toHaveLength(0);
  });
});
