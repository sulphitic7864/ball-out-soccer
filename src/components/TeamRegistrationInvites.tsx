import React, { useEffect, useState } from 'react';
import { SignInButton, useAppAuth } from '../auth/AuthProvider.tsx';
import { Check, Mail, X } from 'lucide-react';
import type { LeagueDatabase, TeamInvite } from '../types.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

interface TeamRegistrationInvitesProps {
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  rulesSummary: string;
  waiverDocumentUrl?: string;
  waiverDocumentName?: string;
}

const latestAdultBirthDate = () => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 18);
  return date.toISOString().slice(0, 10);
};

export const TeamRegistrationInvites: React.FC<TeamRegistrationInvitesProps> = ({
  onDatabaseUpdate,
  rulesSummary,
  waiverDocumentUrl,
  waiverDocumentName,
}) => {
  const auth = useAppAuth();
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [error, setError] = useState('');
  const [busyInviteId, setBusyInviteId] = useState('');
  const [acceptanceDetails, setAcceptanceDetails] = useState<
    Record<string, { dateOfBirth: string; waiverSigned: boolean; waiverSignatureName: string }>
  >({});
  const inviteIdFromUrl = new URLSearchParams(window.location.search).get('invite');
  const paymentReturned = new URLSearchParams(window.location.search).get('invitePayment') === 'success';

  useEffect(() => {
    if (!auth.configured || !auth.isLoaded || !auth.isSignedIn || !auth.emailVerified) return;
    let active = true;
    const loadInvites = async () => {
      try {
        const token = await auth.getToken();
        if (!token) throw new Error('Your sign-in session has expired. Sign in again to view invitations.');
        const response = await fetch('/api/registration-invites', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load team invitations.');
        if (active) setInvites(data as TeamInvite[]);
      } catch (requestError) {
        if (active) notifyToastFromMessage(requestError instanceof Error ? requestError.message : 'Could not load invitations.');
      }
    };
    void loadInvites();
    let attempts = 0;
    let timer: number | undefined;
    if (paymentReturned) {
      timer = window.setInterval(() => {
          attempts += 1;
          void loadInvites();
          if (attempts >= 8 && timer !== undefined) window.clearInterval(timer);
        }, 2500);
    }
    return () => {
      active = false;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [auth.configured, auth.email, auth.emailVerified, auth.isLoaded, auth.isSignedIn, paymentReturned]);

  const submitInviteAction = async (invite: TeamInvite, action: 'accept' | 'checkout' | 'decline') => {
    setError('');
    const details = acceptanceDetails[invite.id] || {
      dateOfBirth: '',
      waiverSigned: false,
      waiverSignatureName: '',
    };
    if (action !== 'decline' && (
      !details.waiverSigned ||
      !details.waiverSignatureName.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(details.dateOfBirth)
    )) {
      setError('Enter your date of birth, agree to the waiver, and type your legal name as signature.');
      return;
    }

    setBusyInviteId(invite.id);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const response = await fetch(`/api/registration-invites/${invite.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(action === 'decline' ? {} : details),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update this invitation.');
      if (action === 'checkout' && typeof data.checkoutUrl === 'string') {
        window.location.assign(data.checkoutUrl);
        return;
      }
      if (data.db) onDatabaseUpdate(data.db as LeagueDatabase);
      setInvites((current) => current.filter((entry) => entry.id !== invite.id));
    } catch (requestError) {
      notifyToastFromMessage(requestError instanceof Error ? requestError.message : 'Could not update this invitation.');
    } finally {
      setBusyInviteId('');
    }
  };

  if (!inviteIdFromUrl && !paymentReturned && invites.length === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 pt-5" aria-labelledby="team-invitations-title">
      <div className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-emerald-400" />
          <h2 id="team-invitations-title" className="font-display text-lg font-bold text-white">
            Team Invitations
          </h2>
        </div>
        {!auth.configured ? (
          <p className="mt-2 text-sm text-amber-200">Sign-in is not configured yet. Contact the league administrator.</p>
        ) : !auth.isSignedIn ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-300">
            <span>Sign in with the email address that received the invitation.</span>
            <SignInButton mode="modal">
              <button type="button" className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950">
                Sign in to view
              </button>
            </SignInButton>
          </div>
        ) : !auth.emailVerified ? (
          <p className="mt-2 text-sm text-amber-200">Verify your primary email before accepting a team invitation.</p>
        ) : (
          <>
            {paymentReturned && (
              <p className="mt-2 text-xs text-emerald-300">
                Payment return received. The invitation will update after Stripe confirms the payment.
              </p>
            )}
            {invites.map((invite) => (
              <article
                key={invite.id}
                className={`mt-3 rounded-xl border p-3 ${
                  invite.id === inviteIdFromUrl
                    ? 'border-emerald-400/50 bg-emerald-400/5'
                    : 'border-white/10 bg-[#090D12]'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-semibold text-white">{invite.teamName}</div>
                    <div className="text-xs text-slate-400">
                      {invite.leagueName} · {invite.source === 'open-roster' ? 'Open roster replacement' : 'Team registration'} · {invite.position}
                    </div>
                    <div className="mt-1 text-xs text-emerald-300">
                      {invite.feeDue && invite.feeDue > 0
                        ? `Your roster fee: $${invite.feeDue.toFixed(2)}`
                        : 'No fee due'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {invite.feeDue && invite.feeDue > 0 ? (
                      <button
                        type="button"
                        disabled={busyInviteId === invite.id}
                        onClick={() => void submitInviteAction(invite, 'checkout')}
                        className="min-h-9 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                      >
                        {invite.status === 'Payment Pending' ? 'Continue payment' : 'Accept & pay'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyInviteId === invite.id}
                        onClick={() => void submitInviteAction(invite, 'accept')}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept invite
                      </button>
                    )}
                    {invite.status === 'Pending' && (
                      <button
                        type="button"
                        disabled={busyInviteId === invite.id}
                        onClick={() => void submitInviteAction(invite, 'decline')}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-300 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Decline
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 grid gap-2 rounded-lg border border-white/10 bg-[#111821] p-3 sm:grid-cols-[1fr_1.5fr_2fr]">
                  <div className="sm:col-span-3">
                    <p className="text-[11px] leading-relaxed text-slate-400">{rulesSummary || 'Review and agree to the league liability waiver and rules before accepting.'}</p>
                    {waiverDocumentUrl && (
                      <a
                        href={waiverDocumentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex text-[11px] font-semibold text-emerald-300 underline"
                      >
                        Read {waiverDocumentName || 'the waiver document'} (PDF)
                      </a>
                    )}
                  </div>
                  <label className="text-[11px] text-slate-400">
                    Date of birth (18+)
                    <input
                      type="date"
                      max={latestAdultBirthDate()}
                      value={acceptanceDetails[invite.id]?.dateOfBirth || ''}
                      onChange={(event) => setAcceptanceDetails((current) => ({
                        ...current,
                        [invite.id]: {
                          ...(current[invite.id] || { dateOfBirth: '', waiverSigned: false, waiverSignatureName: '' }),
                          dateOfBirth: event.target.value,
                        },
                      }))}
                      className="mt-1 min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-2 text-xs text-white"
                    />
                  </label>
                  <label className="text-[11px] text-slate-400">
                    Legal name (e-signature)
                    <input
                      type="text"
                      value={acceptanceDetails[invite.id]?.waiverSignatureName || ''}
                      onChange={(event) => setAcceptanceDetails((current) => ({
                        ...current,
                        [invite.id]: {
                          ...(current[invite.id] || { dateOfBirth: '', waiverSigned: false, waiverSignatureName: '' }),
                          waiverSignatureName: event.target.value,
                        },
                      }))}
                      className="mt-1 min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-2 text-xs text-white"
                    />
                  </label>
                  <label className="flex items-center gap-2 self-end text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={acceptanceDetails[invite.id]?.waiverSigned || false}
                      onChange={(event) => setAcceptanceDetails((current) => ({
                        ...current,
                        [invite.id]: {
                          ...(current[invite.id] || { dateOfBirth: '', waiverSigned: false, waiverSignatureName: '' }),
                          waiverSigned: event.target.checked,
                        },
                      }))}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    I have read and agree to the digital liability waiver and league rules.
                  </label>
                </div>
                {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
              </article>
            ))}
            {invites.length === 0 && paymentReturned && (
              <p className="mt-2 text-sm text-slate-300">No pending invitations remain. If the payment was just completed, refresh this page shortly.</p>
            )}
            {invites.length === 0 && inviteIdFromUrl && !paymentReturned && (
              <p className="mt-2 text-sm text-slate-300">No pending invitation was found for this verified email.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
};
