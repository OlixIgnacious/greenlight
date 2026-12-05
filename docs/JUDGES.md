# Judge instructions: try Greenlight in about 10 minutes

Greenlight answers "is this release safe to ship?" for a Jira release, records the team's Go / No-go decision, and later checks whether the decision was right.

**You need:** a Jira Cloud site where you are an administrator. Nothing else. No GitHub, no API token, no setup script.

## 1. Install

Open the installation link (Devpost submission page, "Try it out"), choose your Jira site and accept the permissions.
Optional: also install it in Confluence on the same site (the install page offers it). Greenlight then also reads Confluence requirement pages. Skipping this changes nothing below.

## 2. Create the sample data (1 minute)

1. In Jira open **Apps → Greenlight overview**.
2. Scroll to the bottom, open **Sample data**, press **Create sample projects**. (On a site with no releases yet the same card is shown at the top.)
3. Wait about a minute. Greenlight creates two small projects (`GLS` Checkout Web and `GLP` Payments, a different team), five releases and 20 work items, loads three past ship decisions, and opens release **2.4.0**.

It needs Jira administrator permission, because it creates projects. It is safe to press twice. Delete the projects `GLS` and `GLP` when you are done.

## 3. What to look at

| Step | Where | What you should see |
|---|---|---|
| **Verdict** | The page that opened (project **GLS → Greenlight**) | **RED, not safe to ship**, with the reasons: a requirement no work item implements (G1), an item blocked by the other team (G5), and scope added after the freeze (G7). Each gap links to its source. |
| **Honest about missing data** | Banner under the verdict | "No pull requests or deployments are linked…" The sample has no code tool, so Greenlight runs in Jira-only mode and says which checks it skipped (no false gaps). Connect GitHub, Bitbucket or GitLab to Jira to enable the code checks (G2 to G4). |
| **Evidence graph** | Below the metrics | Other team's blocker → work item → pull request → deployment. Blockers are ringed red with a rule badge; the **List** toggle is the accessible alternative. |
| **Act on gaps** | **Gaps** section | **Notify owners** (one Jira comment per affected issue) and **Create fix ticket** (a linked task in the release). Both are explicit buttons and never repeat. |
| **Decision with a reason** | **Decision** card | Choose **Go**. Because the verdict is Red, a reason is required, and you are told it needs approval. |
| **Approvals** | Same card, then **Apps → Greenlight overview → Waiting for approval** | The decision shows **Waiting for approval** and does not count. By default nobody can approve their own decision. On a one-person site: **GLS → Project settings → Apps → Greenlight → Decision approvals**, turn off *Approvers cannot approve their own decisions*, save, then approve from the overview. |
| **CI gate** | `node scripts/check-ship.mjs GLS 2.4.0` (optional) | Exit 1 while waiting for approval or with no decision, exit 0 once approved. It reads the decision Greenlight wrote to the Jira project. Needs `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_API_TOKEN`. |
| **History and calibration** | **GLS → Greenlight → History** | Past decisions labelled "Seeded demo data", and how often decisions on Green, Amber and Red verdicts went well. The Go-on-Red decision for 2.2.0 went bad because bugs were filed after release. |
| **Overview for leaders** | **Apps → Greenlight overview** | Upcoming releases and their verdicts, who is blocking whom across teams, decisions waiting for approval, what shipped and how it went, and decision quality per department and quarter. Also available as the Jira dashboard gadget **Greenlight release readiness**. |
| **Issue panel** | Open any work item in `GLS`, click the **Apps** icon under the title, choose **Greenlight** | Jira hides a newly installed app's panel until it is opened once. It shows the release verdict and the gaps that involve this item. On the blocking item in `GLP` it warns that it holds up another team's release. |
| **Settings** | **Project settings → Apps → Greenlight** | The rule thresholds (stale days, warnings before Amber, production environment names, scope-creep limit) and who may decide or approve. |
| **Rovo agent** | Open the Greenlight page for release 2.4.0 of `GLS`, then **Ask Rovo → agent picker → Greenlight** (needs Rovo on the site) | Ask "What is blocking this release?". The agent reads the page, calls Greenlight's tools and answers from the same rule engine: RED, with the G1, G5 and G7 blockers and a link to each item. It cannot record decisions, by design. |
| **MCP tools** (optional) | Not part of this tour | The same three read-only actions (`get-release-readiness`, `list-release-gaps`, `get-decision-history`) are also declared as Atlassian MCP tools. The Rovo agent above uses these actions, so that is the way to try them. `docs/skill.md` tells external agents when to use them. |

## 4. Design choices worth knowing

- **Rules decide, AI explains.** The verdict is a pure function of the evidence (`src/domain/evaluate.ts`). The same data always gives the same answer, and the Rovo agent only puts tool output into words.
- **Runs entirely on Atlassian.** No egress, no external AI. Data is read as the viewing user, so Jira permissions are respected.
- **Teamwork Graph.** Pull requests and deployments come from a persisted Cypher query (`greenlight_releaseDevArtifacts`) through the Teamwork Graph, as the viewing user (the graph does not allow app-level calls). Jira REST supplies releases, issues and links.
- **Least privilege.** Each scope is justified in `manifest.yml`. Project creation uses narrow granular scopes and is used only by the sample-data button.
- **Privacy.** Only ids, keys, timestamps, settings and decision reasons are stored. A weekly job reports stored account ids to Atlassian's personal data reporting API and erases closed accounts.

## 5. Known limits

- The sample data is Jira-only. Code checks need a connected code tool and Atlassian's deployment events.
- "Merged but not deployed" (G3) compares times, because the Teamwork Graph links pull requests and deployments to issues, not commits. It is labelled "checked by time".
- Releases are capped at 500 work items per check and the page says so.
- The Teamwork Graph API is in Preview.
