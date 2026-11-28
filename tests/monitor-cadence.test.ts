import { describe, expect, it } from 'vitest';
import { decideMonitorCadence, getMonitorCadenceDecision, type MonitorCadenceRun } from '../src/lib/monitor-cadence';
import type { SupabaseClient } from '@supabase/supabase-js';
const commit='a'.repeat(40),deploymentId='dpl_Test',minute=60_000,now=Date.parse('2026-11-28T12:00:00Z');
const success=(at:number, extra:Partial<MonitorCadenceRun>={}):MonitorCadenceRun=>({checked_at:new Date(at).toISOString(),deployment_commit:commit,deployment_id:deploymentId,status:'success',http_status:200,completion_status:'complete',finalization_status:'complete',error:null,...extra});
const decide=(rows:MonitorCadenceRun[],time=now)=>decideMonitorCadence({now:time,deploymentCommit:commit,deploymentId,recentRuns:rows});
describe('AI monitor cadence',()=>{
 it('runs for a new deployment, including a redeploy of the same commit',()=>{
  expect(decide([]).run).toBe(true);
  expect(decide([success(now-10*minute,{deployment_id:'dpl_Older'})]).run).toBe(true);
 });
 it('retains ten-minute probes immediately after deployment',()=>{
  expect(decide([success(now-20*minute),success(now-10*minute),success(now)]).run).toBe(true);
 });
 it('does not round up the release observation span when cron timestamps jitter',()=>{
  const rows=[success(now-30*minute+675),success(now-20*minute+375),success(now-10*minute+416)];
  expect(decide(rows,now+minute).reason).toBe('release_observation_incomplete');
  expect(decide([...rows,success(now)],now+minute).run).toBe(false);
 });
 it('uses hourly AI probes after a healthy observation period',()=>{
  const rows=[success(now-120*minute),success(now-110*minute),success(now-60*minute)];
  expect(decide(rows).run).toBe(true);
  for(const gap of [10,20,30,40,50])expect(decide([...rows,success(now)],now+gap*minute).run).toBe(false);
  expect(decide([...rows,success(now)],now+60*minute).run).toBe(true);
 });
 it('returns to frequent checks on failure, incomplete saves, invalid identities and clock changes',()=>{
  for(const patch of [{status:'failure',error:'timeout'},{finalization_status:'incomplete'},{http_status:500},{checked_at:new Date(now+1).toISOString()}])expect(decide([success(now,patch)]).run).toBe(true);
  expect(decide([success(now-10*minute),success(now-20*minute,{status:'failure'})]).run).toBe(true);
  expect(decideMonitorCadence({now,deploymentCommit:'unknown',deploymentId,recentRuns:[]}).run).toBe(true);
 });
 it('performs 24 real AI checks in a stable day while keeping the ten-minute scheduler',()=>{
  const rows=[success(now-120*minute),success(now-100*minute),success(now-60*minute)];let calls=0;
  for(let index=0;index<144;index++){const at=now+index*10*minute;if(decide(rows.slice(-20),at).run){calls++;rows.push(success(at));}}
  expect(calls).toBe(24);
 });
 it('runs the full probe if the cadence state cannot be read',async()=>{
  const client={from:()=>({select:()=>({order:()=>({limit:()=>({abortSignal:async()=>({data:null,error:{message:'unavailable'}})})})})})} as unknown as SupabaseClient;
  expect((await getMonitorCadenceDecision(client,commit,deploymentId,now)).reason).toBe('cadence_state_unavailable');
 });
});
