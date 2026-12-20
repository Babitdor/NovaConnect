import * as Haptics from '../../lib/haptics';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { capabilitiesOf, jobLogs, listJobs, restartJob, stopJob } from '../../lib/api';
import type { Computer, Job } from '../../lib/api';
import { activityLine, activityOf } from '../../lib/items';
import type { Item } from '../../lib/items';
import { fonts, type, usePalette, radius } from '../../lib/theme';
import { usePoll } from '../../lib/usePoll';
import { Icon } from '../Icon';
import { Button, Chip, IconButton } from '../ui';
import { SubagentRow, TodoCard, ToolEntry } from './ItemRow';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';

const JOBS_MS = 3000;
const LOGS_MS = 2000;

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
};

/**
 * NovaCode: a slim strip over the conversation saying what runs besides the
 * reply (subagents, the plan, tools, background tasks); tap it for the sheet.
 */
export function ActivityStrip({ computer, taskId, items, jobs }: { computer: Computer; taskId: string; items: Item[]; jobs: number }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const activity = useMemo(() => activityOf(items), [items]);
  const busy = activity.agentsRunning + activity.tools.length + jobs > 0;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Activity: ${activityLine(activity, jobs)}. Open`}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          setOpen(true);
        }}
        style={({ pressed }) => [styles.strip, { borderColor: palette.line, opacity: pressed ? 0.7 : 1 }]}
      >
        {busy ? <ActivityIndicator size="small" color={palette.live} /> : <View style={[styles.dot, { backgroundColor: palette.line }]} />}
        <Text style={[type.chip, { color: palette.accent }]}>ACTIVITY</Text>
        <Text numberOfLines={1} style={[type.meta, styles.grow, { color: busy ? palette.ink : palette.muted }]}>
          {activityLine(activity, jobs)}
        </Text>
        <Icon name="chevron-right" size={16} color={palette.accent} />
      </Pressable>
      <ActivitySheet open={open} onClose={() => setOpen(false)} computer={computer} taskId={taskId} activity={activity} />
    </>
  );
}

function ActivitySheet({
  open,
  onClose,
  computer,
  taskId,
  activity,
}: {
  open: boolean;
  onClose: () => void;
  computer: Computer;
  taskId: string;
  activity: ReturnType<typeof activityOf>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [jobError, setJobError] = useState('');
  const [logsOf, setLogsOf] = useState<Job | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const caps = await capabilitiesOf(computer);
      if (!caps.jobs) {
        setJobError('Update NovaCode on the computer to see its background tasks here.');
        return;
      }
      setJobs(await listJobs(computer));
      setJobError('');
    } catch (err) {
      setJobError(err instanceof Error ? err.message : String(err));
    }
  }, [computer]);

  usePoll(loadJobs, JOBS_MS, open);
  const close = () => {
    setLogsOf(null);
    onClose();
  };

  return (
    <Sheet open={open} onClose={logsOf ? () => setLogsOf(null) : close} style={[styles.sheet, { paddingBottom: insets.bottom + 12, backgroundColor: palette.ground, borderColor: palette.accent }]}>
      <>
        {logsOf ? (
          <JobLogs computer={computer} job={logsOf} onBack={() => setLogsOf(null)} onChanged={loadJobs} />
        ) : (
          <>
            <View style={styles.head}>
              <Text style={[type.title, styles.grow, { color: palette.ink }]}>Activity</Text>
              <Button label="Close" kind="ghost" onPress={close} />
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
              <Section title="Subagents" count={activity.subagents.length} empty="No subagents in this session yet.">
                {activity.subagents.map((item) => (
                  <SubagentRow key={item.id} item={item} />
                ))}
              </Section>
              <Section title="Plan" count={activity.planTotal} empty="Nova has not written a plan in this session.">
                {activity.plan ? <TodoCard item={activity.plan} /> : null}
              </Section>
              <Section title="Running tools" count={activity.tools.length} empty="No tool is running right now.">
                {activity.tools.map((item) => (
                  <ToolEntry key={item.id} item={item} computer={computer} taskId={taskId} />
                ))}
              </Section>
              <Section
                title="Background tasks"
                count={jobs?.length ?? 0}
                empty={jobError || (jobs ? 'No background tasks. Commands sent to the background with Ctrl+B, or started by Nova in the background, appear here.' : 'Loading…')}
              >
                {(jobs ?? []).map((job) => (
                  <JobRow key={job.id} job={job} onPress={() => setLogsOf(job)} />
                ))}
              </Section>
            </ScrollView>
          </>
        )}
      </>
    </Sheet>
  );
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={[type.chip, { color: palette.accent }]}>{title.toUpperCase()}</Text>
        {count ? <Text style={[type.meta, { color: palette.muted }]}>{count}</Text> : null}
      </View>
      {count ? children : <Text style={[type.meta, { color: palette.muted }]}>{empty}</Text>}
    </View>
  );
}

const jobTone = (status: string) => (status === 'running' ? 'live' : status === 'done' ? 'muted' : 'proof') as 'live' | 'muted' | 'proof';
const jobLabel = (job: Job) => (job.status === 'running' ? 'running' : job.exitCode != null ? `${job.status} · exit ${job.exitCode}` : job.status);

function JobRow({ job, onPress }: { job: Job; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${job.command}, ${jobLabel(job)}, ${clock(job.runtime)}. Show output`}
      onPress={onPress}
      style={({ pressed }) => [styles.job, { borderColor: palette.line, borderLeftColor: palette[jobTone(job.status)], opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.row}>
        <Text style={[type.chip, { color: palette.muted }]}>{job.id.toUpperCase()}</Text>
        <Chip label={jobLabel(job)} tone={jobTone(job.status)} />
        <View style={styles.grow} />
        <Text style={[type.meta, { color: palette.ink, fontFamily: fonts.monoMedium }]}>{clock(job.runtime)}</Text>
      </View>
      <Text numberOfLines={2} style={[type.small, { color: palette.ink, fontFamily: fonts.monoMedium }]}>
        {`$ ${job.command}`}
      </Text>
      {job.byAgent ? <Text style={[type.meta, { color: palette.muted }]}>Started by Nova</Text> : null}
    </Pressable>
  );
}

/** A background task's output, following it while it runs, with stop and restart. */
function JobLogs({ computer, job, onBack, onChanged }: { computer: Computer; job: Job; onBack: () => void; onChanged: () => void }) {
  const palette = usePalette();
  const [status, setStatus] = useState(job.status);
  const [output, setOutput] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState('');
  const [acting, setActing] = useState('');
  const [shown, setShown] = useState(job);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    try {
      const logs = await jobLogs(computer, shown.id);
      setOutput(logs.output);
      setTruncated(logs.truncated);
      setStatus(logs.status);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [computer, shown.id]);

  // Followed while it runs; a finished task's output no longer changes.
  usePoll(load, status === 'running' ? LOGS_MS : 60_000);

  const act = async (what: 'stop' | 'restart') => {
    setActing(what);
    try {
      if (what === 'stop') await stopJob(computer, shown.id);
      else {
        const { id } = await restartJob(computer, shown.id);
        setShown({ ...shown, id, status: 'running', exitCode: null, runtime: 0 });
        setStatus('running');
        setOutput(null);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setActing('');
    }
  };

  return (
    <>
      <View style={styles.head}>
        <IconButton icon="arrow-left" label="Back" onPress={onBack} />
        <Text numberOfLines={1} style={[type.chip, styles.grow, { color: palette.accent }]}>{shown.id.toUpperCase()}</Text>
        <Chip label={status} tone={jobTone(status)} />
      </View>
      <Text numberOfLines={3} selectable style={[type.small, { color: palette.ink, fontFamily: fonts.monoMedium }]}>
        {`$ ${shown.command}`}
      </Text>
      <ScrollView showsVerticalScrollIndicator={false}
        ref={scroll}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        style={[styles.logs, { borderColor: palette.line, backgroundColor: palette.screen }]}
        contentContainerStyle={styles.logsBody}
      >
        {truncated ? <Text style={[type.meta, { color: palette.muted }]}>… earlier output not shown</Text> : null}
        <Text selectable style={[styles.mono, { color: palette.ink }]}>
          {output === null ? 'Loading…' : output || '(no output yet)'}
        </Text>
      </ScrollView>
      {error ? <Text style={[type.meta, { color: palette.proof }]}>{error}</Text> : null}
      <View style={styles.row}>
        <View style={styles.grow}>
          {status === 'running' ? (
            <Button label="Stop" kind="danger" busy={acting === 'stop'} disabled={!!acting} onPress={() => act('stop')} />
          ) : (
            <Button label="Restart" busy={acting === 'restart'} disabled={!!acting} onPress={() => act('restart')} />
          )}
        </View>
        <View style={styles.grow}>
          <Button label="Refresh" kind="ghost" disabled={!!acting} onPress={load} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 12, borderBottomWidth: 1 },
  dot: { width: 8, height: 8 },
  sheet: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, position: 'absolute', left: 0, right: 0, bottom: 0, top: '12%', borderTopWidth: 1, paddingHorizontal: 18, paddingTop: 6, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  body: { gap: 18, paddingBottom: 24 },
  section: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  job: { borderRadius: radius.field, borderWidth: 1, padding: 12, gap: 6 },
  logs: { borderRadius: radius.field, overflow: 'hidden', flex: 1, borderWidth: 1 },
  logsBody: { padding: 10 },
  mono: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17 },
});
