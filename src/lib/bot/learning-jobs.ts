/**
 * Learning as a job, not a request.
 *
 * `POST /settings/integrations/knuspr/sync` imports orders and answers 202 with
 * this job's id. Naming occasions and discovering recipes are the only LLM calls
 * in the sync path; both can take minutes (a hung model is retried three times
 * with a fresh opencode session), so waiting for them in the HTTP request made the
 * UI's 15 s deadline fire while learning was still running. The UI polls
 * `GET /settings/integrations/knuspr/sync/jobs/:id` instead.
 *
 * Mirrors `easyshopper/extract-jobs.ts`: one running job per user, in memory, one
 * process only. A restart answers 404, which is the same contract the chat and
 * photo jobs already have. A failed chain gets a message written for the reader,
 * not a raw provider error.
 */
import { randomUUID } from 'node:crypto';
import { detectOccasions } from './occasions';
import { discoverRecipes } from './recipes';

export type LearningJobStatus = 'pending' | 'running' | 'done' | 'error';

export interface LearningJobResult {
  occasionsDetected: number;
  recipesDiscovered: number;
}

export interface LearningJob {
  id: string;
  userId: string;
  status: LearningJobStatus;
  createdAt: number;
  finishedAt?: number;
  result?: LearningJobResult;
  error?: string;
}

const jobs = new Map<string, LearningJob>();
const JOB_TTL_MS = 60 * 60 * 1000;
const LEARNING_FAILED = 'learning from your orders did not finish — try Sync again';

function isSettled(job: LearningJob): boolean {
  return job.status === 'done' || job.status === 'error';
}

function cleanup(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (isSettled(job) && (job.finishedAt ?? job.createdAt) < cutoff) jobs.delete(id);
  }
}

/**
 * Start one learning job per user. A second call while one is running returns that
 * job instead of spawning another LLM chain for the same user.
 */
export function startLearningJob(userId: string): LearningJob {
  cleanup();

  const running = [...jobs.values()].find((job) => job.userId === userId && !isSettled(job));
  if (running) return running;

  const job: LearningJob = { id: randomUUID(), userId, status: 'pending', createdAt: Date.now() };
  jobs.set(job.id, job);

  void (async () => {
    job.status = 'running';
    try {
      const occasions = await detectOccasions(userId);
      const recipes = await discoverRecipes(userId);
      job.result = { occasionsDetected: occasions.length, recipesDiscovered: recipes };
      job.status = 'done';
    } catch (error) {
      job.status = 'error';
      console.error('[bot] learning job failed:', error instanceof Error ? error.message : String(error));
      job.error = LEARNING_FAILED;
    } finally {
      job.finishedAt = Date.now();
    }
  })();

  return job;
}

export function getLearningJob(userId: string, id: string): LearningJob | null {
  const job = jobs.get(id);
  // Not-yours and not-there must look the same, so an id cannot be probed.
  if (!job || job.userId !== userId) return null;
  return job;
}

/** Test-only: the registry is process-wide, so tests must not inherit each other's jobs. */
export function __resetLearningJobsForTests(): void {
  jobs.clear();
}
