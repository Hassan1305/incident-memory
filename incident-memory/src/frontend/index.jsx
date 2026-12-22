import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Heading,
  Inline,
  Link,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  User,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const browse = (key) => `/browse/${key}`;

const confidenceLozenge = (confidence) => {
  if (confidence == null) return <Lozenge>keyword match</Lozenge>;
  const pct = Math.round(confidence * 100);
  const appearance = pct >= 85 ? 'success' : pct >= 65 ? 'inprogress' : 'default';
  return <Lozenge appearance={appearance}>{`${pct}% match`}</Lozenge>;
};

const riskAppearance = (risk) => {
  const r = (risk ?? '').toLowerCase();
  if (r === 'critical' || r === 'high') return 'removed';
  if (r === 'medium') return 'moved';
  return 'default';
};

const hoursLabel = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min before` : `${Math.round(h)} h before`);

const FixedBy = ({ name, accountId }) =>
  accountId ? <User accountId={accountId} /> : <Text>{name || 'Not recorded'}</Text>;

const FailedList = ({ items }) =>
  items?.length ? (
    <List type="unordered">
      {items.map((f, i) => (
        <ListItem key={i}>
          <Text>{f}</Text>
        </ListItem>
      ))}
    </List>
  ) : (
    <Text>None recorded.</Text>
  );

const MatchCard = ({ m }) => (
  <Box padding="space.150" backgroundColor="color.background.neutral" xcss={{ borderRadius: 'border.radius' }}>
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Link href={browse(m.issueKey)}>{m.issueKey}</Link>
        <Strong>{m.title}</Strong>
        {confidenceLozenge(m.confidence)}
      </Inline>
      {m.reason ? <Text>{`Why similar: ${m.reason}`}</Text> : null}
      <Text>
        <Strong>Tried and failed</Strong>
      </Text>
      <FailedList items={m.triedAndFailed} />
      <Text>
        <Strong>Root cause: </Strong>
        {m.rootCause}
      </Text>
      <Text>
        <Strong>Fix: </Strong>
        {m.fix}
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Text>
          <Strong>Fixed by:</Strong>
        </Text>
        <FixedBy name={m.fixedBy} accountId={m.fixedByAccountId} />
        {m.resolved ? <Text>{`resolved ${m.resolved}`}</Text> : null}
      </Inline>
    </Stack>
  </Box>
);

const ChangesSection = ({ analysis }) => (
  <Stack space="space.100">
    <Heading size="small">{`What changed in the ${analysis.windowHours} h before`}</Heading>
    {analysis.changes.length === 0 ? (
      <Text>No change tickets or Jira releases found in that window.</Text>
    ) : (
      analysis.changes.map((c) => (
        <Inline key={`${c.source}-${c.key}-${c.title}`} space="space.100" alignBlock="center" shouldWrap>
          <Link href={c.path ?? browse(c.key)}>{c.key}</Link>
          <Text>{c.title}</Text>
          <Lozenge appearance="inprogress">
            {c.dateOnly ? `released ${c.releaseDate}` : hoursLabel(c.hoursBefore)}
          </Lozenge>
          {c.risk ? <Lozenge appearance={riskAppearance(c.risk)}>{`${c.risk} risk`}</Lozenge> : null}
          {c.owner ? <Text>{c.owner}</Text> : null}
        </Inline>
      ))
    )}
    {analysis.changes.length > 0 ? (
      <Text>Changes are candidates to check, not proven causes.</Text>
    ) : null}
  </Stack>
);

const SavedMemory = ({ memory }) => (
  <SectionMessage appearance="success" title="Saved to Incident Memory">
    <Stack space="space.100">
      <Text>
        <Strong>Symptom: </Strong>
        {memory.symptom}
      </Text>
      <Text>
        <Strong>Tried and failed</Strong>
      </Text>
      <FailedList items={memory.triedAndFailed} />
      <Text>
        <Strong>Root cause: </Strong>
        {memory.rootCause}
      </Text>
      <Text>
        <Strong>Fix: </Strong>
        {memory.fix}
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Text>
          <Strong>Fixed by:</Strong>
        </Text>
        <FixedBy name={memory.fixedBy} accountId={memory.fixedByAccountId} />
      </Inline>
    </Stack>
  </SectionMessage>
);

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    invoke('getPanel')
      .then(setData)
      .catch((e) => setError(e?.message ?? 'Could not load Incident Memory.'));
  }, []);

  // Analysis runs in the background; poll until a newer result is cached.
  const refresh = async () => {
    setRefreshing(true);
    setError(null);
    setNotice(null);
    const before = data?.analysis?.computedAt ?? null;
    try {
      const res = await invoke('refreshAnalysis');
      if (res?.error) {
        setError(res.error);
        return;
      }
      if (res?.recent) {
        // Analyzed in the last couple of minutes; show that result instead of re-running.
        setData(await invoke('getPanel'));
        setNotice('Already up to date. This was analyzed less than 2 minutes ago.');
        return;
      }
      for (let i = 0; i < 30; i += 1) {
        await new Promise((r) => setTimeout(r, 4000));
        const next = await invoke('getPanel');
        if (next?.analysis?.computedAt && next.analysis.computedAt !== before) {
          setData(next);
          return;
        }
      }
      setError('Still analyzing. Reopen the panel in a minute.');
    } catch (e) {
      setError(e?.message ?? 'Analysis failed. Try again.');
    } finally {
      setRefreshing(false);
    }
  };

  if (error && !data) {
    return <SectionMessage appearance="error" title="Incident Memory">{<Text>{error}</Text>}</SectionMessage>;
  }
  if (!data) return <Spinner label="Loading past incidents" />;

  if (!data.isIncident) {
    return (
      <SectionMessage appearance="information" title="Not an incident">
        <Text>{`Incident Memory works on incident tickets. This is a "${data.typeName}".`}</Text>
      </SectionMessage>
    );
  }

  const { analysis, memory } = data;
  return (
    <Stack space="space.200">
      {notice ? (
        <SectionMessage appearance="information">
          <Text>{notice}</Text>
        </SectionMessage>
      ) : null}
      {error ? (
        <SectionMessage appearance="warning">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      {memory ? <SavedMemory memory={memory} /> : null}

      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="small">Similar past incidents</Heading>
          <LoadingButton appearance="subtle" isLoading={refreshing} onClick={refresh}>
            {analysis ? 'Refresh' : 'Find similar incidents'}
          </LoadingButton>
        </Inline>
        {!analysis ? (
          <Text>Not analyzed yet. New incidents are analyzed automatically when they are created.</Text>
        ) : analysis.searched === 0 ? (
          <Text>
            No resolved incidents are remembered on this site yet. Write what you try in the comments; when this
            incident is resolved it becomes the first memory.
          </Text>
        ) : analysis.matches.length === 0 ? (
          <Text>{`No similar past incidents found (searched ${analysis.searched}).`}</Text>
        ) : (
          analysis.matches.map((m) => <MatchCard key={m.issueKey} m={m} />)
        )}
      </Stack>

      {analysis ? <ChangesSection analysis={analysis} /> : null}

      {analysis ? (
        <Text>{`Analyzed ${analysis.computedAt.slice(0, 16).replace('T', ' ')} UTC`}</Text>
      ) : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
