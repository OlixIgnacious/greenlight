#!/usr/bin/env node
/**
 * Seeds the Jira side of the Greenlight demo: projects GL and PAY, versions
 * 2.2.0 / 2.3.0 / 2.4.0, about 30 issues with statuses, fix/affects versions
 * and one cross-team "blocks" link. Idempotent: safe to re-run.
 *
 * Usage (from the greenlight folder):
 *   cp .env.example .env      # then fill in JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN
 *   node scripts/seed-jira.mjs
 *
 * Writes scripts/.seed-state.json (issue keys) for seed-github.mjs.
 * Needs Node 18+ (built-in fetch). Never prints the token.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, ISSUES, PROJECTS, SEED_LABEL_PREFIX, VERSIONS } from './seed-data.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// ---- .env (tiny parser: KEY=value lines) ----
const envPath = join(here, '..', '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN in greenlight/.env (see .env.example).');
  process.exit(1);
}
const base = JIRA_SITE.replace(/\/$/, '').replace(/^(?!https?:\/\/)/, 'https://');
const auth = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

const log = (msg) => console.log(msg);

// ---- Projects ----
const me = await api('GET', '/rest/api/3/myself');
const projects = {};
for (const p of PROJECTS) {
  let project = await api('GET', `/rest/api/3/project/${p.key}`);
  if (!project) {
    await api('POST', '/rest/api/3/project', {
      key: p.key,
      name: p.name,
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: me.accountId,
      assigneeType: 'UNASSIGNED',
    });
    project = await api('GET', `/rest/api/3/project/${p.key}`);
    log(`Created project ${p.key}`);
  } else {
    log(`Project ${p.key} exists`);
  }
  projects[p.key] = project;
}

// ---- Project categories (the overview's departments) ----
const existingCategories = await api('GET', '/rest/api/3/projectCategory');
const categoryIds = {};
for (const c of CATEGORIES) {
  let category = existingCategories.find((x) => x.name === c.name);
  if (!category) {
    category = await api('POST', '/rest/api/3/projectCategory', c);
    log(`Created project category ${c.name}`);
  }
  categoryIds[c.name] = category.id;
}
for (const p of PROJECTS) {
  if (p.category && projects[p.key].projectCategory?.name !== p.category) {
    await api('PUT', `/rest/api/3/project/${p.key}`, { categoryId: Number(categoryIds[p.category]) });
    log(`Set ${p.key} category to ${p.category}`);
  }
}

// ---- Versions (GL only) ----
const versions = {};
const existingVersions = await api('GET', '/rest/api/3/project/GL/versions');
for (const v of VERSIONS) {
  let version = existingVersions.find((x) => x.name === v.name);
  if (!version) {
    version = await api('POST', '/rest/api/3/version', {
      name: v.name,
      description: v.description,
      projectId: Number(projects.GL.id),
      released: v.released,
      releaseDate: v.releaseDate,
    });
    log(`Created version ${v.name}`);
  } else if (v.releaseDate && version.releaseDate !== v.releaseDate) {
    version = await api('PUT', `/rest/api/3/version/${version.id}`, { releaseDate: v.releaseDate });
    log(`Set ${v.name} release date to ${v.releaseDate}`);
  }
  versions[v.name] = version;
}

// ---- Issue types per project ----
async function issueTypeId(projectKey, wanted) {
  const meta = await api('GET', `/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const types = meta.issueTypes || meta.values || [];
  const pick = (name) => types.find((t) => t.name.toLowerCase() === name.toLowerCase() && !t.subtask);
  const type = pick(wanted) || pick('Story') || pick('Task');
  if (!type) throw new Error(`No usable issue type in ${projectKey}`);
  return type.id;
}
const typeCache = {};
async function typeId(projectKey, name) {
  const k = `${projectKey}:${name}`;
  if (!typeCache[k]) typeCache[k] = await issueTypeId(projectKey, name);
  return typeCache[k];
}

// ---- Issues ----
async function findSeeded(id) {
  const jql = encodeURIComponent(`labels = "${SEED_LABEL_PREFIX}${id}"`);
  const r = await api('GET', `/rest/api/3/search/jql?jql=${jql}&fields=status,fixVersions&maxResults=1`);
  return r.issues?.[0] ?? null;
}

async function moveTo(key, category) {
  const issue = await api('GET', `/rest/api/3/issue/${key}?fields=status`);
  const current = issue.fields.status.statusCategory.key; // new | indeterminate | done
  const target = { todo: 'new', inprogress: 'indeterminate', done: 'done' }[category];
  if (current === target) return;
  // Walk up to 3 transitions toward the target category.
  for (let step = 0; step < 3; step++) {
    const { transitions } = await api('GET', `/rest/api/3/issue/${key}/transitions`);
    const direct = transitions.find((t) => t.to.statusCategory.key === target);
    const next = direct || transitions.find((t) => t.to.statusCategory.key === 'indeterminate');
    if (!next) throw new Error(`No transition toward ${category} for ${key}`);
    await api('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: next.id } });
    if (direct) return;
  }
}

const keys = {};
for (const spec of ISSUES) {
  let issue = await findSeeded(spec.id);
  if (!issue) {
    const fields = {
      project: { key: spec.project },
      issuetype: { id: await typeId(spec.project, spec.type) },
      summary: spec.summary,
      labels: [`${SEED_LABEL_PREFIX}${spec.id}`, 'greenlight-demo'],
    };
    if (spec.version) fields.fixVersions = [{ id: versions[spec.version].id }];
    if (spec.affectsVersion) fields.versions = [{ id: versions[spec.affectsVersion].id }];
    issue = await api('POST', '/rest/api/3/issue', { fields });
    log(`Created ${issue.key}  ${spec.summary}`);
  }
  keys[spec.id] = issue.key;
  await moveTo(issue.key, spec.status);
}

// ---- Blocking links: "<blocked> is blocked by <blocker>" ----
for (const spec of ISSUES.filter((s) => s.blockedBy)) {
  const blocked = keys[spec.id];
  const blocker = keys[spec.blockedBy];
  const current = await api('GET', `/rest/api/3/issue/${blocked}?fields=issuelinks`);
  const has = current.fields.issuelinks.some((l) => l.type.name === 'Blocks' && l.inwardIssue?.key === blocker);
  if (has) continue;
  await api('POST', '/rest/api/3/issueLink', {
    type: { name: 'Blocks' },
    inwardIssue: { key: blocked },
    outwardIssue: { key: blocker },
  });
  // Jira's inward/outward naming is easy to get backwards: verify and swap if needed.
  const after = await api('GET', `/rest/api/3/issue/${blocked}?fields=issuelinks`);
  const right = after.fields.issuelinks.some((l) => l.type.name === 'Blocks' && l.inwardIssue?.key === blocker);
  if (!right) {
    const wrong = after.fields.issuelinks.find((l) => l.type.name === 'Blocks' && l.outwardIssue?.key === blocker);
    if (wrong) await api('DELETE', `/rest/api/3/issueLink/${wrong.id}`);
    await api('POST', '/rest/api/3/issueLink', {
      type: { name: 'Blocks' },
      inwardIssue: { key: blocker },
      outwardIssue: { key: blocked },
    });
  }
  log(`Linked: ${blocked} is blocked by ${blocker}`);
}

writeFileSync(join(here, '.seed-state.json'), JSON.stringify({ site: base, keys }, null, 2) + '\n');
log(`\nDone. ${Object.keys(keys).length} issues. Keys saved to scripts/.seed-state.json`);
log('Next: node scripts/seed-github.mjs (creates branches, PRs and deployments in the demo repo).');
