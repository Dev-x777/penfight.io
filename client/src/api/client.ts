import type { ArenaConfig, LeaderboardEntry, LobbySummary, MatchRecord, UserProfile } from '@shared/types';

const TOKEN_KEY = 'pf_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getAuthConfig: () => request<{ googleClientId: string | null; demoAuthEnabled: boolean }>('/api/auth/config'),

  getMe: () =>
    request<{ user: UserProfile | null; token: string | null; needsUsername?: boolean }>('/api/auth/me'),

  googleSignIn: async (credential: string) => {
    const res = await request<{ user: UserProfile; token: string; needsUsername: boolean }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    });
    setStoredToken(res.token);
    return res;
  },

  googleDemoSignIn: async (payload: { email: string; displayName: string; avatarUrl?: string }) => {
    const res = await request<{ user: UserProfile; token: string; needsUsername: boolean }>('/api/auth/google-demo', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(res.token);
    return res;
  },

  logout: async () => {
    await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    setStoredToken(null);
  },

  checkUsername: (username: string) =>
    request<{ available: boolean; username?: string; error?: string }>(
      `/api/users/check-username?username=${encodeURIComponent(username)}`
    ),

  setUsername: (username: string) =>
    request<{ user: UserProfile }>('/api/users/username', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),

  updateProfile: (updates: { equippedPenId?: string; favoriteArenaId?: string; displayName?: string }) =>
    request<{ user: UserProfile }>('/api/users/profile', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  getPublicProfile: (username: string) =>
    request<{ profile: UserProfile; matches: MatchRecord[]; customArenas: ArenaConfig[] }>(
      `/api/users/${encodeURIComponent(username)}`
    ),

  getLeaderboard: (search = '') =>
    request<{ entries: LeaderboardEntry[] }>(`/api/leaderboard?search=${encodeURIComponent(search)}&limit=50`),

  getRecentMatches: () => request<{ matches: MatchRecord[] }>('/api/matches/recent'),

  recordSoloMatch: (payload: {
    arenaId: string;
    winnerSide: 0 | 1 | 'draw';
    roundsToWin: number;
    playerScore: number;
    botScore: number;
    playerPenId: string;
    botPenId: string;
    botName: string;
    durationSeconds: number;
    maxSpeed: number;
    hardestImpact: number;
    totalShots: number;
  }) =>
    request<{ match: MatchRecord; user: UserProfile | null }>('/api/matches/record-solo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getCustomArenas: () => request<{ arenas: ArenaConfig[] }>('/api/arenas/custom'),

  saveCustomArena: (arena: Partial<ArenaConfig>) =>
    request<{ arena: ArenaConfig }>('/api/arenas/custom', {
      method: 'POST',
      body: JSON.stringify(arena),
    }),

  deleteCustomArena: (id: string) =>
    request<{ ok: boolean }>(`/api/arenas/custom/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getLobbies: () => request<{ lobbies: LobbySummary[] }>('/api/lobbies'),

  purchasePen: (penId: string, paymentMethod: 'wallet' | 'upi_demo' = 'wallet') =>
    request<{ user: UserProfile; priceRs: number }>('/api/shop/purchase-pen', {
      method: 'POST',
      body: JSON.stringify({ penId, paymentMethod }),
    }),

  topUpWallet: (amountRs = 100) =>
    request<{ user: UserProfile }>('/api/shop/topup', {
      method: 'POST',
      body: JSON.stringify({ amountRs }),
    }),
};
