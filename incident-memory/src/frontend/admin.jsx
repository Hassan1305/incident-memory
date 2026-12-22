import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Heading,
  Inline,
  Link,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const BACKFILL_LABEL = {
  'never-run': 'Waiting to start (about a minute after install)',
  running: 'Running',
  done: 'Done',
};

const Admin = () => {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = () => invoke('getAdminStatus').then(setStatus).catch((e) => setMessage(e?.message ?? 'Could not load status.'));

  useEffect(() => {
    load();
  }, []);

  const startBackfill = async (resummarize = false) => {
    setBusy(true);
    setMessage(null);
    try {
      const before = status?.backfill?.startedAt ?? null;
      await invoke('startBackfill', { resummarize });
      setMessage(
        resummarize
          ? 'Re-summarize started. Basic summaries are rebuilt with the LLM in the background.'
          : 'Backfill started. Past resolved incidents are summarized in the background.'
      );
      // Poll for up to ~2 minutes until the new run (and its summaries) show up.
      for (let i = 0; i < 24; i += 1) {
        await new Promise((r) => setTimeout(r, 5000));
        const next = await invoke('getAdminStatus');
        setStatus(next);
        if (next?.backfill?.startedAt !== before && next?.backfill?.state === 'done') {
          setMessage(null);
          break;
        }
      }
    } catch (e) {
      setMessage(e?.message ?? 'Could not start backfill.');
    } finally {
      setBusy(false);
    }
  };

  const sendTestAlert = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke('sendTestAlert');
      setMessage(res.sent ? `Test alert sent by Jira email, about ${res.issueKey}.` : res.reason);
    } catch (e) {
      setMessage(e?.message ?? 'Could not send the test alert.');
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Spinner label="Loading" />;
  const b = status.backfill ?? {};
  const s = status.spend ?? {};

  return (
    <Stack space="space.200">
      <Heading size="medium">Incident Memory</Heading>
      <Text>
        Incident Memory remembers resolved incidents (what failed, the root cause, the fix and who fixed it) and
        shows similar past incidents and recent changes on every new incident.
      </Text>

      <Inline space="space.100" alignBlock="center">
        <Strong>Memories saved:</Strong>
        <Lozenge appearance="success">{String(status.memoriesSaved)}</Lozenge>
        <Strong>Teamwork Graph connector:</Strong>
        <Lozenge appearance={status.graphConnected ? 'success' : 'default'}>
          {status.graphConnected ? 'Connected' : 'Not connected'}
        </Lozenge>
      </Inline>

      <Stack space="space.100">
        <Heading size="small">AI spend this month</Heading>
        {s.stopped ? (
          <SectionMessage appearance="error">
            <Text>{`AI is paused: spend reached the $${s.stopUsd} limit. It resumes next month. The app keeps working with basic summaries and keyword matching.`}</Text>
          </SectionMessage>
        ) : s.usd >= s.alertUsd ? (
          <SectionMessage appearance="warning">
            <Text>{`Spend passed the $${s.alertUsd} alert. AI stops automatically at $${s.stopUsd}.`}</Text>
          </SectionMessage>
        ) : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={s.stopped ? 'removed' : s.switchedOn ? 'success' : 'default'}>
            {s.stopped ? 'Paused' : s.switchedOn ? 'AI on' : 'AI off'}
          </Lozenge>
          <Text>{`About $${(s.usd ?? 0).toFixed(2)} of Forge LLM (${s.calls ?? 0} calls). Email alert at $${s.alertUsd}, AI stops at $${s.stopUsd}.`}</Text>
        </Inline>
        <Text>
          {`Alerts are emailed by Jira to the ${s.recipients ?? 0} admin(s) who opened this page. Limits are Forge variables LLM_ALERT_USD and LLM_STOP_USD.`}
        </Text>
        <Inline space="space.100">
          <LoadingButton appearance="subtle" isLoading={busy} onClick={sendTestAlert}>
            Send test alert
          </LoadingButton>
        </Inline>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Setup check</Heading>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={status.setup?.incidentTypes?.length ? 'success' : 'removed'}>
            {status.setup?.incidentTypes?.length ? 'Ready' : 'Missing'}
          </Lozenge>
          <Text>
            {status.setup?.incidentTypes?.length
              ? `Incident issue types: ${status.setup.incidentTypes.join(', ')}`
              : 'No incident issue type yet. Create a Jira Service Management project from an IT service management template; it adds an "Incident" type.'}
          </Text>
        </Inline>
        {status.setup?.resolutions ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={status.setup.resolutions.length ? 'success' : 'removed'}>
              {status.setup.resolutions.length ? 'Ready' : 'Missing'}
            </Lozenge>
            <Text>
              {status.setup.resolutions.length
                ? `Resolutions: ${status.setup.resolutions.join(', ')}`
                : 'No resolutions on this site yet, so Jira may not let you resolve incidents. Add one named "Done" under Settings (gear icon) > Work items > Resolutions.'}
            </Text>
          </Inline>
        ) : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={status.setup?.changeTypes?.length ? 'success' : 'default'}>
            {status.setup?.changeTypes?.length ? 'Ready' : 'Optional'}
          </Lozenge>
          <Text>
            {status.setup?.changeTypes?.length
              ? `Change tickets: ${status.setup.changeTypes.join(', ')}. Shown under "What changed" when they start in the 24 h before an incident.`
              : 'No Change ticket type. "What changed" still lists Jira releases from the 24 h before an incident. Change tickets come with the full IT service management template.'}
          </Text>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance="default">Info</Lozenge>
          <Text>
            Incidents count as resolved when they get a resolution or move to a Done status. Write what you tried in
            comments; the summary is built from them.
          </Text>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance="default">Info</Lozenge>
          <Text>The "Incident Memory" Rovo agent needs Rovo to be turned on for this site.</Text>
        </Inline>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Learn from past incidents</Heading>
        <Text>
          Summarizes incidents resolved in the last 365 days (up to 50) that are not in memory yet. This runs
          automatically once after install. Existing tickets are not commented on.
        </Text>
        <Inline space="space.100" alignBlock="center">
          <Text>Status:</Text>
          <Lozenge appearance={b.state === 'done' ? 'success' : b.state === 'running' ? 'inprogress' : 'default'}>
            {BACKFILL_LABEL[b.state] ?? b.state}
          </Lozenge>
          {b.startedAt ? <Text>{`last run ${b.startedAt.slice(0, 16).replace('T', ' ')} UTC (${b.trigger})`}</Text> : null}
        </Inline>
        {b.found != null ? (
          <Text>
            {`Found ${b.found} resolved incidents, ${b.alreadySaved ?? 0} already saved, ${b.queued} queued for summary` +
              (b.resummarized ? ` (${b.resummarized} re-summarized)` : '') +
              (b.remaining ? `, ${b.remaining} still in progress.` : '.')}
          </Text>
        ) : null}
        {b.note ? <Text>{b.note}</Text> : null}
        {status.heuristicCount ? (
          <Text>
            {`${status.heuristicCount} memories use a basic summary (saved while the LLM was off or failed).` +
              (status.llmEnabled ? '' : ' Turn the LLM on to improve them.')}
          </Text>
        ) : null}
        <Inline space="space.100">
          <LoadingButton appearance="primary" isLoading={busy} onClick={() => startBackfill(false)}>
            Run backfill now
          </LoadingButton>
          {status.heuristicCount && status.llmEnabled ? (
            <LoadingButton appearance="default" isLoading={busy} onClick={() => startBackfill(true)}>
              {`Re-summarize ${status.heuristicCount} basic summaries`}
            </LoadingButton>
          ) : null}
          <LoadingButton appearance="subtle" isLoading={false} onClick={load}>
            Refresh status
          </LoadingButton>
        </Inline>
      </Stack>

      {message ? (
        <SectionMessage appearance="information">
          <Text>{message}</Text>
        </SectionMessage>
      ) : null}

      {status.latest?.length ? (
        <Stack space="space.050">
          <Heading size="small">Most recently resolved in memory</Heading>
          {status.latest.map((r) => (
            <Inline key={r.issueKey} space="space.100">
              <Link href={`/browse/${r.issueKey}`}>{r.issueKey}</Link>
              <Text>{r.title}</Text>
            </Inline>
          ))}
        </Stack>
      ) : null}

      {!status.graphConnected ? (
        <SectionMessage appearance="information" title="Optional: make memories searchable in Rovo">
          <Text>
            An organization admin can connect the Incident Memory Teamwork Graph connector in Atlassian Administration:
            Apps, Sites, your site, Connected apps, Incident Memory, Connections, Connect.
          </Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Admin />
  </React.StrictMode>
);
