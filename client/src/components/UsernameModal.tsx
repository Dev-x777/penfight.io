import type { UserProfile } from '@shared/types';
import { CheckCircle2, Loader2, UserCheck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';

export function UsernameModal({
  open,
  user,
  onComplete,
}: {
  open: boolean;
  user: UserProfile | null;
  onComplete: (updated: UserProfile) => void;
}) {
  const suggested = (user?.displayName || 'Player').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 14) || 'PenAce';
  const [username, setUsername] = useState(suggested);
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && user) {
      const next = (user.displayName || 'PenAce').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16) || 'PenAce';
      setUsername(next);
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const clean = username.trim();
    if (clean.length < 3) {
      setAvailable(false);
      setError('Minimum 3 characters.');
      return;
    }
    setChecking(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.checkUsername(clean);
        setAvailable(res.available);
        setError(res.error ?? null);
      } catch {
        setAvailable(false);
      } finally {
        setChecking(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [username, open]);

  if (!open || !user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!available || saving) return;
    try {
      setSaving(true);
      const res = await api.setUsername(username.trim());
      onComplete(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to claim username.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <form onSubmit={handleSubmit} className="desk-card w-full max-w-md rounded-2xl p-6 sm:p-7">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--brand-brass)] text-white shadow-[0_2px_0_var(--brand-brass-lip)]">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-ink">Claim Unique Username</h2>
            <p className="text-xs text-muted">Your handle appears on the leaderboard and live tables</p>
          </div>
        </div>

        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">Unique Handle</label>
        <div className="relative">
          <input
            type="text"
            value={username}
            maxLength={20}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. FlickLegend99"
            className="desk-input w-full rounded-xl px-4 py-3 pr-10 font-bold"
          />
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted" />
            ) : available ? (
              <CheckCircle2 className="h-4 w-4 text-[var(--brand-pine)]" />
            ) : (
              <XCircle className="h-4 w-4 text-[var(--brand-danger)]" />
            )}
          </div>
        </div>

        <div className="mt-2 min-h-[20px] text-xs font-medium">
          {error ? (
            <span className="text-[var(--brand-danger)]">{error}</span>
          ) : available ? (
            <span className="text-[var(--brand-pine)]">Username is available!</span>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={!available || saving || checking}
          className="btn-brass mt-5 w-full rounded-xl py-3 text-sm font-bold disabled:opacity-45"
        >
          {saving ? 'Claiming...' : 'Lock In Username & Enter Arena'}
        </button>
      </form>
    </div>
  );
}
