import { generateAvatarDataUri } from '@shared/avatar';
import type { UserProfile } from '@shared/types';
import { LogIn, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: UserProfile, needsUsername: boolean) => void;
}

const DEMO_ACCOUNTS = [
  {
    displayName: 'Alex Mercer',
    email: 'alex.mercer@gmail.com',
    avatarUrl: generateAvatarDataUri('Alex Mercer'),
  },
  {
    displayName: 'Priya Sharma',
    email: 'priya.sharma@gmail.com',
    avatarUrl: generateAvatarDataUri('Priya Sharma'),
  },
  {
    displayName: 'Jordan Vance',
    email: 'jordan.vance@gmail.com',
    avatarUrl: generateAvatarDataUri('Jordan Vance'),
  },
];

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [config, setConfig] = useState<{ googleClientId: string | null; demoAuthEnabled: boolean } | null>(null);
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    api
      .getAuthConfig()
      .then(setConfig)
      .catch(() => setConfig({ googleClientId: null, demoAuthEnabled: true }));
  }, [open]);

  useEffect(() => {
    if (!open || !config?.googleClientId || !googleBtnRef.current) return;

    const mountGis = () => {
      const g = (window as unknown as {
        google?: {
          accounts: {
            id: {
              initialize: (opts: { client_id: string; callback: (r: { credential: string }) => void }) => void;
              renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
            };
          };
        };
      }).google;
      if (!g || !googleBtnRef.current) return;
      g.accounts.id.initialize({
        client_id: config.googleClientId!,
        callback: async (response: { credential: string }) => {
          try {
            setLoading(true);
            setError(null);
            const res = await api.googleSignIn(response.credential);
            onSuccess(res.user, res.needsUsername);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
          } finally {
            setLoading(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      g.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        shape: 'rectangular',
      });
    };

    const existing = document.getElementById('gis-script');
    if (existing) {
      mountGis();
      return;
    }

    const script = document.createElement('script');
    script.id = 'gis-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = mountGis;
    document.body.appendChild(script);
  }, [open, config?.googleClientId, onSuccess]);

  if (!open) return null;

  const handleDemoAccount = async (acct: { email: string; displayName: string; avatarUrl?: string }) => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.googleDemoSignIn(acct);
      onSuccess(res.user, res.needsUsername);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customEmail.includes('@')) {
      setError('Enter a valid Google email address.');
      return;
    }
    handleDemoAccount({
      email: customEmail.trim(),
      displayName: customName.trim() || customEmail.split('@')[0],
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="desk-card relative w-full max-w-md rounded-2xl p-6 sm:p-7">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-2 text-muted transition hover:bg-[var(--bg-inset)] hover:text-ink"
          aria-label="Close sign in"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-[0_2px_0_var(--brand-primary-lip)]">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-ink">Sign in with Google</h2>
            <p className="text-xs text-muted">Save ELO rankings, ₹ wallet, and compete online</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--brand-danger)]">
            {error}
          </div>
        )}

        {config?.googleClientId && (
          <div className="desk-inset mb-5 flex flex-col items-center gap-2 rounded-xl p-4">
            <div ref={googleBtnRef} />
            <p className="text-[11px] text-muted">Verified via Google OAuth 2.0</p>
          </div>
        )}

        {config?.demoAuthEnabled && (
          <div className="space-y-4">
            <div className="desk-inset flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted">
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--brand-brass)]" />
              <span>
                {config.googleClientId
                  ? 'Local Google test accounts enabled:'
                  : 'Choose a Google account (includes ₹150 Armory bonus):'}
              </span>
            </div>

            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  disabled={loading}
                  onClick={() => handleDemoAccount(acct)}
                  className="btn-paper flex w-full items-center gap-3 rounded-xl p-3 text-left disabled:opacity-50"
                >
                  <img
                    src={acct.avatarUrl}
                    alt={acct.displayName}
                    className="h-10 w-10 rounded-lg border border-[var(--border-card)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-ink">{acct.displayName}</div>
                    <div className="truncate text-xs text-muted">{acct.email}</div>
                  </div>
                  <span className="rounded-md bg-[var(--bg-inset)] px-2.5 py-1 text-xs font-bold text-[var(--brand-primary)]">
                    Continue
                  </span>
                </button>
              ))}
            </div>

            <form onSubmit={handleCustomSubmit} className="space-y-2.5 border-t border-[var(--border-card)] pt-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-muted">
                Or enter another Google email
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="email"
                  placeholder="you@gmail.com"
                  value={customEmail}
                  onChange={(e) => setCustomEmail(e.target.value)}
                  className="desk-input rounded-xl px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Display Name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="desk-input rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="btn-brand w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
              >
                {loading ? 'Signing in...' : 'Continue with Google Email'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
