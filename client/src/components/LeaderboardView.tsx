import { getPenById } from '@shared/pens';
import type { LeaderboardEntry } from '@shared/types';
import { Crown, Flame, Search, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { RankBadge } from './RankBadge';

export function LeaderboardView({
  onSelectUsername,
  currentUsername,
}: {
  onSelectUsername: (username: string) => void;
  currentUsername?: string | null;
}) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const res = await api.getLeaderboard(search);
        setEntries(res.entries);
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const topThree = !search.trim() ? entries.slice(0, 3) : [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-card)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">Global Standings</h1>
          <p className="mt-1 text-sm text-muted">Climb the ELO ladder through Ranked 1v1 desk duels</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="Search player username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="desk-input w-full rounded-xl py-2.5 pl-10 pr-4 text-sm"
          />
        </div>
      </div>

      {topThree.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {topThree.map((p, idx) => {
            const total = p.wins + p.losses;
            const wr = total > 0 ? Math.round((p.wins / total) * 100) : 0;
            const accentTop =
              idx === 0
                ? 'border-t-4 border-t-[var(--brand-brass)]'
                : idx === 1
                  ? 'border-t-4 border-t-[var(--brand-indigo)]'
                  : 'border-t-4 border-t-[var(--brand-primary)]';
            return (
              <button
                key={p.id}
                onClick={() => onSelectUsername(p.username)}
                className={`desk-card flex flex-col items-center rounded-2xl p-5 text-center transition hover:-translate-y-0.5 ${accentTop}`}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-[var(--brand-brass)]">
                  {idx === 0 ? <Crown className="h-4 w-4" /> : <Trophy className="h-4 w-4" />}
                  Rank #{p.rank}
                </div>
                <img
                  src={p.avatarUrl}
                  alt={p.username}
                  className="h-16 w-16 rounded-2xl border border-[var(--border-card)]"
                />
                <div className="mt-3 text-lg font-bold text-ink">{p.username}</div>
                <div className="mt-1">
                  <RankBadge tier={p.rankTier} elo={p.elo} />
                </div>
                <div className="desk-inset mt-4 grid w-full grid-cols-3 gap-2 rounded-xl p-2.5 text-xs">
                  <div>
                    <div className="text-muted">W-L</div>
                    <div className="font-mono-num font-bold text-ink">
                      {p.wins}-{p.losses}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted">Win%</div>
                    <div className="font-mono-num font-bold text-[var(--brand-pine)]">{wr}%</div>
                  </div>
                  <div>
                    <div className="text-muted">KOs</div>
                    <div className="font-mono-num font-bold text-[var(--brand-primary)]">{p.knockouts}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="desk-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-card)] bg-[var(--bg-inset)] text-xs font-bold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3.5">Rank</th>
                <th className="px-4 py-3.5">Player</th>
                <th className="px-4 py-3.5">Tier</th>
                <th className="px-4 py-3.5">ELO</th>
                <th className="px-4 py-3.5 hidden sm:table-cell">Main Pen</th>
                <th className="px-4 py-3.5">W / L</th>
                <th className="px-4 py-3.5 hidden md:table-cell">KOs</th>
                <th className="px-4 py-3.5 hidden md:table-cell">Streak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-card)]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted">
                    Loading leaderboard...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted">
                    No players matched &quot;{search}&quot;.
                  </td>
                </tr>
              ) : (
                entries.map((row) => {
                  const isMe = currentUsername && row.username.toLowerCase() === currentUsername.toLowerCase();
                  return (
                    <tr
                      key={row.id}
                      onClick={() => onSelectUsername(row.username)}
                      className={`cursor-pointer transition hover:bg-[var(--bg-hover)] ${
                        isMe ? 'bg-[var(--brand-primary)]/8' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono-num font-bold text-muted">#{row.rank}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={row.avatarUrl}
                            alt={row.username}
                            className="h-8 w-8 rounded-lg border border-[var(--border-card)]"
                          />
                          <span className="font-bold text-ink">{row.username}</span>
                          {isMe && (
                            <span className="rounded bg-[var(--brand-primary)]/15 px-1.5 py-0.5 text-[10px] font-bold text-[var(--brand-primary)]">
                              YOU
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <RankBadge tier={row.rankTier} />
                      </td>
                      <td className="px-4 py-3 font-mono-num font-bold text-[var(--brand-indigo)]">{row.elo}</td>
                      <td className="px-4 py-3 hidden text-xs font-medium text-muted sm:table-cell">
                        {getPenById(row.equippedPenId).name}
                      </td>
                      <td className="px-4 py-3 font-mono-num font-semibold text-ink">
                        {row.wins}-{row.losses}
                      </td>
                      <td className="px-4 py-3 hidden font-mono-num font-bold text-[var(--brand-brass)] md:table-cell">
                        {row.knockouts}
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        {row.winStreak > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-brass)]/15 px-2 py-0.5 text-xs font-bold text-[var(--brand-brass)]">
                            <Flame className="h-3 w-3" /> {row.winStreak}
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
