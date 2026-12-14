import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sanitizeCustomArena } from '../shared/arenas.js';
import { generateAvatarDataUri } from '../shared/avatar.js';
import { FREE_STARTER_PEN_IDS, getPenById } from '../shared/pens.js';
import { getRankTier } from '../shared/rank.js';
import type { ArenaConfig, GameMode, LeaderboardEntry, MatchRecord, UserProfile } from '../shared/types.js';
import { CONFIG } from './config.js';

interface UserRow {
  id: string;
  google_sub: string;
  email: string;
  display_name: string;
  username: string | null;
  avatar_url: string;
  equipped_pen_id: string;
  owned_pens_json: string;
  wallet_balance_rs: number;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  knockouts: number;
  total_matches: number;
  win_streak: number;
  best_streak: number;
  favorite_arena_id: string;
  created_at: string;
  updated_at: string;
}

interface MatchRow {
  id: string;
  mode: string;
  arena_id: string;
  arena_name: string;
  winner_side: string;
  rounds_to_win: number;
  duration_seconds: number;
  max_speed: number;
  hardest_impact: number;
  total_shots: number;
  player_a_id: string | null;
  player_a_username: string;
  player_a_avatar: string;
  player_a_pen_id: string;
  player_a_elo_before: number;
  player_a_elo_after: number;
  player_a_score: number;
  player_b_id: string | null;
  player_b_username: string;
  player_b_avatar: string;
  player_b_pen_id: string;
  player_b_elo_before: number;
  player_b_elo_after: number;
  player_b_score: number;
  player_b_is_bot: number;
  created_at: string;
}

function parseOwnedPens(jsonStr: string | undefined | null): string[] {
  const base = new Set(FREE_STARTER_PEN_IDS);
  if (jsonStr) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string') base.add(id);
        }
      }
    } catch {
      // ignore invalid json
    }
  }
  return Array.from(base);
}

function rowToUserProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    googleSub: row.google_sub,
    displayName: row.display_name,
    username: row.username,
    avatarUrl: row.avatar_url,
    equippedPenId: row.equipped_pen_id,
    ownedPenIds: parseOwnedPens(row.owned_pens_json),
    walletBalanceRs: Number.isFinite(row.wallet_balance_rs) ? row.wallet_balance_rs : 150,
    elo: row.elo,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    knockouts: row.knockouts,
    totalMatches: row.total_matches,
    winStreak: row.win_streak,
    bestStreak: row.best_streak,
    favoriteArenaId: row.favorite_arena_id,
    createdAt: row.created_at,
    rankTier: getRankTier(row.elo),
  };
}

function rowToMatchRecord(row: MatchRow): MatchRecord {
  const winnerSide = row.winner_side === '0' ? 0 : row.winner_side === '1' ? 1 : 'draw';
  return {
    id: row.id,
    mode: row.mode as GameMode,
    arenaId: row.arena_id,
    arenaName: row.arena_name,
    winnerSide,
    roundsToWin: row.rounds_to_win,
    durationSeconds: row.duration_seconds,
    maxSpeed: row.max_speed,
    hardestImpact: row.hardest_impact,
    totalShots: row.total_shots,
    createdAt: row.created_at,
    playerA: {
      userId: row.player_a_id,
      username: row.player_a_username,
      avatarUrl: row.player_a_avatar,
      penId: row.player_a_pen_id,
      eloBefore: row.player_a_elo_before,
      eloAfter: row.player_a_elo_after,
      eloDelta: row.player_a_elo_after - row.player_a_elo_before,
      score: row.player_a_score,
    },
    playerB: {
      userId: row.player_b_id,
      username: row.player_b_username,
      avatarUrl: row.player_b_avatar,
      penId: row.player_b_pen_id,
      eloBefore: row.player_b_elo_before,
      eloAfter: row.player_b_elo_after,
      eloDelta: row.player_b_elo_after - row.player_b_elo_before,
      score: row.player_b_score,
      isBot: Boolean(row.player_b_is_bot),
    },
  };
}

export class GameDatabase {
  public db: DatabaseSync;

  constructor(dbPath = CONFIG.dbPath) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedInitialChampions();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        google_sub TEXT UNIQUE NOT NULL,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        username TEXT UNIQUE COLLATE NOCASE,
        avatar_url TEXT NOT NULL,
        equipped_pen_id TEXT NOT NULL DEFAULT 'classic-bic',
        owned_pens_json TEXT NOT NULL DEFAULT '[]',
        wallet_balance_rs INTEGER NOT NULL DEFAULT 150,
        elo INTEGER NOT NULL DEFAULT 1000,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        draws INTEGER NOT NULL DEFAULT 0,
        knockouts INTEGER NOT NULL DEFAULT 0,
        total_matches INTEGER NOT NULL DEFAULT 0,
        win_streak INTEGER NOT NULL DEFAULT 0,
        best_streak INTEGER NOT NULL DEFAULT 0,
        favorite_arena_id TEXT NOT NULL DEFAULT 'school-desk',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        arena_id TEXT NOT NULL,
        arena_name TEXT NOT NULL,
        winner_side TEXT NOT NULL,
        rounds_to_win INTEGER NOT NULL,
        duration_seconds INTEGER NOT NULL,
        max_speed REAL NOT NULL DEFAULT 0,
        hardest_impact REAL NOT NULL DEFAULT 0,
        total_shots INTEGER NOT NULL DEFAULT 0,
        player_a_id TEXT,
        player_a_username TEXT NOT NULL,
        player_a_avatar TEXT NOT NULL,
        player_a_pen_id TEXT NOT NULL,
        player_a_elo_before INTEGER NOT NULL,
        player_a_elo_after INTEGER NOT NULL,
        player_a_score INTEGER NOT NULL,
        player_b_id TEXT,
        player_b_username TEXT NOT NULL,
        player_b_avatar TEXT NOT NULL,
        player_b_pen_id TEXT NOT NULL,
        player_b_elo_before INTEGER NOT NULL,
        player_b_elo_after INTEGER NOT NULL,
        player_b_score INTEGER NOT NULL,
        player_b_is_bot INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_arenas (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        owner_username TEXT NOT NULL,
        name TEXT NOT NULL,
        config_json TEXT NOT NULL,
        is_public INTEGER NOT NULL DEFAULT 1,
        plays INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pen_purchases (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        pen_id TEXT NOT NULL,
        price_rs INTEGER NOT NULL,
        payment_method TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_users_elo ON users(elo DESC);
      CREATE INDEX IF NOT EXISTS idx_matches_created ON matches(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_matches_pa ON matches(player_a_id);
      CREATE INDEX IF NOT EXISTS idx_matches_pb ON matches(player_b_id);
    `);

    // Safe migration for existing DB files
    const cols = this.db.prepare('PRAGMA table_info(users)').all() as unknown as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('owned_pens_json')) {
      this.db.exec("ALTER TABLE users ADD COLUMN owned_pens_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!colNames.has('wallet_balance_rs')) {
      this.db.exec('ALTER TABLE users ADD COLUMN wallet_balance_rs INTEGER NOT NULL DEFAULT 150;');
    }
  }

  private seedInitialChampions(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
    if (countRow.c > 0) return;

    const now = Date.now();
    const seeds = [
      {
        id: 'seed-grandmaster-nib',
        sub: 'seed-sub-1',
        email: 'nib@penfight.arena',
        name: 'Kaito Takahashi',
        username: 'NibGrandmaster',
        avatar: generateAvatarDataUri('Kaito Takahashi'),
        pen: 'brass-fountain',
        elo: 1645,
        wins: 48,
        losses: 9,
        kos: 141,
        streak: 7,
        best: 12,
        arena: 'wooden-table',
      },
      {
        id: 'seed-ink-slinger',
        sub: 'seed-sub-2',
        email: 'slinger@penfight.arena',
        name: 'Maya Patel',
        username: 'InkSlinger',
        avatar: generateAvatarDataUri('Maya Patel'),
        pen: 'neon-gel',
        elo: 1450,
        wins: 34,
        losses: 12,
        kos: 98,
        streak: 4,
        best: 9,
        arena: 'ink-bowl',
      },
      {
        id: 'seed-desk-captain',
        sub: 'seed-sub-3',
        email: 'captain@penfight.arena',
        name: 'Lucas Reed',
        username: 'DeskCaptain',
        avatar: generateAvatarDataUri('Lucas Reed'),
        pen: 'classic-bic',
        elo: 1280,
        wins: 27,
        losses: 14,
        kos: 79,
        streak: 2,
        best: 6,
        arena: 'school-desk',
      },
      {
        id: 'seed-chalk-phantom',
        sub: 'seed-sub-4',
        email: 'phantom@penfight.arena',
        name: 'Zara Kim',
        username: 'ChalkPhantom',
        avatar: generateAvatarDataUri('Zara Kim'),
        pen: 'cyber-stylus',
        elo: 1155,
        wins: 19,
        losses: 13,
        kos: 54,
        streak: 1,
        best: 5,
        arena: 'classroom',
      },
      {
        id: 'seed-ruler-ace',
        sub: 'seed-sub-5',
        email: 'ace@penfight.arena',
        name: 'Noah Silva',
        username: 'RulerAce',
        avatar: generateAvatarDataUri('Noah Silva'),
        pen: 'carpenter-pencil',
        elo: 1030,
        wins: 12,
        losses: 11,
        kos: 33,
        streak: 0,
        best: 4,
        arena: 'study-table',
      },
    ];

    const insertUser = this.db.prepare(`
      INSERT INTO users (
        id, google_sub, email, display_name, username, avatar_url,
        equipped_pen_id, elo, wins, losses, draws, knockouts, total_matches,
        win_streak, best_streak, favorite_arena_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const ts = new Date(now - (30 - i * 4) * 86400_000).toISOString();
      insertUser.run(
        s.id,
        s.sub,
        s.email,
        s.name,
        s.username,
        s.avatar,
        s.pen,
        s.elo,
        s.wins,
        s.losses,
        s.kos,
        s.wins + s.losses,
        s.streak,
        s.best,
        s.arena,
        ts,
        ts
      );
    }

    // Seed two showcase matches between leaderboard champions
    const insertMatch = this.db.prepare(`
      INSERT INTO matches (
        id, mode, arena_id, arena_name, winner_side, rounds_to_win, duration_seconds,
        max_speed, hardest_impact, total_shots,
        player_a_id, player_a_username, player_a_avatar, player_a_pen_id, player_a_elo_before, player_a_elo_after, player_a_score,
        player_b_id, player_b_username, player_b_avatar, player_b_pen_id, player_b_elo_before, player_b_elo_after, player_b_score,
        player_b_is_bot, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);

    insertMatch.run(
      'seed-match-1',
      'quick_ranked',
      'wooden-table',
      'Wooden Table',
      '0',
      3,
      94,
      1182,
      890,
      14,
      seeds[0].id,
      seeds[0].username,
      seeds[0].avatar,
      seeds[0].pen,
      1632,
      1645,
      3,
      seeds[1].id,
      seeds[1].username,
      seeds[1].avatar,
      seeds[1].pen,
      1463,
      1450,
      2,
      new Date(now - 3600_000 * 6).toISOString()
    );

    insertMatch.run(
      'seed-match-2',
      'quick_ranked',
      'school-desk',
      'School Desk',
      '0',
      3,
      78,
      1090,
      774,
      11,
      seeds[2].id,
      seeds[2].username,
      seeds[2].avatar,
      seeds[2].pen,
      1264,
      1280,
      3,
      seeds[3].id,
      seeds[3].username,
      seeds[3].avatar,
      seeds[3].pen,
      1171,
      1155,
      1,
      new Date(now - 3600_000 * 14).toISOString()
    );
  }

  public findOrCreateGoogleUser(params: {
    googleSub: string;
    email: string;
    displayName: string;
    avatarUrl: string;
  }): UserProfile {
    const existing = this.db
      .prepare('SELECT * FROM users WHERE google_sub = ?')
      .get(params.googleSub) as UserRow | undefined;

    const now = new Date().toISOString();
    if (existing) {
      this.db
        .prepare('UPDATE users SET email = ?, display_name = ?, avatar_url = ?, updated_at = ? WHERE id = ?')
        .run(params.email, params.displayName, params.avatarUrl || existing.avatar_url, now, existing.id);
      return this.getUserById(existing.id)!;
    }

    const id = crypto.randomUUID();
    const defaultOwned = JSON.stringify(FREE_STARTER_PEN_IDS);
    this.db
      .prepare(
        `INSERT INTO users (
          id, google_sub, email, display_name, username, avatar_url,
          equipped_pen_id, owned_pens_json, wallet_balance_rs, elo, wins, losses, draws, knockouts, total_matches,
          win_streak, best_streak, favorite_arena_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, ?, 'classic-bic', ?, 150, 1000, 0, 0, 0, 0, 0, 0, 0, 'school-desk', ?, ?)`
      )
      .run(id, params.googleSub, params.email, params.displayName, params.avatarUrl, defaultOwned, now, now);

    return this.getUserById(id)!;
  }

  public purchasePen(
    userId: string,
    penId: string,
    paymentMethod: 'wallet' | 'upi_demo' = 'wallet'
  ): { user: UserProfile; priceRs: number } {
    const user = this.getUserById(userId);
    if (!user) throw new Error('Account not found.');

    const spec = getPenById(penId);
    if (spec.id !== penId) throw new Error('Invalid pen selection.');
    if (spec.priceRs <= 0 || user.ownedPenIds.includes(spec.id)) {
      throw new Error('You already own this pen.');
    }

    if (paymentMethod === 'wallet' && user.walletBalanceRs < spec.priceRs) {
      throw new Error(`Insufficient balance (need ₹${spec.priceRs}, have ₹${user.walletBalanceRs}).`);
    }

    const nextWallet = paymentMethod === 'wallet' ? user.walletBalanceRs - spec.priceRs : user.walletBalanceRs;
    const nextOwned = Array.from(new Set([...user.ownedPenIds, spec.id]));
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE users SET
          wallet_balance_rs = ?,
          owned_pens_json = ?,
          equipped_pen_id = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(nextWallet, JSON.stringify(nextOwned), spec.id, now, userId);

    this.db
      .prepare(
        `INSERT INTO pen_purchases (id, user_id, pen_id, price_rs, payment_method, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), userId, spec.id, spec.priceRs, paymentMethod, now);

    return { user: this.getUserById(userId)!, priceRs: spec.priceRs };
  }

  public topUpWallet(userId: string, amountRs: number): UserProfile {
    const clean = Math.max(25, Math.min(200, Math.round(amountRs)));
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE users SET wallet_balance_rs = wallet_balance_rs + ?, updated_at = ? WHERE id = ?')
      .run(clean, now, userId);
    return this.getUserById(userId)!;
  }

  public getUserById(id: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return row ? rowToUserProfile(row) : null;
  }

  public getUserByUsername(username: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as
      | UserRow
      | undefined;
    return row ? rowToUserProfile(row) : null;
  }

  public isUsernameAvailable(username: string, excludeUserId?: string): boolean {
    const row = excludeUserId
      ? (this.db
          .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?')
          .get(username, excludeUserId) as { id: string } | undefined)
      : (this.db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username) as
          | { id: string }
          | undefined);
    return !row;
  }

  public setUsername(userId: string, username: string): UserProfile {
    const now = new Date().toISOString();
    this.db.prepare('UPDATE users SET username = ?, updated_at = ? WHERE id = ?').run(username, now, userId);
    return this.getUserById(userId)!;
  }

  public updateProfile(
    userId: string,
    updates: { equippedPenId?: string; favoriteArenaId?: string; displayName?: string }
  ): UserProfile | null {
    const user = this.getUserById(userId);
    if (!user) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE users SET
          equipped_pen_id = ?,
          favorite_arena_id = ?,
          display_name = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        updates.equippedPenId ?? user.equippedPenId,
        updates.favoriteArenaId ?? user.favoriteArenaId,
        updates.displayName ? updates.displayName.slice(0, 40) : user.displayName,
        now,
        userId
      );
    return this.getUserById(userId);
  }

  public getLeaderboard(search = '', limit = 50): LeaderboardEntry[] {
    const cleanLimit = Math.max(1, Math.min(100, limit));
    type RankedUserRow = UserRow & { global_rank: number };
    const rows = search.trim()
      ? (this.db
          .prepare(
            `WITH ranked AS (
               SELECT *, ROW_NUMBER() OVER (ORDER BY elo DESC, wins DESC, created_at ASC) AS global_rank
               FROM users
               WHERE username IS NOT NULL
             )
             SELECT * FROM ranked
             WHERE username LIKE ?
             ORDER BY global_rank ASC
             LIMIT ?`
          )
          .all(`%${search.trim()}%`, cleanLimit) as unknown as RankedUserRow[])
      : (this.db
          .prepare(
            `SELECT *, ROW_NUMBER() OVER (ORDER BY elo DESC, wins DESC, created_at ASC) AS global_rank
             FROM users
             WHERE username IS NOT NULL
             ORDER BY global_rank ASC
             LIMIT ?`
          )
          .all(cleanLimit) as unknown as RankedUserRow[]);

    return rows.map((row) => ({
      rank: Number(row.global_rank),
      id: row.id,
      username: row.username!,
      avatarUrl: row.avatar_url,
      elo: row.elo,
      rankTier: getRankTier(row.elo),
      wins: row.wins,
      losses: row.losses,
      knockouts: row.knockouts,
      winStreak: row.win_streak,
      equippedPenId: row.equipped_pen_id,
    }));
  }

  public recordMatch(params: {
    mode: GameMode;
    arenaId: string;
    arenaName: string;
    winnerSide: 0 | 1 | 'draw';
    roundsToWin: number;
    durationSeconds: number;
    maxSpeed: number;
    hardestImpact: number;
    totalShots: number;
    playerA: {
      userId: string | null;
      username: string;
      avatarUrl: string;
      penId: string;
      eloBefore: number;
      eloAfter: number;
      score: number;
    };
    playerB: {
      userId: string | null;
      username: string;
      avatarUrl: string;
      penId: string;
      eloBefore: number;
      eloAfter: number;
      score: number;
      isBot?: boolean;
    };
    updateElo: boolean;
  }): MatchRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO matches (
          id, mode, arena_id, arena_name, winner_side, rounds_to_win, duration_seconds,
          max_speed, hardest_impact, total_shots,
          player_a_id, player_a_username, player_a_avatar, player_a_pen_id, player_a_elo_before, player_a_elo_after, player_a_score,
          player_b_id, player_b_username, player_b_avatar, player_b_pen_id, player_b_elo_before, player_b_elo_after, player_b_score,
          player_b_is_bot, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.mode,
        params.arenaId,
        params.arenaName,
        String(params.winnerSide),
        params.roundsToWin,
        params.durationSeconds,
        params.maxSpeed,
        params.hardestImpact,
        params.totalShots,
        params.playerA.userId,
        params.playerA.username,
        params.playerA.avatarUrl,
        params.playerA.penId,
        params.playerA.eloBefore,
        params.playerA.eloAfter,
        params.playerA.score,
        params.playerB.userId,
        params.playerB.username,
        params.playerB.avatarUrl,
        params.playerB.penId,
        params.playerB.eloBefore,
        params.playerB.eloAfter,
        params.playerB.score,
        params.playerB.isBot ? 1 : 0,
        now
      );

    const applyPlayerStats = (
      userId: string | null,
      won: boolean,
      lost: boolean,
      drew: boolean,
      kos: number,
      eloAfter: number
    ) => {
      if (!userId) return;
      const u = this.getUserById(userId);
      if (!u) return;
      const newStreak = won ? u.winStreak + 1 : drew ? u.winStreak : 0;
      const bestStreak = Math.max(u.bestStreak, newStreak);
      const rewardRs = (won ? 15 : 0) + kos * 5;
      this.db
        .prepare(
          `UPDATE users SET
            elo = ?,
            wins = wins + ?,
            losses = losses + ?,
            draws = draws + ?,
            knockouts = knockouts + ?,
            total_matches = total_matches + 1,
            win_streak = ?,
            best_streak = ?,
            wallet_balance_rs = wallet_balance_rs + ?,
            updated_at = ?
          WHERE id = ?`
        )
        .run(
          params.updateElo ? eloAfter : u.elo,
          won ? 1 : 0,
          lost ? 1 : 0,
          drew ? 1 : 0,
          kos,
          newStreak,
          bestStreak,
          rewardRs,
          now,
          userId
        );
    };

    applyPlayerStats(
      params.playerA.userId,
      params.winnerSide === 0,
      params.winnerSide === 1,
      params.winnerSide === 'draw',
      params.playerA.score,
      params.playerA.eloAfter
    );

    if (!params.playerB.isBot) {
      applyPlayerStats(
        params.playerB.userId,
        params.winnerSide === 1,
        params.winnerSide === 0,
        params.winnerSide === 'draw',
        params.playerB.score,
        params.playerB.eloAfter
      );
    }

    const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as unknown as MatchRow;
    return rowToMatchRecord(row);
  }

  public getUserMatches(userId: string, limit = 25): MatchRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM matches
         WHERE player_a_id = ? OR player_b_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(userId, userId, limit) as unknown as MatchRow[];
    return rows.map(rowToMatchRecord);
  }

  public getRecentMatches(limit = 20): MatchRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM matches ORDER BY created_at DESC LIMIT ?')
      .all(limit) as unknown as MatchRow[];
    return rows.map(rowToMatchRecord);
  }

  public listCustomArenas(userId?: string): ArenaConfig[] {
    const rows = userId
      ? (this.db
          .prepare(
            `SELECT config_json FROM custom_arenas
             WHERE is_public = 1 OR owner_id = ?
             ORDER BY created_at DESC LIMIT 40`
          )
          .all(userId) as unknown as { config_json: string }[])
      : (this.db
          .prepare('SELECT config_json FROM custom_arenas WHERE is_public = 1 ORDER BY created_at DESC LIMIT 40')
          .all() as unknown as { config_json: string }[]);

    return rows.map((r) => JSON.parse(r.config_json) as ArenaConfig);
  }

  public saveCustomArena(user: UserProfile, rawArena: Partial<ArenaConfig>): ArenaConfig {
    const clean = sanitizeCustomArena(rawArena, user.id, user.username || user.displayName);
    const existing = this.db
      .prepare('SELECT id, owner_id FROM custom_arenas WHERE id = ?')
      .get(clean.id) as { id: string; owner_id: string } | undefined;

    if (existing && existing.owner_id !== user.id) {
      clean.id = `custom-${crypto.randomUUID().slice(0, 8)}`;
    }

    const now = new Date().toISOString();
    const json = JSON.stringify(clean);

    if (existing && existing.owner_id === user.id) {
      this.db
        .prepare('UPDATE custom_arenas SET name = ?, config_json = ? WHERE id = ? AND owner_id = ?')
        .run(clean.name, json, clean.id, user.id);
    } else {
      this.db
        .prepare(
          `INSERT INTO custom_arenas (id, owner_id, owner_username, name, config_json, is_public, plays, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
        )
        .run(clean.id, user.id, user.username || user.displayName, clean.name, json, now);
    }

    return clean;
  }

  public deleteCustomArena(userId: string, arenaId: string): boolean {
    const res = this.db.prepare('DELETE FROM custom_arenas WHERE id = ? AND owner_id = ?').run(arenaId, userId);
    return Number(res.changes) > 0;
  }
}
