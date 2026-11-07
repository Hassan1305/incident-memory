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
  'never-run': 'Not run yet',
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

  const startBackfill = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await invoke('startBackfill');
      setMessage('Backfill started. Past resolved incidents are summarized in the background; refresh this page to see progress.');
      setTimeout(load, 5000);
    } catch (e) {
      setMessage(e?.message ?? 'Could not start backfill.');
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Spinner label="Loading" />;
  const b = status.backfill ?? {};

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
        <Heading size="small">Learn from past incidents</Heading>
        <Text>
          Summarizes incidents resolved in the last 365 days (up to 300) that are not in memory yet. This runs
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
              (b.remaining ? `, ${b.remaining} still in progress.` : '.')}
          </Text>
        ) : null}
        {b.note ? <Text>{b.note}</Text> : null}
        <Inline space="space.100">
          <LoadingButton appearance="primary" isLoading={busy} onClick={startBackfill}>
            Run backfill now
          </LoadingButton>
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
