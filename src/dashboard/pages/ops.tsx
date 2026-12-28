import type {
  CompetitionStructure,
  League,
  LeagueDatabase,
  LeagueDivision,
  LeagueFormat,
  LeagueStatus,
  LeagueType,
  RegistrationAudience,
  Match,
  MatchEvent,
  Partner,
  Player,
  SkillLevel,
  StaffMember,
  TournamentEventFormat,
  Venue,
  HostingPlan,
} from '../../types.ts';

import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';

export function OpsPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Copy, CreditCard, Megaphone, StandardModal, Tag, Trash2, account, blastTemplate, blastType, copiedBlast, copiedPaymentLink, createdPaymentLink, db, onDatabaseUpdate, paymentLinkAmount, paymentLinkBusy, paymentLinkDescription, paymentLinkEmail, paymentLinkStatus, promoBusy, promoCodeInput, promoDesc, promoDiscountPercent, promoStatus, setBlastType, setCopiedBlast, setCopiedPaymentLink, setCreatedPaymentLink, setPaymentLinkAmount, setPaymentLinkBusy, setPaymentLinkDescription, setPaymentLinkEmail, setPaymentLinkStatus, setPromoBusy, setPromoCodeInput, setPromoDiscountPercent, setPromoStatus, setStatusMsg, suspendedPlayers, useState } = scope;
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [paymentLinkModalOpen, setPaymentLinkModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'promo-delete'; id: string; code: string }
    | { kind: 'promo-toggle'; id: string; code: string; active: boolean }
    | { kind: 'suspension-clear'; id: string; name: string }
    | null
  >(null);
  const [actionBusy, setActionBusy] = useState(false);
  const getAuthHeaders = async (includeJsonContentType = false): Promise<HeadersInit> => {
    const token = await account.getToken();
    if (!token) throw new Error('Your sign-in session expired. Sign in again.');
    return {
      Authorization: `Bearer ${token}`,
      ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {}),
    };
  };

  const confirmPendingAction = async () => {
    if (!pendingAction || actionBusy) return;
    const action = pendingAction;
    setActionBusy(true);
    try {
      const response = action.kind === 'suspension-clear'
        ? await fetch(`/api/players/${action.id}/clear-suspension`, {
            method: 'POST',
            headers: await getAuthHeaders(),
          })
        : await fetch(
            `/api/promos/${action.id}`,
            action.kind === 'promo-delete'
              ? { method: 'DELETE', headers: await getAuthHeaders() }
              : {
                  method: 'PATCH',
                  headers: await getAuthHeaders(true),
                  body: JSON.stringify({ active: action.active }),
                }
          );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not complete this action.');
      onDatabaseUpdate(data);
      setPromoStatus(
        action.kind === 'promo-delete'
          ? `${action.code} deleted.`
          : action.kind === 'promo-toggle'
            ? `${action.code} ${action.active ? 'activated' : 'paused'}.`
            : `${action.name} marked as served.`
      );
      setPendingAction(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not complete this action.';
      if (pendingAction.kind === 'suspension-clear') setStatusMsg(message);
      else setPromoStatus(message);
    } finally {
      setActionBusy(false);
    }
  };
  return (
      <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Promo Codes */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Promo Codes & Referrals
              </h2>
            </div>

            <button type="button" onClick={() => setPromoModalOpen(true)} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950">
              Create promo code
            </button>
            <StandardModal
              open={promoModalOpen}
              title="Create Promo Code"
              description="Create a code for registrations."
              onClose={() => setPromoModalOpen(false)}
              footer={<div className="flex justify-end"><button type="button" onClick={() => setPromoModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button></div>}
            >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPromoBusy(true);
                setPromoStatus('');
                try {
                  const r = await fetch('/api/promos', {
                    method: 'POST',
                    headers: await getAuthHeaders(true),
                    body: JSON.stringify({
                      code: promoCodeInput,
                      discountPercent: promoDiscountPercent,
                      description: promoDesc,
                    }),
                  });
                  const data = await r.json();
                  if (!r.ok) {
                    setPromoStatus(data.error || 'Could not create the promo code.');
                    return;
                  }
                  onDatabaseUpdate(data);
                  setPromoCodeInput('');
                  setPromoStatus('Promo code added.');
                  setPromoModalOpen(false);
                } catch (error) {
                  setPromoStatus(error instanceof Error ? error.message : 'Could not create the promo code.');
                } finally {
                  setPromoBusy(false);
                }
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                required
                maxLength={64}
                placeholder="CODE (e.g. WINTER75)"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                className="flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono text-white"
              />
              <input
                type="number"
                aria-label="Discount percentage"
                min={1}
                max={100}
                step={1}
                required
                value={promoDiscountPercent}
                onChange={(e) => setPromoDiscountPercent(Number(e.target.value))}
                className="w-20 rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-xs font-mono-num text-white"
              />
              <span className="flex items-center text-xs text-slate-400">%</span>
              <button
                type="submit"
                disabled={promoBusy}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                {promoBusy ? 'Saving…' : 'Create'}
              </button>
            </form>
            </StandardModal>

            {promoStatus && (
              <p role="status" aria-live="polite" className="text-xs text-slate-300">
                {promoStatus}
              </p>
            )}

            <div className="divide-y divide-white/10">
              {db.promoCodes.map((pr) => (
                <div key={pr.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-bold text-amber-300">{pr.code}</span>
                    <span className="text-slate-400 ml-2">
                      {pr.discountPercent !== undefined ? `${pr.discountPercent}% off` : `-$${pr.discountAmount || 0}`} · {pr.uses} uses
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={promoBusy}
                      onClick={() => setPendingAction({ kind: 'promo-toggle', id: pr.id, code: pr.code, active: !pr.active })}
                      className={`rounded px-2.5 py-1 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                        pr.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {pr.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete promo code ${pr.code}`}
                      title={`Delete ${pr.code}`}
                      disabled={promoBusy}
                      onClick={() => setPendingAction({ kind: 'promo-delete', id: pr.id, code: pr.code })}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">Custom Stripe Payment Link</h2>
            </div>
            <button type="button" onClick={() => setPaymentLinkModalOpen(true)} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">
              Create payment link
            </button>
            <StandardModal
              open={paymentLinkModalOpen}
              title="Create Stripe Payment Link"
              description="Create a one-time payment link, optionally emailing it to a recipient."
              onClose={() => setPaymentLinkModalOpen(false)}
              footer={<div className="flex justify-end"><button type="button" onClick={() => setPaymentLinkModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button></div>}
            >
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                setPaymentLinkBusy(true);
                setPaymentLinkStatus('');
                setCreatedPaymentLink('');
                try {
                  const token = await account.getToken();
                  if (!token) {
                    account.openSignIn();
                    throw new Error('Sign in with a verified account to create a payment link.');
                  }
                  const response = await fetch('/api/admin/payment-links', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      amount: Number(paymentLinkAmount),
                      email: paymentLinkEmail,
                      description: paymentLinkDescription,
                    }),
                  });
                  const data = await response.json();
                  if (data.checkoutUrl) setCreatedPaymentLink(data.checkoutUrl);
                  if (!response.ok) {
                    setPaymentLinkStatus(data.error || 'Could not create the payment link.');
                    return;
                  }
                  setPaymentLinkStatus(
                    data.emailSent ? 'Payment link emailed successfully.' : 'Payment link ready to copy and share.'
                  );
                  setPaymentLinkAmount('');
                  setPaymentLinkEmail('');
                  setPaymentLinkDescription('');
                  setPaymentLinkModalOpen(false);
                } catch (error) {
                  setPaymentLinkStatus(error instanceof Error ? error.message : 'Could not create the payment link.');
                } finally {
                  setPaymentLinkBusy(false);
                }
              }}
              className="space-y-3"
            >
              <label className="block text-xs text-slate-300">
                Amount
                <input
                  type="number"
                  required
                  min={0.01}
                  step={0.01}
                  value={paymentLinkAmount}
                  onChange={(event) => setPaymentLinkAmount(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                Recipient email (optional)
                <input
                  type="email"
                  value={paymentLinkEmail}
                  onChange={(event) => setPaymentLinkEmail(event.target.value)}
                  placeholder="Leave blank to copy and share the link"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                Payment description (optional)
                <input
                  type="text"
                  maxLength={120}
                  value={paymentLinkDescription}
                  onChange={(event) => setPaymentLinkDescription(event.target.value)}
                  placeholder="Registration, uniform, or other payment"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <button
                type="submit"
                disabled={paymentLinkBusy}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50"
              >
                {paymentLinkBusy ? 'Creating…' : 'Create payment link'}
              </button>
            </form>
            </StandardModal>
            {paymentLinkStatus && (
              <p role="status" aria-live="polite" className="text-xs text-slate-300">
                {paymentLinkStatus}
              </p>
            )}
            {createdPaymentLink && (
              <div className="space-y-2 rounded-lg border border-white/10 bg-[#090D12] p-3">
                <input
                  readOnly
                  aria-label="Stripe payment URL"
                  value={createdPaymentLink}
                  className="w-full bg-transparent text-xs text-slate-300 outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(createdPaymentLink);
                    setCopiedPaymentLink(true);
                    setTimeout(() => setCopiedPaymentLink(false), 1800);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedPaymentLink ? 'Copied' : 'Copy link'}
                </button>
              </div>
            )}
          </div>

          {/* 1-Click WhatsApp / Email Blast */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-amber-400" />
              <h2 className="font-display text-xl font-bold text-white">
                1-Click WhatsApp / Email Blast
              </h2>
            </div>

            <div className="flex gap-2">
              {[
                { id: 'spots' as const, label: 'Open Spots' },
                { id: 'schedule' as const, label: 'Schedule Drop' },
                { id: 'weather' as const, label: 'Weather Update' },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBlastType(b.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    blastType === b.id ? 'bg-amber-400 text-slate-950' : 'bg-[#090D12] text-slate-300'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <textarea
              readOnly
              rows={3}
              value={blastTemplate}
              className="w-full rounded-xl border border-white/10 bg-[#090D12] p-3 text-xs text-slate-200"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(blastTemplate);
                setCopiedBlast(true);
                setTimeout(() => setCopiedBlast(false), 1800);
              }}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedBlast ? 'Copied to Clipboard!' : 'Copy for Captain WhatsApp Group'}</span>
            </button>
          </div>

          {/* Suspension Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
            <h2 className="font-display text-xl font-bold text-white">
              Red-Card Suspension Manager ({suspendedPlayers.length})
            </h2>
            {suspendedPlayers.length === 0 ? (
              <p className="text-xs text-slate-400">
                No active red-card suspensions. Players issued a Red Card in the Ref Scorekeeper appear here automatically.
              </p>
            ) : (
              suspendedPlayers.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg bg-[#090D12] p-3 text-xs">
                  <span className="font-semibold text-rose-400">{p.name} (Suspended Next Match)</span>
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'suspension-clear', id: p.id, name: p.name })}
                    className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer"
                  >
                    Mark Served
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Waitlist Capture Viewer */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
            <h2 className="font-display text-xl font-bold text-white">
              Early-Bird Interest & Waitlist ({db.waitlist.length})
            </h2>
            <div className="divide-y divide-white/10 max-h-48 overflow-y-auto">
              {db.waitlist.map((w) => {
                const lg = db.leagues.find((l) => l.id === w.leagueId);
                return (
                  <div key={w.id} className="py-2 flex justify-between text-xs">
                    <div>
                      <span className="font-semibold text-white">{w.name}</span>
                      <span className="text-slate-400 ml-2">({w.entryType}) · {w.email}</span>
                    </div>
                    <span className="text-emerald-400">{lg?.name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <StandardModal
          open={pendingAction !== null}
          title={
            pendingAction?.kind === 'promo-delete'
              ? 'Delete promo code?'
              : pendingAction?.kind === 'promo-toggle'
                ? `${pendingAction.active ? 'Activate' : 'Pause'} promo code?`
                : 'Mark suspension served?'
          }
          description="Review this action before continuing."
          onClose={() => {
            if (!actionBusy) setPendingAction(null);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" disabled={actionBusy} onClick={() => setPendingAction(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={actionBusy} onClick={() => void confirmPendingAction()} className={`min-h-10 rounded-lg px-4 text-xs font-bold disabled:opacity-50 ${pendingAction?.kind === 'promo-toggle' ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'}`}>
                {actionBusy ? 'Working…' : pendingAction?.kind === 'promo-delete' ? 'Delete' : pendingAction?.kind === 'promo-toggle' ? (pendingAction.active ? 'Activate' : 'Pause') : 'Mark served'}
              </button>
            </div>
          }
        >
          {pendingAction && (
            <p className="text-sm text-slate-300">
              {pendingAction.kind === 'promo-delete'
                ? <>Delete promo code <strong className="text-white">{pendingAction.code}</strong>? It will no longer be available for registrations.</>
                : pendingAction.kind === 'promo-toggle'
                  ? <>{pendingAction.active ? 'Activate' : 'Pause'} promo code <strong className="text-white">{pendingAction.code}</strong>?</>
                  : <>Mark <strong className="text-white">{pendingAction.name}</strong>&apos;s suspension as served?</>}
            </p>
          )}
        </StandardModal>
      </>
  );
}
