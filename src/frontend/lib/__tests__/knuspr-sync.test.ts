import { describe, it, expect, vi, afterEach } from 'vitest';
import { readSyncJob, syncJobCopy, type SyncJob } from '../knuspr-sync';

afterEach(() => {
  vi.unstubAllGlobals();
});

function job(overrides: Partial<SyncJob> = {}): SyncJob {
  return { id: 'job-1', userId: 'u1', status: 'running', createdAt: 1, ...overrides };
}

describe('syncJobCopy', () => {
  it('says the sync is starting before the first poll answers', () => {
    expect(syncJobCopy(null)).toBe('Starting sync…');
  });

  it('names the learning step while the job runs', () => {
    expect(syncJobCopy(job({ status: 'pending' }))).toBe('Learning from your orders…');
    expect(syncJobCopy(job({ status: 'running' }))).toBe('Learning from your orders…');
  });

  it('reports what the job learned when it finished', () => {
    const done = job({
      status: 'done',
      result: { occasionsDetected: 2, recipesDiscovered: 1 },
    });
    expect(syncJobCopy(done)).toBe('Learning complete — 2 occasions and 1 recipe refreshed.');
  });

  it('does not mention recipes when none were found', () => {
    const done = job({ status: 'done', result: { occasionsDetected: 2, recipesDiscovered: 0 } });
    expect(syncJobCopy(done)).toBe('Learning complete — 2 occasions refreshed.');
  });

  it('omits occasions when only recipes were found', () => {
    const done = job({ status: 'done', result: { occasionsDetected: 0, recipesDiscovered: 2 } });
    expect(syncJobCopy(done)).toBe('Learning complete — 2 recipes refreshed.');
  });

  it('says the history is up to date when nothing needed learning', () => {
    const done = job({ status: 'done', result: { occasionsDetected: 0, recipesDiscovered: 0 } });
    expect(syncJobCopy(done)).toBe('Learning complete — your order history is up to date.');
  });

  it('shows the job error instead of a generic network message', () => {
    expect(syncJobCopy(job({ status: 'error', error: 'learning did not finish' }))).toBe(
      'learning did not finish'
    );
    expect(syncJobCopy(job({ status: 'error' }))).toBe(
      'Learning from your orders did not finish — try Sync again.'
    );
  });
});

describe('readSyncJob', () => {
  it('reads one job for the signed-in user', async () => {
    const payload = job({ status: 'done', result: { occasionsDetected: 1, recipesDiscovered: 0 } });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(readSyncJob('job-1')).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings/integrations/knuspr/sync/jobs/job-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('throws the server sentence when the job is gone', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Learning job not found. Sync again.' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })
      )
    );

    await expect(readSyncJob('job-1')).rejects.toThrow('Learning job not found. Sync again.');
  });
});
