import { Request, Response } from 'express';
import Integration from '../../models/Integration';
import { encrypt } from '../../lib/crypto';
import { loginToKnuspr } from '../../lib/knuspr-auth';
import { importOrders } from '../../lib/order-importer';
import { invalidateProductGroupCache, rebuildProductGroups } from '../../lib/bot/product-groups';
import { matchRunsToOrders } from '../../lib/bot/order-matching';
import { getLearningJob, startLearningJob } from '../../lib/bot/learning-jobs';
// Note: utils.ts declares the global Express.Request augmentation (userId, derivedKey),
// so req.userId and req.derivedKey are typed without any casting.
import '../utils';

export async function handleListIntegrations(req: Request, res: Response) {
  try {
    const integrations = await Integration.find({ userId: req.userId }).select('provider lastSyncAt createdAt');
    res.json(integrations);
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
}

export async function handleConnectKnuspr(req: Request, res: Response) {
  const key = req.derivedKey;
  if (!key) return res.status(401).json({ error: 'Session key missing — please log in again' });

  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'email and password required' });
  }

  try {
    // Validate credentials against Knuspr before storing
    await loginToKnuspr(email, password);

    const encryptedCredentials = encrypt(JSON.stringify({ email, password }), key);

    await Integration.findOneAndUpdate(
      { userId: req.userId, provider: 'knuspr' },
      { encryptedCredentials, lastSyncAt: null },
      { upsert: true, returnDocument: 'after' }
    );

    res.json({ message: 'Knuspr connected successfully' });
  } catch (err: unknown) {
    const isCredentialError = (err as Error).message?.includes('Knuspr login') || (err as Error).message?.includes('Invalid Knuspr');
    return res.status(isCredentialError ? 400 : 500).json({ error: (err as Error).message });
  }
}

export async function handleDisconnectKnuspr(req: Request, res: Response) {
  try {
    await Integration.deleteOne({ userId: req.userId, provider: 'knuspr' });
    res.json({ message: 'Knuspr disconnected' });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
}

export async function handleSyncKnuspr(req: Request, res: Response) {
  const key = req.derivedKey;
  if (!key) return res.status(401).json({ error: 'Session key missing — please log in again' });

  const integration = await Integration.findOne({ userId: req.userId, provider: 'knuspr' });
  if (!integration) return res.status(404).json({ error: 'Knuspr not connected. Go to Settings to connect.' });

  try {
    const result = await importOrders(req.userId, key, integration);
    await Integration.findByIdAndUpdate(integration._id, { lastSyncAt: new Date() });

    // Deterministic work stays in the request; the LLM calls (occasion naming and
    // recipe discovery) run as a job the UI polls. `detectOccasions` tags occasion
    // orders itself, so there is no second tagging pass here.
    invalidateProductGroupCache(req.userId);
    await rebuildProductGroups(req.userId);
    await matchRunsToOrders(req.userId);
    const job = startLearningJob(req.userId);

    res.status(202).json({ ...result, jobId: job.id, status: job.status });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
}

export function handleGetSyncJob(req: Request, res: Response) {
  const job = getLearningJob(req.userId, req.params.id);
  if (!job) return res.status(404).json({ error: 'Learning job not found. Sync again.' });
  res.json(job);
}
