import { FREE_STARTER_PEN_IDS, PENS } from '@shared/pens';
import type { PenSpec, UserProfile } from '@shared/types';
import { Check, IndianRupee, Lock, Plus, ShoppingBag, Sparkles, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client';
import { PenPreviewCanvas } from '../game/ArenaThumbnailCanvas';

export function ArmoryView({
  equippedPenId,
  user,
  onSelectPen,
  onUserUpdated,
  onRequireSignIn,
}: {
  equippedPenId: string;
  user: UserProfile | null;
  onSelectPen: (penId: string) => void;
  onUserUpdated: (user: UserProfile) => void;
  onRequireSignIn: () => void;
}) {
  const [checkoutPen, setCheckoutPen] = useState<PenSpec | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'upi_demo'>('wallet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [purchasedBanner, setPurchasedBanner] = useState<string | null>(null);

  const ownedSet = new Set(user?.ownedPenIds ?? FREE_STARTER_PEN_IDS);
  const walletRs = user?.walletBalanceRs ?? 0;

  const animatedPens = PENS.filter((p) => p.priceRs > 0);
  const starterPens = PENS.filter((p) => p.priceRs === 0);

  const handleOpenPurchase = (pen: PenSpec) => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    setError(null);
    setPaymentMethod(walletRs >= pen.priceRs ? 'wallet' : 'upi_demo');
    setCheckoutPen(pen);
  };

  const handleConfirmPurchase = async () => {
    if (!checkoutPen) return;
    try {
      setBusy(true);
      setError(null);
      const res = await api.purchasePen(checkoutPen.id, paymentMethod);
      onUserUpdated(res.user);
      setPurchasedBanner(`${checkoutPen.name} unlocked and equipped!`);
      setCheckoutPen(null);
      window.setTimeout(() => setPurchasedBanner(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTopUp = async () => {
    try {
      setBusy(true);
      const res = await api.topUpWallet(100);
      onUserUpdated(res.user);
      setError(null);
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  };

  const renderPenCard = (pen: PenSpec) => {
    const equipped = pen.id === equippedPenId;
    const isOwned = pen.priceRs === 0 || ownedSet.has(pen.id);
    const isAnimated = pen.animationStyle !== 'none';

    return (
      <div
        key={pen.id}
        className={`desk-card flex flex-col justify-between rounded-2xl p-5 transition ${
          equipped
            ? 'border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20'
            : isAnimated
              ? 'border-[var(--brand-brass)]/60'
              : ''
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="desk-inset rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                  {pen.category}
                </span>
                {isAnimated && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-brass)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--brand-brass)]">
                    <Sparkles className="h-3 w-3" /> Animated FX
                  </span>
                )}
              </div>
              <h3 className="font-display mt-1.5 text-xl font-bold text-ink">{pen.name}</h3>
            </div>

            {equipped ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--brand-primary)] px-2.5 py-1 text-xs font-bold text-white">
                <Check className="h-3.5 w-3.5" /> Equipped
              </span>
            ) : pen.priceRs > 0 && !isOwned ? (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-[var(--brand-brass)] px-2.5 py-1 font-mono-num text-xs font-extrabold text-white">
                <IndianRupee className="h-3 w-3" />
                {pen.priceRs}
              </span>
            ) : isAnimated ? (
              <span className="rounded-md bg-[var(--brand-pine-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--brand-pine)]">
                Owned
              </span>
            ) : null}
          </div>

          <div
            className={`my-4 flex items-center justify-center rounded-xl py-2.5 border ${
              isAnimated
                ? 'border-[var(--border-card)] bg-[#191815]'
                : 'desk-inset'
            }`}
          >
            <PenPreviewCanvas penId={pen.id} />
          </div>

          <p className="text-xs leading-relaxed text-muted">{pen.tagline}</p>
          {pen.fxDescription && (
            <div className="mt-2 rounded-lg bg-[var(--bg-inset)] px-2.5 py-1.5 text-[11px] font-semibold text-ink">
              FX: {pen.fxDescription}
            </div>
          )}

          <div className="mt-4 space-y-2 text-xs">
            {[
              ['Knockout Power', pen.powerRating, 'bg-[var(--brand-primary)]'],
              ['Spin Velocity', pen.spinRating, 'bg-[var(--brand-indigo)]'],
              ['Desk Control', pen.controlRating, 'bg-[var(--brand-pine)]'],
            ].map(([label, val, barColor]) => (
              <div key={String(label)}>
                <div className="mb-1 flex justify-between font-medium text-muted">
                  <span>{label}</span>
                  <span className="font-mono-num font-bold text-ink">{val}/10</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-inset)]">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Number(val) * 10}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {isOwned ? (
          <button
            onClick={() => onSelectPen(pen.id)}
            className={`mt-5 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
              equipped
                ? 'border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]'
                : 'btn-brand'
            }`}
          >
            {equipped ? (
              <>
                <Check className="h-4 w-4" /> Equipped
              </>
            ) : (
              `Equip ${pen.name}`
            )}
          </button>
        ) : (
          <button
            onClick={() => handleOpenPurchase(pen)}
            className="btn-brass mt-5 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold"
          >
            <ShoppingBag className="h-4 w-4" /> Buy for ₹{pen.priceRs}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      {/* Header + Wallet Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-card)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">Pen Armory &amp; Signature Shop</h1>
          <p className="mt-1 text-sm text-muted">
            Equip balanced starter pens or unlock animated Signature Pens exclusively priced from ₹25 to ₹100.
          </p>
        </div>

        <div className="desk-card flex items-center gap-3 rounded-xl px-4 py-2.5">
          <Wallet className="h-4 w-4 text-[var(--brand-brass)]" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Wallet Balance</div>
            <div className="font-mono-num text-base font-extrabold text-ink">
              {user ? `₹${walletRs}` : 'Sign in (₹150 Bonus)'}
            </div>
          </div>
          {user && (
            <button
              onClick={handleTopUp}
              disabled={busy}
              className="btn-paper ml-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold"
              title="Add ₹100 test funds"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--brand-pine)]" /> ₹100
            </button>
          )}
        </div>
      </div>

      {purchasedBanner && (
        <div className="rounded-xl border border-[var(--brand-pine)]/40 bg-[var(--brand-pine-soft)] px-4 py-3 text-sm font-bold text-[var(--brand-pine)]">
          {purchasedBanner}
        </div>
      )}

      {/* Animated Premium Pens Showcase (₹25 - ₹100) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--brand-brass)]" />
            <h2 className="font-display text-2xl font-bold text-ink">
              Signature Animated Editions <span className="text-sm font-semibold text-muted">(₹25 – ₹100)</span>
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-inset)] px-2.5 py-1 text-xs font-semibold text-muted">
            <Lock className="h-3.5 w-3.5" /> Purchase-only live FX
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {animatedPens.map(renderPenCard)}
        </div>
      </section>

      {/* Starter Armory */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-ink">Starter Stationery Collection</h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {starterPens.map(renderPenCard)}
        </div>
      </section>

      {/* Checkout Purchase Modal */}
      {checkoutPen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="desk-card relative w-full max-w-md rounded-2xl p-6">
            <button
              onClick={() => setCheckoutPen(null)}
              className="absolute right-4 top-4 rounded-lg p-2 text-muted hover:bg-[var(--bg-inset)] hover:text-ink"
              aria-label="Close checkout"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="text-xs font-bold uppercase tracking-wider text-[var(--brand-brass)]">
              Armory Checkout
            </div>
            <h3 className="font-display mt-1 text-2xl font-bold text-ink">{checkoutPen.name}</h3>
            <p className="mt-0.5 text-xs text-muted">{checkoutPen.fxDescription}</p>

            <div className="my-4 flex items-center justify-center rounded-xl border border-[var(--border-card)] bg-[#191815] py-3">
              <PenPreviewCanvas penId={checkoutPen.id} />
            </div>

            <div className="desk-inset mb-4 flex items-center justify-between rounded-xl px-4 py-3">
              <span className="text-sm font-semibold text-muted">Price</span>
              <span className="font-mono-num text-xl font-extrabold text-[var(--brand-brass)]">
                ₹{checkoutPen.priceRs}
              </span>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => setPaymentMethod('wallet')}
                className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm font-bold transition ${
                  paymentMethod === 'wallet'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-ink'
                    : 'border-[var(--border-card)] bg-[var(--bg-inset)] text-muted'
                }`}
              >
                <span>Pay with Game Wallet</span>
                <span className="font-mono-num">Balance: ₹{walletRs}</span>
              </button>

              <button
                onClick={() => setPaymentMethod('upi_demo')}
                className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm font-bold transition ${
                  paymentMethod === 'upi_demo'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-ink'
                    : 'border-[var(--border-card)] bg-[var(--bg-inset)] text-muted'
                }`}
              >
                <span>Instant UPI (Demo Checkout)</span>
                <span className="font-mono-num text-[var(--brand-pine)]">₹{checkoutPen.priceRs}</span>
              </button>
            </div>

            {error && (
              <div className="mt-3 rounded-xl border border-[var(--brand-danger)]/40 bg-[var(--brand-danger-soft)] px-3 py-2 text-xs text-[var(--brand-danger)]">
                {error}
              </div>
            )}

            <div className="mt-5 flex gap-2.5">
              <button onClick={() => setCheckoutPen(null)} className="btn-paper flex-1 rounded-xl py-2.5 text-sm font-bold">
                Cancel
              </button>
              <button
                onClick={handleConfirmPurchase}
                disabled={busy || (paymentMethod === 'wallet' && walletRs < checkoutPen.priceRs)}
                className="btn-brass flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-45"
              >
                {busy ? 'Unlocking...' : `Pay ₹${checkoutPen.priceRs} & Equip`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
