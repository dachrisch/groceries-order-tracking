import { Request, Response } from 'express';
import User from '../../models/User';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, formatZodError } from '../utils';
import { z } from 'zod';
import { deriveKey } from '../../lib/crypto';
import Integration, { IntegrationProvider } from '../../models/Integration';
import { importOrders } from '../../lib/order-importer';

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6)
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string()
});

export async function handleRegister(req: Request, res: Response) {
  const result = registerSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ error: formatZodError(result.error) });
  }

  const { name, email, password } = result.data;
  const existingUser = await User.findOne({ email: { $eq: email } });
  if (existingUser) {
    return res.status(400).json({ error: 'User already exists' });
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, password: hashedPassword });
  res.status(201).json({ message: 'User created', userId: user._id });
}

export async function handleLogin(req: Request, res: Response) {
  const result = loginSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ error: formatZodError(result.error) });
  }

  const { email, password } = result.data;
  const user = await User.findOne({ email: { $eq: email } });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    maxAge: 604800000,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production'
  };

  res.cookie('token', token, cookieOptions);

  const key = deriveKey(email, password);
  res.cookie('dkey', key.toString('base64'), cookieOptions);

  // Trigger background sync if needed (atomic lock via findOneAndUpdate)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000);

  Integration.findOneAndUpdate(
    {
      userId: user._id,
      provider: IntegrationProvider.KNUSPR,
      syncInProgress: { $ne: true }, // Not already syncing
      $or: [
        { lastSyncAt: { $exists: false } },
        { lastSyncAt: { $lt: oneHourAgo } }
      ],
      // Cooldown for failures: don't retry more than every 15 mins
      $and: [
        { $or: [
          { lastSyncAttemptAt: { $exists: false } },
          { lastSyncAttemptAt: { $lt: fifteenMinsAgo } }
        ]}
      ]
    },
    { 
      $set: { 
        syncInProgress: true,
        lastSyncAttemptAt: new Date() 
      } 
    },
    { returnDocument: 'after' }
  ).then(async (integration) => {
    if (integration) {
      console.log(`Triggering background sync for user ${user._id}`);
      try {
        await importOrders(user._id.toString(), key, integration);
        await Integration.updateOne(
          { _id: integration._id },
          { $set: { lastSyncAt: new Date(), syncInProgress: false } }
        );
        console.log(`Background sync completed for user ${user._id}`);
      } catch (err) {
        console.error(`Background sync error for user ${user._id}:`, err);
        // Reset flag on error so we can retry later (cooldown handled by lastSyncAttemptAt)
        await Integration.updateOne(
          { _id: integration._id },
          { $set: { syncInProgress: false } }
        );
      }
    }
  }).catch((err) => {
    console.error(`Error checking integration for sync:`, err);
  });

  res.json({ message: 'Logged in', user: { name: user.name, email: user.email } });
}

export async function handleSession(req: Request, res: Response) {
  const userId = req.userId;
  const user = await User.findById(userId).select('-password').lean();
  if (!user) return res.status(401).json({ error: 'User not found' });
  res.json(user);
}

export async function handleLogout(req: Request, res: Response) {
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production'
  };
  res.clearCookie('token', cookieOptions);
  res.clearCookie('dkey', cookieOptions);
  res.json({ message: 'Logged out' });
}
