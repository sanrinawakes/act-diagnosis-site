import type { SupabaseClient } from '@supabase/supabase-js';

export type MonitorCadenceRun = {
  checked_at: string;
  deployment_commit: string | null;
  deployment_id: string | null;
  status: string;
  http_status: number | null;
  completion_status: string | null;
  finalization_status: string | null;
  error: string | null;
};
const MINUTE = 60_000;
const NORMAL_INTERVAL = 60 * MINUTE;
const FAST_WINDOW = 30 * MINUTE;
const OBSERVATION_SPAN = 20 * MINUTE;
const healthy = (r: MonitorCadenceRun) => r.status === 'success' && r.http_status === 200 && r.completion_status === 'complete' && r.finalization_status === 'complete' && !r.error;

export function decideMonitorCadence(params: {
  now: number;
  deploymentCommit: string;
  deploymentId: string;
  recentRuns: MonitorCadenceRun[];
}) {
  const run = (reason: string) => ({ run: true, reason, nextAiCheckAt: null as string | null });
  if (!/^[a-f0-9]{40}$/i.test(params.deploymentCommit) || !/^dpl_[A-Za-z0-9]+$/.test(params.deploymentId) || !Number.isFinite(params.now)) return run('deployment_identity_unavailable');
  const records = params.recentRuns.filter(r => r.deployment_commit === params.deploymentCommit && r.deployment_id === params.deploymentId && Number.isFinite(Date.parse(r.checked_at))).sort((a,b) => Date.parse(b.checked_at) - Date.parse(a.checked_at));
  if (!records.length) return run('new_deployment');
  const latest = records[0], latestAt = Date.parse(latest.checked_at);
  if (latestAt > params.now || !healthy(latest)) return run('retry_failure_or_clock_change');
  const firstAt = Date.parse(records.at(-1)!.checked_at);
  const failure = records.find(r => !healthy(r));
  if (params.now - firstAt < FAST_WINDOW || failure && params.now - Date.parse(failure.checked_at) < FAST_WINDOW) return run('post_deployment_or_failure_observation');
  const streak = [];
  for (const r of records) { if (!healthy(r)) break; streak.push(r); }
  if (streak.length < 3 || latestAt - Date.parse(streak.at(-1)!.checked_at) < OBSERVATION_SPAN) return run('release_observation_incomplete');
  if (params.now - latestAt >= NORMAL_INTERVAL) return run('hourly_ai_check_due');
  return { run: false, reason: 'hourly_ai_check_not_due', nextAiCheckAt: new Date(latestAt + NORMAL_INTERVAL).toISOString() };
}

export async function getMonitorCadenceDecision(client: SupabaseClient, deploymentCommit: string, deploymentId: string, now = Date.now()) {
  if (!/^[a-f0-9]{40}$/i.test(deploymentCommit) || !/^dpl_[A-Za-z0-9]+$/.test(deploymentId)) return decideMonitorCadence({ now, deploymentCommit, deploymentId, recentRuns: [] });
  try {
    const { data, error } = await client.from('coaching_monitor_runs').select('checked_at,deployment_commit,deployment_id,status,http_status,completion_status,finalization_status,error').order('checked_at', { ascending: false }).limit(20).abortSignal(AbortSignal.timeout(5000));
    if (error) throw error;
    return decideMonitorCadence({ now, deploymentCommit, deploymentId, recentRuns: (data || []) as MonitorCadenceRun[] });
  } catch {
    return { run: true, reason: 'cadence_state_unavailable', nextAiCheckAt: null };
  }
}
