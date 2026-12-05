#!/usr/bin/env node
/**
 * Seeds requirement pages for G1: a Confluence space with requirement pages,
 * attached to GL releases as "Requirements" related work, and linked from the
 * work items that implement them. One 2.4.0 requirement is deliberately not
 * linked from any work item, so G1 fires.
 *
 * Usage (after seed-jira.mjs): node scripts/seed-requirements.mjs
 * Uses the same .env as seed-jira.mjs. Idempotent: re-running reuses pages and links.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
for (const line of existsSync(join(here, '..', '.env')) ? readFileSync(join(here, '..', '.env'), 'utf8').split('\n') : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
}
const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Set JIRA_SITE, JIRA_EMAIL and JIRA_API_TOKEN in greenlight/.env');
  process.exit(1);
}
const base = JIRA_SITE.replace(/\/$/, '');
const auth = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
const statePath = join(here, '.seed-state.json');
if (!existsSync(statePath)) {
  console.error('Run scripts/seed-jira.mjs first.');
  process.exit(1);
}
const { keys } = JSON.parse(readFileSync(statePath, 'utf8'));

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const SPACE = { key: 'GLREQ', name: 'Greenlight Demo Requirements' };

/** Requirement pages per release; `linkedFrom` are seed ids of the implementing work items. */
const REQUIREMENTS = [
  {
    version: '2.3.0',
    title: 'REQ: One-page checkout',
    body: 'Customers complete checkout on a single page with inline validation.',
    linkedFrom: ['230-1', '230-2'],
  },
  {
    version: '2.4.0',
    title: 'REQ: Save cards for later',
    body: 'Returning customers can save a tokenised card and reuse it at checkout.',
    linkedFrom: ['240-7'],
  },
  {
    version: '2.4.0',
    title: 'REQ: Refunds in order history',
    body: 'Customers can see refund status and request a refund from order details.',
    linkedFrom: ['240-5', '240-9'],
  },
  {
    // Confluence-only: found by its labels (requirements + release-gl-2-4-0), not listed in the release's related work.
    version: '2.4.0',
    title: 'REQ: Gift card balance check',
    body: 'Customers can check a gift card balance before paying.',
    linkedFrom: ['240-2'],
    confluenceOnly: true,
  },
  {
    version: '2.4.0',
    title: 'REQ: Buy now, pay later',
    body: 'Offer a pay-later option at checkout. (Seeded with no linked work item, so Greenlight rule G1 flags it.)',
    linkedFrom: [],
  },
];

// ---- Confluence space and pages ----
let space = await api('GET', `/wiki/rest/api/space/${SPACE.key}`);
if (!space) {
  space = await api('POST', '/wiki/rest/api/space', { key: SPACE.key, name: SPACE.name });
  console.log(`Created Confluence space ${SPACE.key}`);
}

async function ensurePage(title, text) {
  const found = await api('GET', `/wiki/rest/api/content?spaceKey=${SPACE.key}&title=${encodeURIComponent(title)}&expand=version`);
  let page = found?.results?.[0];
  if (!page) {
    page = await api('POST', '/wiki/rest/api/content', {
      type: 'page',
      title,
      space: { key: SPACE.key },
      body: { storage: { value: `<p>${text}</p><p><em>Seeded demo data for Greenlight.</em></p>`, representation: 'storage' } },
    });
    console.log(`Created page "${title}"`);
  }
  return { url: `${base}/wiki${page._links.webui}`, id: page.id };
}

/** Confluence label for a release, as Greenlight expects: project GL, "2.4.0" -> "release-gl-2-4-0". */
const slug = (text) => text.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
const releaseLabel = (projectKey, name) => `release-${slug(projectKey)}-${slug(name)}`;
/** The unqualified label older versions used ("release-2-4-0"): removed so projects do not share pages. */
const oldReleaseLabel = (name) => `release-${slug(name)}`;

async function ensureLabels(pageId, names) {
  await api('POST', `/wiki/rest/api/content/${pageId}/label`, names.map((name) => ({ prefix: 'global', name })));
}

// ---- Versions ----
const versions = await api('GET', '/rest/api/3/project/GL/versions');
const versionId = (name) => {
  const v = versions.find((x) => x.name === name);
  if (!v) throw new Error(`Version ${name} not found; run seed-jira.mjs first`);
  return v.id;
};

for (const req of REQUIREMENTS) {
  const { url, id: pageId } = await ensurePage(req.title, req.body);
  const vid = versionId(req.version);

  // Confluence labels (Greenlight's optional Confluence source): requirements + release-x-y-z.
  await ensureLabels(pageId, ['requirements', releaseLabel('GL', req.version)]);
  // Migrate: drop the old unqualified label if an earlier run added it (404 when it is not there).
  await api('DELETE', `/wiki/rest/api/content/${pageId}/label?name=${encodeURIComponent(oldReleaseLabel(req.version))}`).catch(() => undefined);

  // Release related work, category "Requirements" (Greenlight's Jira source).
  const related = (await api('GET', `/rest/api/3/version/${vid}/relatedwork`)) ?? [];
  if (!req.confluenceOnly && !related.some((r) => r.url === url)) {
    await api('POST', `/rest/api/3/version/${vid}/relatedwork`, { category: 'Requirements', title: req.title, url });
    console.log(`Linked "${req.title}" to ${req.version} as Requirements`);
  }

  // Web links from the implementing work items (globalId makes this an upsert).
  for (const id of req.linkedFrom) {
    const key = keys[id];
    await api('POST', `/rest/api/3/issue/${key}/remotelink`, { globalId: `greenlight-req:${url}`, object: { url, title: req.title } });
    console.log(`  ${key} links to "${req.title}"`);
  }
}
console.log('\nDone. Expected: 2.4.0 has 4 requirement pages (one from Confluence labels only), G1 flags "REQ: Buy now, pay later"; 2.3.0 stays Green.');
