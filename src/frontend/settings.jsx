/**
 * Greenlight settings (FR-10): rule configuration per project, plus decision
 * approvals (who may record a ship decision, which decisions need a second
 * person's approval, and who approves). Shown in the project's settings (only
 * project admins can open it); the resolvers check the admin permission again
 * before saving and validate every value.
 *
 * Plain controlled fields: UI Kit's useForm has no way to load saved values
 * into the form after it renders.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Heading,
  HelperMessage,
  Inline,
  Label,
  RadioGroup,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  Toggle,
  User,
  UserGroup,
  UserPicker,
  xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

const toForm = (c) => ({
  staleDays: String(c.staleDays),
  warningThreshold: String(c.warningThreshold),
  codeItemTypes: c.codeItemTypes.join(', '),
  productionEnvNames: c.productionEnvNames.join(', '),
  scopeCreepPercent: String(Math.round(c.scopeCreepBlockerRatio * 100)),
  requirementLabel: c.requirementLabel,
  outcomeWindowDays: String(c.outcomeWindowDays),
});

const list = (s) =>
  String(s)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const fromForm = (f) => ({
  staleDays: Number(f.staleDays),
  warningThreshold: Number(f.warningThreshold),
  codeItemTypes: list(f.codeItemTypes),
  productionEnvNames: list(f.productionEnvNames),
  scopeCreepBlockerRatio: Number(f.scopeCreepPercent) / 100,
  requirementLabel: String(f.requirementLabel).trim(),
  outcomeWindowDays: Number(f.outcomeWindowDays),
});

const FIELDS = [
  { name: 'staleDays', label: 'Stale after (days)', help: 'An unfinished item with no update for longer than this is stale (G6); an in-progress item without code is flagged (G2b).' },
  { name: 'warningThreshold', label: 'Warnings before Amber', help: 'With no blockers, this many warnings turn the verdict Amber.' },
  { name: 'codeItemTypes', label: 'Issue types that need code', help: 'Comma-separated. Done items of these types without a pull request are flagged (G2).' },
  { name: 'productionEnvNames', label: 'Production environment names', help: 'Comma-separated. Deployments to these environments count as production (G3).' },
  { name: 'scopeCreepPercent', label: 'Scope creep blocker (%)', help: 'Adding more than this share of the frozen scope makes G7 a blocker instead of a warning.' },
  { name: 'outcomeWindowDays', label: 'Outcome window (days)', help: 'After a release ships, a ship decision counts as good if no new bugs, incidents or failed deployments appear for this many days.' },
  { name: 'requirementLabel', label: 'Requirements category', help: 'Requirement pages for G1 are a release’s Related work links in this category, plus (if Greenlight is installed in Confluence) pages labelled with this category and the release, e.g. requirements + release-gl-2-4-0 (project key, then release). Each must be linked from at least one work item in the release.' },
];

const fieldBox = xcss({ maxWidth: '480px' });

const APPROVAL_RULES = [
  { name: 'approvalRule', value: 'ship_on_red', label: 'Shipping against a Red verdict (recommended)' },
  { name: 'approvalRule', value: 'ship_not_green', label: 'Any ship decision that is not on a Green verdict' },
  { name: 'approvalRule', value: 'none', label: 'Never' },
];

/** UserPicker's onChange gives one user, a list, or nothing: always return account ids. */
const accountIds = (value) => (Array.isArray(value) ? value : value ? [value] : []).map((u) => u.id).filter(Boolean);

/** Read-only list of people (for viewers who cannot edit). */
const People = ({ ids, empty }) =>
  ids.length === 0 ? (
    <Text>{empty}</Text>
  ) : (
    <UserGroup>
      {ids.map((id) => (
        <User key={id} accountId={id} />
      ))}
    </UserGroup>
  );

/**
 * Decision approvals. Saved separately from the rules so either can change
 * without touching the other.
 */
const Approvals = ({ projectKey, initial, canEdit }) => {
  const [gov, setGov] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await invoke('saveGovernance', { projectKey, governance: gov });
      setNotice(r.ok ? { ok: true, text: 'Approval settings saved.' } : { ok: false, text: r.problems.join(' ') });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading as="h3">Decision approvals</Heading>
      <Text>
        Control who can record a Go / No-go decision, and which risky decisions need a second person to approve them before they count.
        Until approved, the decision written to Jira says shipping is not allowed, so a deploy pipeline using check-ship stops.
      </Text>
      {notice && (
        <SectionMessage appearance={notice.ok ? 'success' : 'error'}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}
      <Box xcss={fieldBox}>
        {canEdit ? (
          <UserPicker
            label="Who can record decisions"
            name="deciders"
            isMulti
            defaultValue={gov.deciders}
            description="Leave empty to let anyone who can see the project record decisions."
            onChange={(v) => setGov((g) => ({ ...g, deciders: accountIds(v) }))}
          />
        ) : (
          <Stack space="space.050">
            <Label labelFor="gl-deciders">Who can record decisions</Label>
            <People ids={gov.deciders} empty="Anyone who can see the project." />
          </Stack>
        )}
      </Box>
      <Box xcss={fieldBox}>
        <Stack space="space.050">
          <Label labelFor="gl-approval-rule">When is approval needed?</Label>
          <RadioGroup
            name="approvalRule"
            options={APPROVAL_RULES}
            value={gov.approvalRule}
            isDisabled={!canEdit || busy}
            onChange={(e) => setGov((g) => ({ ...g, approvalRule: e.target.value }))}
          />
          <HelperMessage>No-go never needs approval: being cautious is always allowed.</HelperMessage>
        </Stack>
      </Box>
      <Box xcss={fieldBox}>
        {canEdit ? (
          <UserPicker
            label="Approvers"
            name="approvers"
            isMulti
            defaultValue={gov.approvers}
            description="Leave empty to let project administrators approve."
            onChange={(v) => setGov((g) => ({ ...g, approvers: accountIds(v) }))}
          />
        ) : (
          <Stack space="space.050">
            <Label labelFor="gl-approvers">Approvers</Label>
            <People ids={gov.approvers} empty="Project administrators." />
          </Stack>
        )}
      </Box>
      <Inline space="space.100" alignBlock="center">
        <Toggle
          id="gl-separate-approver"
          isChecked={gov.separateApprover}
          isDisabled={!canEdit || busy}
          onChange={(e) => setGov((g) => ({ ...g, separateApprover: e.target.checked }))}
        />
        <Label labelFor="gl-separate-approver">Approvers cannot approve their own decisions</Label>
      </Inline>
      {canEdit && (
        <Inline>
          <Button appearance="primary" onClick={save} isDisabled={busy}>
            Save approval settings
          </Button>
        </Inline>
      )}
    </Stack>
  );
};

const App = () => {
  const [projectKey, setProjectKey] = useState(null);
  const [state, setState] = useState({ status: 'loading' });
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const ctx = await view.getContext();
      const key = ctx.extension?.project?.key;
      setProjectKey(key);
      const result = await invoke('getSettings', { projectKey: key });
      setForm(toForm(result.config));
      setState({ status: 'ready', canEdit: result.canEdit, governance: result.governance, demoAvailable: result.demoAvailable === true });
    })().catch((e) => setState({ status: 'error', message: String(e?.message || e) }));
  }, []);

  // DEMO DATA: wipe recorded decisions so the demo can start again.
  const resetDemo = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await invoke('resetDemoData', { projectKey });
      const problem = r.propertyErrors?.length ? ` Could not remove some pipeline properties: ${r.propertyErrors[0]}` : '';
      setNotice({
        ok: !problem,
        text: `Removed ${r.decisionsRemoved} decision(s) and ${r.propertiesRemoved} pipeline property(ies) cleared. Releases now start with no decision.${problem}`,
      });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  // DEMO DATA (demo projects only): see src/demo/demoHistory.ts.
  const seedDemo = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await invoke('seedDemoHistory', { projectKey });
      const parts = [
        r.decisionsWritten.length ? `Wrote seeded decisions for ${r.decisionsWritten.join(', ')}.` : 'No new decisions written.',
        r.skipped.length ? `Already seeded: ${r.skipped.join(', ')}.` : '',
        `2.4.0 scope: ${r.baseline}.`,
        `Outcomes updated: ${r.outcomesUpdated}.`,
        r.missingVersions.length ? `Missing versions (run scripts/seed-jira.mjs): ${r.missingVersions.join(', ')}.` : '',
      ];
      setNotice({ ok: r.missingVersions.length === 0, text: parts.filter(Boolean).join(' ') });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('saveSettings', { projectKey, config: fromForm(form) });
      setNotice(
        result.ok
          ? { ok: true, text: 'Settings saved. Refresh Greenlight to apply them.' }
          : { ok: false, text: result.problems.join(' ') },
      );
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('resetSettings', { projectKey });
      setForm(toForm(result.config));
      setNotice({ ok: true, text: 'Defaults restored.' });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  if (state.status === 'loading') return <Spinner label="Loading settings" />;
  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Settings could not load">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Text>Rules Greenlight uses to judge releases in this project. The verdict is always computed from these rules, never by AI.</Text>
      {!state.canEdit && (
        <SectionMessage appearance="information" title="Read only">
          <Text>Only project administrators can change these settings.</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance={notice.ok ? 'success' : 'error'}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}
      {FIELDS.map((f) => (
        <Box key={f.name} xcss={fieldBox}>
          <Stack space="space.050">
            <Label labelFor={`gl-${f.name}`}>{f.label}</Label>
            <Textfield
              id={`gl-${f.name}`}
              value={form[f.name]}
              isDisabled={!state.canEdit || busy}
              onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
            />
            <HelperMessage>{f.help}</HelperMessage>
          </Stack>
        </Box>
      ))}
      {state.canEdit && state.demoAvailable && (
        <SectionMessage appearance="discovery" title="Demo data (demo projects only)">
          <Stack space="space.100">
            <Text>
              Loads labelled past ship decisions for releases 2.0.0, 2.1.0 and 2.2.0 and a backdated scope freeze for 2.4.0, for the demo.
              Outcomes are then computed from real Jira data. Shown only in projects created by scripts/seed-jira.mjs (their issues carry the
              greenlight-demo label), never in a real project.
            </Text>
            <Inline>
              <Button onClick={seedDemo} isDisabled={busy}>
                Load demo history
              </Button>
              <Button onClick={resetDemo} isDisabled={busy}>
                Reset demo data
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      )}
      {state.canEdit && (
        <ButtonGroup>
          <Button appearance="primary" onClick={save} isDisabled={busy}>
            Save
          </Button>
          <Button appearance="subtle" onClick={restore} isDisabled={busy}>
            Restore defaults
          </Button>
        </ButtonGroup>
      )}
      <Approvals projectKey={projectKey} initial={state.governance} canEdit={state.canEdit} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
