# End-to-end test report

**Run:** 1 Dec 2026, development environment, app version after commit `a09e1ed` plus the fixes below.
**Sites:**
- **Main:** `ashwinisharma0807` — Jira + Confluence, GitHub connected, no Rovo; demo data in GL, PAY, KAN.
- **Demo:** `one-atlas-ylwk` — Rovo demo site, fresh install, 24 sample projects, no code tool connected.

Write actions (comments, fix tickets, decisions) ran on KAN (main) and PLAT (demo) only, so the GL demo data stays as seeded.

## 1. Automated checks
| Check | Result |
|---|---|
| `npm run typecheck` | ✅ clean |
| `npm run lint` | ✅ 0 problems |
| `npm test` | ✅ 101 tests, 12 files |
| `npm run build` (Custom UI) | ✅ |
| `forge lint` | ✅ no issues |

## 2. Readiness (main site, GL)
| Scenario | Expected | Result |
|---|---|---|
| 2.3.0 via deep link `/release/10002` | GREEN; 100% / 100% / 100% | ✅ |
| 2.4.0 via deep link `/release/10003` | RED; 4 blockers (G1, G3, G5, G7), 3 warnings; 75% / 80% / 75% | ✅ |
| Evidence graph | Blockers ringed red with badges (G3, G5, G7), warnings amber (G2, G4), clean chains GL-15 → PR #14 → Production | ✅ |
| Click a node (GL-21) | Detail panel: status, G3 gap, "Open source" link | ✅ |
| List view toggle | Table of 12 items with PRs, deployments, gaps | ✅ |
| Severity filter "Warnings" | Only G2 (2) and G4 (1) | ✅ |
| Keyboard | Tab moves focus between controls with a visible focus ring | ✅ |
| G1 requirement text | Mentions "listed as a requirement" | ❌ said "labelled", **fixed** |
| G7 detail | Readable date | ❌ raw ISO timestamp, **fixed** |

## 3. History, outcomes, issue panel, settings (main site)
| Scenario | Expected | Result |
|---|---|---|
| History calibration | Green 100%, Amber 100%, Red 0%; override callout; seeded rows labelled | ✅ |
| "Check outcomes now" | "Checked 3 releases; 0 decisions updated" (idempotent) | ✅ |
| Issue panel on GL-23 | RED, 4 blockers / 3 warnings, its G5 gap, "Open 2.4.0 in Greenlight" | ✅ |
| Issue panel on GL-21 → button | Opens `/release/10003` on 2.4.0 | ✅ |
| Issue panel on PAY-1 (no fix version) | "Not in a release" | ✅, but didn't say it blocks GL 2.4.0 → **added** a "blocking another team's release" notice |
| Settings page | All 7 rules, help text, dev-only demo section | ✅ (validation and restore tested earlier) |

## 4. Decision, write-back, CI gate (main site, KAN "0.1 Greenlight test")
| Scenario | Expected | Result |
|---|---|---|
| `check-ship` before any written decision | exit 1, "no Greenlight decision recorded" | ✅ |
| Record **Go** on a Green release | Reason optional; "saved to the Jira project…" | ✅ |
| `check-ship` after Go | exit 0, "Go (verdict GREEN, 0 blockers, 0 warnings)" | ✅ |
| `check-ship` unknown version | exit 2 | ✅ |
| `check-ship` after No-go (demo site, PLAT Alpha) | exit 1 | ✅ |

## 5. Demo site (fresh install, Rovo)
| Scenario | Expected | Result |
|---|---|---|
| Jira-only mode (no code tool) | Banner + n/a code metrics, no false G2–G4 | ✅ |
| Epic mode (PLAT-2) | Picker under "Epics"; AMBER from stale children | ✅ |
| Rovo agent "Greenlight", "How good are our ship decisions?" | Infers PLAT from page, lists Alpha decisions, says outcomes pending | ✅ |
| Rovo agent, epic readiness | Matches the page (verified earlier) | ✅ |
| Create fix ticket | Task in release, label, "Relates" link | ✅ (PLAT-33510) |
| Notify owners, repeat | Comments with assignee mention; repeat posts nothing | ✅ |
| Notify owners, then reload | Stale items stay stale | ❌ Greenlight's own comments reset Jira "updated", so Alpha's 4 stale warnings vanished → **fixed** (see below); re-tested on Beta: still AMBER after notifying, while Jira shows updated "1 minute ago" |

## 6. Scheduled job, performance
| Scenario | Result |
|---|---|
| Daily outcome trigger | ⏳ No run in logs yet (~10 h after install). It uses the same `refreshOutcomes` code that the button exercises. Re-check `forge logs` after 24 h. |
| Large release (PLAT Beta: 10,809 issues) | Loads in about 5–10 s including Jira's page (skeleton shown meanwhile), checking the 500-item cap |
| Release over 500 items | ❌ Silently checked only the first 500 → **fixed**: banner "checked the first 500 of about 10,809 work items" |

## Fixes made during this run
1. **G1 wording** reflects Related work + Confluence sources.
2. **Greenlight's own writes no longer hide stale items.** Before commenting on or linking to an issue, the backend records the issue's previous "updated" time (KVS `touches:<project>`). Evaluation ignores an update that's only Greenlight's own (10-minute grace); real activity still wins. Unit tested (`test/touches.test.ts`) and verified live.
3. **Large releases** show an honest "first 500 of about N" banner.
4. **Issue panel** on an unfinished issue that blocks another project's release now says so (the other side of G5).
5. **G7 detail** uses a readable date.

## Not covered / known limits
- No Rovo on the main site, so Rovo was tested on the demo site only.
- The Confluence label source was tested on the main site only (the demo site has no Confluence install of the app).
- Notify, fix tickets and write-back were not run on GL, on purpose, to keep the demo data unchanged.
- The graph shows requirement pages only in the gap list, not as graph nodes.
- Accessibility: keyboard focus checked; no formal contrast audit.
