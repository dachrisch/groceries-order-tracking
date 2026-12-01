/**
 * Reading and wording for the Knuspr learning job.
 *
 * `POST /settings/integrations/knuspr/sync` imports orders and answers 202 with a
 * job id; occasion naming and recipe discovery run behind that job because an
 * LLM chain can outlive the UI's 15 s deadline. Settings polls the job here so a
 * slow model reads as "Learning from your orders…" instead of a canceled request.
 */
import { fetchWithTimeout } from './request';

export interface SyncJobResult {
  occasionsDetected: number;
  recipesDiscovered: number;
}

export interface SyncJob {
  id: string;
  userId: string;
  status: 'pending' | 'running' | 'done' | 'error';
  createdAt: number;
  finishedAt?: number;
  result?: SyncJobResult;
  error?: string;
}

/** `GET /settings/integrations/knuspr/sync/jobs/:id`; throws the server's own sentence. */
export async function readSyncJob(jobId: string): Promise<SyncJob> {
  const res = await fetchWithTimeout(
    `/api/settings/integrations/knuspr/sync/jobs/${encodeURIComponent(jobId)}`
  );
  const body = (await res.json().catch(() => ({}))) as SyncJob & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'Sync job not found. Sync again.');
  return body;
}

function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

/** The one line Settings shows for a job, never a bare spinner. */
export function syncJobCopy(job: SyncJob | null): string {
  if (!job) return 'Starting sync…';
  if (job.status === 'error') {
    return job.error ?? 'Learning from your orders did not finish — try Sync again.';
  }
  if (job.status === 'done') {
    const occasions = job.result?.occasionsDetected ?? 0;
    const recipes = job.result?.recipesDiscovered ?? 0;
    if (occasions === 0 && recipes === 0) {
      return 'Learning complete — your order history is up to date.';
    }
    const learned: string[] = [];
    if (occasions > 0) learned.push(count(occasions, 'occasion'));
    if (recipes > 0) learned.push(count(recipes, 'recipe'));
    return `Learning complete — ${learned.join(' and ')} refreshed.`;
  }
  return 'Learning from your orders…';
}
