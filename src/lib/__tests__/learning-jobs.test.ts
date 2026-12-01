/**
 * The learning job registry runs no HTTP request and holds no credentials, so it
 * is tested with the LLM entry points mocked. It deliberately mirrors the photo
 * job registry: one running job per user, a pollable status, in-memory only.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../bot/occasions', () => ({ detectOccasions: vi.fn() }));
vi.mock('../bot/recipes', () => ({ discoverRecipes: vi.fn() }));

import { detectOccasions } from '../bot/occasions';
import { discoverRecipes } from '../bot/recipes';
import {
  __resetLearningJobsForTests,
  getLearningJob,
  startLearningJob,
  type LearningJob,
} from '../bot/learning-jobs';

const mockDetect = vi.mocked(detectOccasions);
const mockDiscover = vi.mocked(discoverRecipes);

beforeEach(() => {
  mockDetect.mockReset().mockResolvedValue([]);
  mockDiscover.mockReset().mockResolvedValue(0);
  __resetLearningJobsForTests();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function settle(id: string, userId = 'alice'): Promise<LearningJob> {
  await vi.waitFor(() => {
    expect(['done', 'error']).toContain(getLearningJob(userId, id)?.status);
  });
  const job = getLearningJob(userId, id);
  if (!job) throw new Error('job vanished');
  return job;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('startLearningJob', () => {
  it('records the occasions and recipes learned for the user', async () => {
    mockDetect.mockResolvedValueOnce([{ key: 'a' }, { key: 'b' }] as never);
    mockDiscover.mockResolvedValueOnce(3);

    const started = startLearningJob('alice');
    const settled = await settle(started.id);

    expect(settled.status).toBe('done');
    expect(settled.result).toEqual({ occasionsDetected: 2, recipesDiscovered: 3 });
    expect(mockDetect).toHaveBeenCalledWith('alice');
    expect(mockDiscover).toHaveBeenCalledWith('alice');
    expect(settled.finishedAt).toBeGreaterThan(0);
  });

  it('reuses the running job instead of starting a second chain', async () => {
    const gate = deferred<never[]>();
    mockDetect.mockReturnValueOnce(gate.promise);

    const first = startLearningJob('alice');
    const second = startLearningJob('alice');

    expect(second.id).toBe(first.id);
    expect(mockDetect).toHaveBeenCalledTimes(1);

    gate.resolve([]);
    expect((await settle(first.id)).status).toBe('done');
  });

  it('starts a fresh job once the previous one settled', async () => {
    const first = await settle(startLearningJob('alice').id);
    const next = startLearningJob('alice');

    expect(first.status).toBe('done');
    expect(next.id).not.toBe(first.id);
    expect((await settle(next.id)).status).toBe('done');
  });

  it('settles with an error message instead of a raw provider error', async () => {
    mockDetect.mockRejectedValueOnce(new Error('opencode generation failed: 402 payment required'));

    const settled = await settle(startLearningJob('alice').id);

    expect(settled.status).toBe('error');
    expect(settled.error).toBe('learning from your orders did not finish — try Sync again');
    expect(settled.error).not.toMatch(/402|provider/);
    expect(console.error).toHaveBeenCalled();
  });

  it('does not expose a job to another user', async () => {
    const job = startLearningJob('alice');
    await settle(job.id);

    expect(getLearningJob('bob', job.id)).toBeNull();
    expect(getLearningJob('alice', job.id)?.id).toBe(job.id);
  });
});
