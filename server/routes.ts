import { Router } from 'express';
import { getArenaById } from '../shared/arenas.js';
import { generateAvatarDataUri } from '../shared/avatar.js';
import { getPenById } from '../shared/pens.js';
import {
  type AuthedRequest,
  createAuthMiddleware,
  SESSION_COOKIE,
  setSessionCookie,
  signSessionToken,
  validateUsername,
  verifyGoogleIdToken,
} from './auth.js';
import { CONFIG } from './config.js';
import type { GameDatabase } from './db.js';
import type { MultiplayerServer } from './multiplayer.js';

export function createApiRouter(db: GameDatabase, mp?: MultiplayerServer): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, true);
  const optionalAuth = createAuthMiddleware(db, false);

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      onlinePlayers: mp ? mp.getOnlineCount() : 0,
      googleConfigured: Boolean(CONFIG.googleClientId),
      demoAuthEnabled: CONFIG.allowDemoGoogleAuth,
    });
  });

  router.get('/auth/config', (_req, res) => {
    res.json({
      googleClientId: CONFIG.googleClientId,
      demoAuthEnabled: CONFIG.allowDemoGoogleAuth,
    });
  });

  router.post('/auth/google', async (req, res) => {
    try {
      const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
      if (!credential) {
        res.status(400).json({ error: 'Missing Google credential token.' });
        return;
      }
      const googleInfo = await verifyGoogleIdToken(credential);
      const user = db.findOrCreateGoogleUser(googleInfo);
      const token = signSessionToken(user);
      setSessionCookie(res, token);
      res.json({ user, token, needsUsername: !user.username });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google authentication failed.';
      res.status(401).json({ error: message });
    }
  });

  router.post('/auth/google-demo', (req, res) => {
    if (!CONFIG.allowDemoGoogleAuth) {
      res.status(403).json({ error: 'Demo Google authentication is disabled.' });
      return;
    }
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayNameRaw = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';

    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Please provide a valid Google email address.' });
      return;
    }

    const displayName = (displayNameRaw || emailRaw.split('@')[0]).slice(0, 40);
    const googleSub = `demo-google:${emailRaw}`;
    const avatarUrl =
      typeof req.body?.avatarUrl === 'string' &&
      (req.body.avatarUrl.startsWith('http') || req.body.avatarUrl.startsWith('data:image/'))
        ? req.body.avatarUrl
        : generateAvatarDataUri(displayName);

    const user = db.findOrCreateGoogleUser({
      googleSub,
      email: emailRaw,
      displayName,
      avatarUrl,
    });
    const token = signSessionToken(user);
    setSessionCookie(res, token);
    res.json({ user, token, needsUsername: !user.username });
  });

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/auth/me', optionalAuth, (req: AuthedRequest, res) => {
    if (!req.authUser) {
      res.json({ user: null, token: null });
      return;
    }
    res.json({ user: req.authUser, token: req.authToken, needsUsername: !req.authUser.username });
  });

  router.get('/users/check-username', optionalAuth, (req: AuthedRequest, res) => {
    const raw = typeof req.query.username === 'string' ? req.query.username : '';
    const check = validateUsername(raw);
    if (!check.valid) {
      res.json({ available: false, error: check.error });
      return;
    }
    const available = db.isUsernameAvailable(check.clean, req.authUser?.id);
    res.json({
      available,
      username: check.clean,
      error: available ? undefined : 'Username is already taken.',
    });
  });

  router.post('/users/username', requireAuth, (req: AuthedRequest, res) => {
    const raw = typeof req.body?.username === 'string' ? req.body.username : '';
    const check = validateUsername(raw);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (!db.isUsernameAvailable(check.clean, req.authUser!.id)) {
      res.status(409).json({ error: 'That username is already claimed by another player.' });
      return;
    }
    const updated = db.setUsername(req.authUser!.id, check.clean);
    res.json({ user: updated });
  });

  router.patch('/users/profile', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let equippedPenId: string | undefined;
    if (typeof req.body?.equippedPenId === 'string') {
      const candidate = getPenById(req.body.equippedPenId);
      if (candidate.priceRs > 0 && !user.ownedPenIds.includes(candidate.id)) {
        res.status(403).json({ error: `Purchase ${candidate.name} (₹${candidate.priceRs}) before equipping.` });
        return;
      }
      equippedPenId = candidate.id;
    }
    const favoriteArenaId =
      typeof req.body?.favoriteArenaId === 'string'
        ? getArenaById(req.body.favoriteArenaId, db.listCustomArenas(user.id)).id
        : undefined;
    const displayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim().length > 0
        ? req.body.displayName.trim()
        : undefined;

    const updated = db.updateProfile(user.id, {
      equippedPenId,
      favoriteArenaId,
      displayName,
    });
    res.json({ user: updated });
  });

  router.post('/shop/purchase-pen', requireAuth, (req: AuthedRequest, res) => {
    try {
      const penId = typeof req.body?.penId === 'string' ? req.body.penId : '';
      const method = req.body?.paymentMethod === 'upi_demo' ? 'upi_demo' : 'wallet';
      const result = db.purchasePen(req.authUser!.id, penId, method);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Purchase failed.' });
    }
  });

  router.post('/shop/topup', requireAuth, (req: AuthedRequest, res) => {
    const amountRs = Number(req.body?.amountRs) || 100;
    const user = db.topUpWallet(req.authUser!.id, amountRs);
    res.json({ user });
  });

  router.get('/users/:username', (req, res) => {
    const user = db.getUserByUsername(req.params.username);
    if (!user) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    const matches = db.getUserMatches(user.id, 25);
    const customArenas = db.listCustomArenas(user.id).filter((a) => a.ownerId === user.id);
    // Do not expose private email on public profile lookup
    const publicProfile = { ...user, email: '' };
    res.json({ profile: publicProfile, matches, customArenas });
  });

  router.get('/leaderboard', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = Number(req.query.limit) || 50;
    const entries = db.getLeaderboard(search, limit);
    res.json({ entries });
  });

  router.get('/matches/recent', (_req, res) => {
    res.json({ matches: db.getRecentMatches(20) });
  });

  router.post('/matches/record-solo', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.username) {
      res.status(400).json({ error: 'Set a username before recording matches.' });
      return;
    }
    const body = req.body ?? {};
    const winnerSide = body.winnerSide === 0 ? 0 : body.winnerSide === 1 ? 1 : 'draw';
    const customArenas = db.listCustomArenas(user.id);
    const arena = getArenaById(String(body.arenaId || 'school-desk'), customArenas);
    const roundsToWin = Math.max(1, Math.min(5, Number(body.roundsToWin) || 3));
    const playerScore = Math.max(0, Math.min(5, Number(body.playerScore) || 0));
    const botScore = Math.max(0, Math.min(5, Number(body.botScore) || 0));

    const record = db.recordMatch({
      mode: 'ai',
      arenaId: arena.id,
      arenaName: arena.name,
      winnerSide,
      roundsToWin,
      durationSeconds: Math.max(1, Math.min(3600, Math.round(Number(body.durationSeconds) || 30))),
      maxSpeed: Math.max(0, Number(body.maxSpeed) || 0),
      hardestImpact: Math.max(0, Number(body.hardestImpact) || 0),
      totalShots: Math.max(1, Number(body.totalShots) || 1),
      playerA: {
        userId: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        penId: getPenById(body.playerPenId || user.equippedPenId).id,
        eloBefore: user.elo,
        eloAfter: user.elo,
        score: playerScore,
      },
      playerB: {
        userId: null,
        username: String(body.botName || 'AI Opponent').slice(0, 32),
        avatarUrl: generateAvatarDataUri(String(body.botName || 'PenBot'), true),
        penId: getPenById(body.botPenId).id,
        eloBefore: 1000,
        eloAfter: 1000,
        score: botScore,
        isBot: true,
      },
      updateElo: false, // Only online ranked affects Ranked ELO
    });

    const refreshed = db.getUserById(user.id);
    res.json({ match: record, user: refreshed });
  });

  router.get('/arenas/custom', optionalAuth, (req: AuthedRequest, res) => {
    const arenas = db.listCustomArenas(req.authUser?.id);
    res.json({ arenas });
  });

  router.post('/arenas/custom', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.username) {
      res.status(400).json({ error: 'Choose your username first before publishing stadiums.' });
      return;
    }
    const saved = db.saveCustomArena(user, req.body ?? {});
    res.json({ arena: saved });
  });

  router.delete('/arenas/custom/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteCustomArena(req.authUser!.id, String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Custom arena not found or unauthorized.' });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/lobbies', (_req, res) => {
    res.json({ lobbies: mp ? mp.getPublicLobbies() : [] });
  });

  return router;
}
