import React, { useEffect, useMemo, useState } from 'react';
import { LifeBuoy, Send, ShieldAlert } from 'lucide-react';
import type { LeagueDatabase, SupportTicket, SupportTicketCategory } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { getPrivateAccessHeaders } from '../utils/privateLeagueAccess.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

type SupportDeskMode = 'player' | 'contact' | 'host' | 'platform';

interface SupportDeskPanelProps {
  db: LeagueDatabase;
  mode: SupportDeskMode;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  initialLeagueId?: string;
}

const categories: { id: SupportTicketCategory; label: string }[] = [
  { id: 'schedules', label: 'Schedules' },
  { id: 'scores', label: 'Scores' },
  { id: 'rosters', label: 'Rosters' },
  { id: 'payments', label: 'Payments' },
  { id: 'conduct', label: 'Conduct' },
  { id: 'other', label: 'Other' },
];

export const SupportDeskPanel: React.FC<SupportDeskPanelProps> = ({
  db,
  mode,
  onDatabaseUpdate,
  initialLeagueId,
}) => {
  const auth = useAppAuth();
  const [leagueId, setLeagueId] = useState(initialLeagueId || '');
  const [category, setCategory] = useState<SupportTicketCategory>('schedules');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [escalateToPlatform, setEscalateToPlatform] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const accountEmail = auth.email?.trim().toLowerCase();
  const registeredLeagueIds = useMemo(
    () =>
      new Set(
        db.players
          .filter(
            (player) =>
              accountEmail &&
              player.email.trim().toLowerCase() === accountEmail &&
              !player.registrationCancelledAt
          )
          .map((player) => player.leagueId)
      ),
    [accountEmail, db.players]
  );
  const playerLeagues = db.leagues.filter((league) => registeredLeagueIds.has(league.id));
  const hostedLeagues = db.leagues.filter((league) => league.ownerUserId === auth.userId);
  const tickets = useMemo(() => {
    const allTickets = db.supportTickets || [];
    if (mode === 'player') {
      return allTickets.filter((ticket) => ticket.createdByUserId === auth.userId);
    }
    if (mode === 'contact') {
      return allTickets.filter(
        (ticket) =>
          ticket.createdByUserId === auth.userId &&
          ticket.escalatedToPlatform &&
          !ticket.leagueId
      );
    }
    if (mode === 'platform') {
      return allTickets.filter((ticket) => ticket.escalatedToPlatform);
    }
    const hostedLeagueIds = new Set(
      db.leagues
        .filter((league) => league.ownerUserId === auth.userId)
        .map((league) => league.id)
    );
    return allTickets.filter((ticket) => hostedLeagueIds.has(ticket.leagueId));
  }, [auth.userId, db.supportTickets, mode]);

  useEffect(() => {
    if (mode === 'contact' || mode === 'platform') return;
    const availableLeagues = mode === 'host' ? hostedLeagues : playerLeagues;
    if (initialLeagueId && availableLeagues.some((league) => league.id === initialLeagueId)) {
      setLeagueId(initialLeagueId);
      return;
    }
    if (!availableLeagues.some((league) => league.id === leagueId)) {
      setLeagueId(availableLeagues[0]?.id || '');
    }
  }, [initialLeagueId, leagueId, mode, playerLeagues, hostedLeagues]);

  const updateDatabase = (result: unknown) => {
    if (result && typeof result === 'object' && 'db' in result) {
      const updatedDb = (result as { db?: LeagueDatabase }).db;
      if (updatedDb?.leagues) {
        onDatabaseUpdate(updatedDb);
        return;
      }
    }
    if (result && typeof result === 'object' && 'leagues' in result) {
      onDatabaseUpdate(result as LeagueDatabase);
    }
  };

  const request = async (path: string, body: Record<string, unknown>) => {
    if (!auth.isSignedIn || !auth.emailVerified) {
      auth.openSignIn();
      return false;
    }
    setBusyAction(path);
    setErrorMessage('');
    try {
      const token = await auth.getToken();
      if (!token) {
        auth.openSignIn();
        return false;
      }
      const response = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(getPrivateAccessHeaders() || {}),
        },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { error?: string; db?: LeagueDatabase } & Partial<LeagueDatabase>;
      if (!response.ok) throw new Error(result.error || 'Could not update the support ticket.');
      updateDatabase(result);
      return true;
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Could not update the support ticket.';
      setErrorMessage(text);
      notifyToastFromMessage(text);
      return false;
    } finally {
      setBusyAction('');
    }
  };

  const submitTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    const created = await request('/api/support/tickets', {
      leagueId: mode === 'contact' ? '' : leagueId,
      category,
      subject,
      text: message,
      contactPlatform: mode === 'contact',
      escalateToPlatform: mode === 'host' && escalateToPlatform,
    });
    if (created) {
      setSubject('');
      setMessage('');
      setEscalateToPlatform(false);
    }
  };

  const submitReply = async (event: React.FormEvent, ticket: SupportTicket) => {
    event.preventDefault();
    const text = replyDrafts[ticket.id]?.trim();
    if (!text) return;
    const sent = await request(`/api/support/tickets/${ticket.id}/reply`, { text });
    if (sent) {
      setReplyDrafts((drafts) => ({ ...drafts, [ticket.id]: '' }));
    }
  };

  const action = async (ticket: SupportTicket, kind: 'escalate' | 'resolve') => {
    await request(`/api/support/tickets/${ticket.id}/${kind}`, {});
  };

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
      <header className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
          {mode === 'platform' ? <ShieldAlert className="h-5 w-5" /> : <LifeBuoy className="h-5 w-5" />}
        </span>
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            {mode === 'player'
              ? 'League host support'
              : mode === 'contact'
                ? 'Contact Platform Support'
                : mode === 'host'
                  ? 'Host support inbox'
                  : 'Platform escalation inbox'}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {mode === 'player'
              ? 'Choose a league or event to send a support ticket directly to its host.'
              : mode === 'contact'
                ? 'Send a private message to the Ball Out platform support team or email us directly.'
                : mode === 'host'
                  ? 'Review and reply to support requests for your competitions. Escalations go to platform support.'
                  : 'Host escalations and player messages are collected here for the platform owner.'}
          </p>
          {mode === 'contact' && (
            <a
              href={`mailto:${db.brand.supportEmail || 'lifeis2fresh@gmail.com'}?subject=${encodeURIComponent('Ball Out Platform Support')}`}
              className="mt-2 inline-block text-sm font-semibold text-emerald-300 underline"
            >
              Email {db.brand.supportEmail || 'lifeis2fresh@gmail.com'}
            </a>
          )}
        </div>
      </header>

      {(mode === 'player' || mode === 'contact') && (
        <form onSubmit={submitTicket} className="grid gap-3 rounded-xl border border-white/10 bg-[#090D12] p-4 sm:grid-cols-2">
          {!auth.isSignedIn || !auth.emailVerified ? (
            <div className="sm:col-span-2">
              <p className="text-sm text-slate-300">Sign in with a verified account to open a support ticket.</p>
              <button
                type="button"
                onClick={auth.openSignIn}
                className="mt-3 min-h-9 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950"
              >
                Sign in
              </button>
            </div>
          ) : mode === 'player' && playerLeagues.length === 0 ? (
            <p className="text-sm text-slate-400 sm:col-span-2">
              Register in a league or event before opening a host support ticket.
            </p>
          ) : (
            <>
              {mode === 'player' && (
                <label className="text-xs font-medium text-slate-300">
                  League or event
                  <select
                    required
                    value={leagueId}
                    onChange={(event) => setLeagueId(event.target.value)}
                    className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white"
                  >
                    {playerLeagues.map((league) => (
                      <option key={league.id} value={league.id}>{league.name}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="text-xs font-medium text-slate-300">
                Category
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as SupportTicketCategory)}
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white"
                >
                  {categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-300 sm:col-span-2">
                Subject
                <input
                  required
                  maxLength={120}
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-medium text-slate-300 sm:col-span-2">
                {mode === 'contact' ? 'How can Platform Support help?' : 'How can the host help?'}
                <textarea
                  required
                  maxLength={2000}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={4}
                  className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </label>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" /> {mode === 'contact' ? 'Send to Platform Support' : 'Send to league host'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {mode === 'host' && (
        <form onSubmit={submitTicket} className="grid gap-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <h3 className="text-sm font-bold text-white">Contact Platform Support</h3>
            <p className="mt-1 text-xs text-slate-400">For billing, Stripe, platform technical issues, or an escalation that needs owner review.</p>
          </div>
          <label className="text-xs font-medium text-slate-300">
            Competition
            <select required value={leagueId} onChange={(event) => setLeagueId(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white">
              {hostedLeagues.map((league) => <option key={league.id} value={league.id}>{league.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-300">
            Category
            <select value={category} onChange={(event) => setCategory(event.target.value as SupportTicketCategory)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white">
              <option value="payments">Billing / Stripe</option>
              <option value="other">Platform technical issue</option>
              <option value="schedules">Schedule</option>
              <option value="scores">Score</option>
              <option value="rosters">Roster</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">
            Subject
            <input required maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white" />
          </label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">
            Describe the issue
            <textarea required maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)} rows={4} className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white" />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
            <input type="checkbox" checked={escalateToPlatform} onChange={(event) => setEscalateToPlatform(event.target.checked)} />
            Escalate this request to Platform Support
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={Boolean(busyAction) || hostedLeagues.length === 0} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
              <Send className="h-4 w-4" /> Send platform support request
            </button>
          </div>
        </form>
      )}

      {errorMessage && <p role="alert" className="text-sm text-rose-300">{errorMessage}</p>}

      <div className="space-y-3">
        {tickets.map((ticket) => (
          <article key={ticket.id} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-white">{ticket.subject}</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {db.leagues.find((league) => league.id === ticket.leagueId)?.name ||
                    (ticket.escalatedToPlatform && !ticket.leagueId ? 'Platform Support' : 'Competition')} ·{' '}
                  {categories.find((entry) => entry.id === ticket.category)?.label || 'Other'} ·{' '}
                  {ticket.createdByName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                  ticket.status === 'resolved'
                    ? 'bg-slate-500/15 text-slate-300'
                    : 'bg-amber-400/10 text-amber-200'
                }`}>
                  {ticket.status}
                </span>
                {ticket.escalatedToPlatform && (
                  <span className="rounded-full bg-rose-400/10 px-2.5 py-1 text-[10px] font-bold uppercase text-rose-200">
                    Platform escalation
                  </span>
                )}
              </div>
            </div>
            <div className="mt-4 space-y-2">
              {ticket.messages.map((entry) => (
                <div key={entry.id} className="rounded-lg border border-white/5 bg-[#111821] p-3">
                  <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-400">
                    <span className="font-semibold text-emerald-200">
                      {entry.authorName} · {entry.authorRole === 'admin' ? 'Platform Support' : entry.authorRole}
                    </span>
                    <time>{new Date(entry.createdAt).toLocaleString()}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{entry.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={(event) => void submitReply(event, ticket)} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                required
                maxLength={2000}
                value={replyDrafts[ticket.id] || ''}
                onChange={(event) =>
                  setReplyDrafts((drafts) => ({ ...drafts, [ticket.id]: event.target.value }))
                }
                placeholder="Write a reply…"
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white"
              />
              <button
                type="submit"
                disabled={Boolean(busyAction)}
                className="min-h-10 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Reply
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {mode === 'host' && !ticket.escalatedToPlatform && ticket.status !== 'resolved' && (
                <button
                  type="button"
                  onClick={() => void action(ticket, 'escalate')}
                  disabled={Boolean(busyAction)}
                  className="min-h-9 rounded-lg border border-rose-400/30 px-3 py-2 text-xs font-semibold text-rose-200 disabled:opacity-50"
                >
                  Escalate to platform
                </button>
              )}
              {ticket.status !== 'resolved' && (
                <button
                  type="button"
                  onClick={() => void action(ticket, 'resolve')}
                  disabled={Boolean(busyAction)}
                  className="min-h-9 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-300 disabled:opacity-50"
                >
                  Mark resolved
                </button>
              )}
            </div>
          </article>
        ))}
        {tickets.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-[#090D12] p-6 text-center text-sm text-slate-400">
            {mode === 'player'
              ? 'No support tickets yet.'
              : mode === 'contact'
                ? 'No Platform Support messages yet.'
                : mode === 'host'
                  ? 'No player support requests have reached your host inbox.'
                  : 'No platform support messages are waiting for review.'}
          </p>
        )}
      </div>
    </section>
  );
};
