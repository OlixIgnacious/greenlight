# Greenlight

Answers "Is this release safe to ship?" from connected context (Jira + Atlassian Teamwork Graph), records the Go / No-go decision, and later checks whether the decision was right.

Built with Atlassian Forge for Codegeist 2026. Requirements: `../GREENLIGHT_REQUIREMENTS.md`. Plan: `../GREENLIGHT_PLAN.md`.

## Layout

```
src/domain/     pure TypeScript: types, rule config, rules G1–G7, verdict, metrics (no Forge imports)
src/frontend/   Forge UI (project page)
src/resolvers/  Forge resolvers (thin)
test/           Vitest unit tests for the domain
docs/           DECISIONS.md, GRAPH_QUERIES.md
```

## Develop

The Forge CLI needs Node 22 or 24.

```bash
npm install
npm run check      # typecheck + lint + tests
forge lint
forge deploy --non-interactive -e development
```

Teamwork Graph queries must be registered once per app; see `docs/GRAPH_QUERIES.md`.
