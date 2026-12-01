import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import csurf from 'csurf';
import { JWT_SECRET, derivedKeyMiddleware } from './utils';
import { handleLogin, handleRegister, handleSession, handleLogout } from './controllers/auth.controller';
import { handleGetAggregates, handleGetProductTrends, handleGetOrders, handleGetOrderDetail, handleGetStats, handleGetProductPrice } from './controllers/order.controller';

import { handleGetInventory } from './controllers/inventory.controller';
import { handleGetLocation, handleUpdateLocation } from './controllers/location.controller';
import { handleGetProducts, handleSearch, handleUpdateProductLink } from './controllers/browse.controller';
import { handleGetActivity, handleGetActivityEntry } from './controllers/activity.controller';
import { handleListIntegrations, handleConnectKnuspr, handleDisconnectKnuspr, handleSyncKnuspr, handleGetSyncJob } from './controllers/settings.controller';
import { handleAddToCart, handleGetCart } from './controllers/cart.controller';
import { handleAddToBasket, handleUndoBasketRun } from './controllers/basket.controller';
import {
  handleImportPurchases,
  handleGetPurchases,
  handlePlanList,
  handleCreateList,
  handleRequestSync,
  handleSyncStatus,
  handleShareList,
  handleGetInsights,
  handleExtractList,
  handleExtractStatus,
  handleShareCode,
  handleConnectEdeka,
} from './controllers/easyshopper.controller';
import {
  handleBotMessage,
  handleGetJob,
  handleGetForecast,
  handleGetOccasions,
  handleGetOccasion,
  handleFillOccasion,
  handleDetectOccasions,
  handleDiscoverRecipes,
  handleGetOccasionDiagnostics,
  handleConfirmOccasion,
  handleDeleteOccasion,
  handleFillWeek,
  handleGetRuns,
  handleUndoRun,
  handleGetGroups,
  handleMergeGroups,
  handleSplitGroup,
  handleGetSettings,
  handleUpdateSettings,
} from './controllers/bot.controller';

export const app = express();

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "img-src": ["'self'", "data:", "https://cdn.knuspr.de"],
    },
  },
}));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Use csurf for CSRF protection. CodeQL recognizes this middleware.
const csrfProtection = csurf({
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  },
});

app.use(csrfProtection);

/**
 * Two budgets, because they protect different things.
 *
 * The general limit is there to stop a runaway client, not to police a normal
 * session: the merged shell reads about seven endpoints per page, so a person
 * clicking around reached 100 requests in a few minutes and was locked out.
 *
 * Credential endpoints keep the strict budget — that is the brute-force door,
 * and it has nothing to do with how a logged-in shopper browses.
 *
 * `RATE_LIMITS=on` re-enables the limiters under NODE_ENV=test, which the test
 * that proves both behaviours needs.
 */
const limitersSkipped = () => process.env.NODE_ENV === 'test' && process.env.RATE_LIMITS !== 'on';

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: limitersSkipped,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: limitersSkipped,
});

app.use(apiLimiter);
app.use(derivedKeyMiddleware);

app.get('/health', (_req, res) => {
  res.status(200).send('OK');
});

app.get('/api/csrf-token', (req, res) => {
  res.json({ token: req.csrfToken() });
});

app.get('/api/version', (_req, res) => {
  res.json({ version: process.env.APP_VERSION || 'dev' });
});

const auth = (req: Request, res: Response, next: NextFunction) => {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string };
    req.userId = decoded.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
  }
};

app.post('/api/register', authLimiter, handleRegister);
app.post('/api/login', authLimiter, handleLogin);
app.post('/api/logout', handleLogout);
app.get('/api/session', auth, handleSession);

app.get('/api/stats', auth, handleGetStats);
app.get('/api/aggregates', auth, handleGetAggregates);
app.get('/api/orders', auth, handleGetOrders);
app.get('/api/orders/:id', auth, handleGetOrderDetail);
app.get('/api/products/:id/price', auth, handleGetProductPrice);
app.get('/api/product-trends', auth, handleGetProductTrends);
app.get('/api/inventory', auth, handleGetInventory);
app.get('/api/products', auth, handleGetProducts);
// The cross-store link is a correction surface, not a merge: it changes what the
// list displays and never what the bot learned.
app.put('/api/product-links', auth, handleUpdateProductLink);
app.get('/api/search', auth, handleSearch);
app.get('/api/activity', auth, handleGetActivity);
app.get('/api/activity/:id', auth, handleGetActivityEntry);
app.get('/api/location', auth, handleGetLocation);
app.put('/api/location', auth, handleUpdateLocation);
app.get('/api/cart', auth, handleGetCart);
app.post('/api/cart/add', auth, handleAddToCart);
// One basket contract, two adapters: the destination decides whether the write
// lands in the Knuspr cart, on the EDEKA list, or stays a local checklist.
app.post('/api/basket/add', auth, handleAddToBasket);
app.post('/api/basket/undo/:runId', auth, handleUndoBasketRun);

app.post('/api/bot/message', auth, handleBotMessage);
app.get('/api/bot/jobs/:id', auth, handleGetJob);
app.post('/api/bot/fill-week', auth, handleFillWeek);
app.get('/api/bot/forecast', auth, handleGetForecast);
app.get('/api/bot/occasions', auth, handleGetOccasions);
app.post('/api/bot/occasions/detect', auth, handleDetectOccasions);
app.post('/api/bot/occasions/discover', auth, handleDiscoverRecipes);
app.get('/api/bot/occasions/diagnostics', auth, handleGetOccasionDiagnostics);
app.post('/api/bot/occasions/:id/confirm', auth, handleConfirmOccasion);
app.delete('/api/bot/occasions/:id', auth, handleDeleteOccasion);
app.get('/api/bot/occasions/:id', auth, handleGetOccasion);
app.post('/api/bot/occasions/:id/fill', auth, handleFillOccasion);
app.get('/api/bot/runs', auth, handleGetRuns);
app.post('/api/bot/runs/:id/undo', auth, handleUndoRun);
app.get('/api/bot/groups', auth, handleGetGroups);
app.post('/api/bot/groups/merge', auth, handleMergeGroups);
app.post('/api/bot/groups/:id/split', auth, handleSplitGroup);
app.get('/api/bot/settings', auth, handleGetSettings);
app.put('/api/bot/settings', auth, handleUpdateSettings);

app.get('/api/settings/integrations', auth, handleListIntegrations);
app.post('/api/settings/integrations/knuspr', auth, handleConnectKnuspr);
app.delete('/api/settings/integrations/knuspr', auth, handleDisconnectKnuspr);
app.post('/api/settings/integrations/knuspr/sync', auth, handleSyncKnuspr);
app.get('/api/settings/integrations/knuspr/sync/jobs/:id', auth, handleGetSyncJob);

// EDEKA / EASY Shopper (in-store). Purchases arrive from the capture sidecar; list
// planning and share-link creation talk to the integration's own device account.
app.post('/api/easyshopper/import-purchases', auth, handleImportPurchases);
app.get('/api/easyshopper/purchases', auth, handleGetPurchases);
app.get('/api/easyshopper/insights', auth, handleGetInsights);
app.post('/api/easyshopper/list/plan', auth, handlePlanList);
app.post('/api/easyshopper/list/create', auth, handleCreateList);
// A vision call takes 10–40 s, so the photo is a job: 202 + a poll id, never a held request.
app.post('/api/easyshopper/list/extract', auth, handleExtractList);
app.get('/api/easyshopper/list/extract/:id', auth, handleExtractStatus);
app.post('/api/easyshopper/list/share', auth, handleShareList);
app.get('/api/easyshopper/share-code', auth, handleShareCode);
app.post('/api/easyshopper/connect', auth, handleConnectEdeka);
app.post('/api/easyshopper/sync/request', auth, handleRequestSync);
app.get('/api/easyshopper/sync/status', auth, handleSyncStatus);
