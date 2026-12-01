# Sync reports success but imports nothing; LLM learning blocked the request

**Date:** 2026-12-01

## Problem

Two symptoms, one path:

1. **"Sync seems broken since 25 Nov"** — the manual sync reported success but
   imported 0 orders, and `lastSyncAt` advanced.
2. **A long-running `POST /api/settings/integrations/knuspr/sync`** in DevTools,
   shown as `(canceled)`, while opencode spawned **at least 3 sessions** per
   manual sync.

The live Knuspr API was checked from an authenticated browser session: the order
endpoints and response shapes were unchanged, and the account had exactly the
orders already stored (newest 2 Nov). The import itself was correct; the account
simply had no new delivered orders. The remaining defect was the sync handler.

`handleSyncKnuspr` awaited the whole learning pipeline and, through
`detectOccasions`, one `runPrompt` per detected occasion cluster, each with a
60 s poll timeout. `runPrompt` creates a **new opencode session per attempt**
(3 attempts per model) and fails over across free models, so one hung model was
3 sessions and up to 3 minutes; `discoverRecipes` added a 90 s chain in the
background. The UI aborts every request after 15 s (`fetchWithTimeout`), so the
POST was canceled while the server kept working and `lastSyncAt` had already
been written.

## Solution

- **Import + deterministic work stay in the request.** `handleSyncKnuspr` now
  runs `importOrders`, rebuilds product groups and matches bot runs, then
  answers `202 { importedCount, jobId, status }`.
- **LLM learning moved to an in-memory job.** New
  `src/lib/bot/learning-jobs.ts` mirrors `easyshopper/extract-jobs.ts`:
  `startLearningJob(userId)` runs `detectOccasions` then `discoverRecipes`,
  records `{ occasionsDetected, recipesDiscovered }`, uses a 1 h TTL, and keeps
  **one running job per user** (a second start returns the running job).
  `detectOccasions` already tags occasion orders, so the second tagging pass was
  removed.
- **New poll route** `GET /api/settings/integrations/knuspr/sync/jobs/:id`,
  owner-scoped, `404` for missing/foreign jobs.
- **Settings polls the job.** `handleSync` uses a 60 s import deadline, then
  polls once a second and shows `Starting sync…` / `Learning from your
  orders…` / `Learning complete — …`. A 10-minute cap answers "Still learning in
  the background — you can leave this page." A job `error` is shown verbatim;
  late polls and unmounts stop cleanly.
- **New copy/types helper** `src/frontend/lib/knuspr-sync.ts`
  (`readSyncJob`, `syncJobCopy`).

## Files changed

- `src/lib/bot/learning-jobs.ts` (new)
- `src/lib/__tests__/learning-jobs.test.ts` (new)
- `src/frontend/lib/knuspr-sync.ts` (new)
- `src/frontend/lib/__tests__/knuspr-sync.test.ts` (new)
- `src/api/controllers/settings.controller.ts`
- `src/api/app.ts`
- `src/api/__tests__/settings.test.ts`
- `src/frontend/pages/Settings.tsx`
- `src/api/AGENTS.md`, `src/lib/bot/AGENTS.md`, `src/frontend/AGENTS.md`

## Verification

- `npm test` — 43 files, 530 tests passed.
- `npm run lint` — clean.
- `npm run typecheck` — clean (the script's current scope).
- `npm run build` — frontend and `dist-server/server.js` built.

## Known issues / follow-ups

- The learning-job registry is in memory and one process only, like chat and
  photo jobs: a restart answers `404`, and the UI can simply sync again.
- A canceled job's `runPrompt` chains cannot be cancelled, so an in-flight model
  call may still finish after the job has settled.
- The no-op fast path (skip learning when `importedCount === 0`) and batching
  occasion naming into one prompt were considered but not implemented; the job
  boundary removes the request-time symptom and leaves those as separate
  optimizations.
