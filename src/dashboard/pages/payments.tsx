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

export function PaymentsPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { AlertTriangle, DollarSign, Edit3, Save, Send, StandardModal, account, balanceDueDateDrafts, db, editingTeamId, onDatabaseUpdate, savingBalanceDueDateLeagueId, setBalanceDueDateDrafts, setEditingTeamId, setSavingBalanceDueDateLeagueId, setStatusMsg, setTeamDraft, teamDraft, useState } = scope;
  const [editingDueDateLeagueId, setEditingDueDateLeagueId] = useState('');
  const [pendingAction, setPendingAction] = useState<{ kind: 'cancel' | 'record-payment'; teamId: string; teamName: string; leagueId: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const editingTeam = db.teams.find((team) => team.id === editingTeamId);

  const confirmPendingAction = async () => {
    if (!pendingAction || actionBusy) return;
    const action = pendingAction;
    setActionBusy(true);
    try {
      if (action.kind === 'record-payment') {
        const response = await fetch(`/api/teams/${action.teamId}/record-payment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not record this payment.');
        onDatabaseUpdate(data);
        setStatusMsg(`Payment recorded for ${action.teamName}.`);
      } else {
        const token = await account.getToken();
        if (!token) throw new Error('Sign in with an administrator account to cancel a team.');
        const response = await fetch(
          `/api/admin/leagues/${action.leagueId}/teams/${action.teamId}/cancel-registration`,
          { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not cancel this team.');
        onDatabaseUpdate(result.db);
        const notificationMessage =
          result.waitlistNotification === 'sent'
            ? ' The next eligible waitlist entry was emailed.'
            : result.waitlistNotification === 'not-configured'
              ? ' SMTP is not configured, so no waitlist email was sent.'
              : result.waitlistNotification === 'failed'
                ? ' The next waitlist email failed; review server logs and retry after correcting SMTP.'
                : '';
        setStatusMsg(`Cancelled ${action.teamName}; refund handling remains manual.${notificationMessage}`);
      }
      setPendingAction(null);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not complete the payment action.');
    } finally {
      setActionBusy(false);
    }
  };
  return (
        <div className="rounded-2xl border border-white/10 bg-[#111821] overflow-hidden">
          <div className="border-b border-white/10 bg-emerald-500/5 p-5">
            <h2 className="font-display text-lg font-bold text-white">Automatic Team Balance Due Dates</h2>
            <p className="mt-1 text-xs text-slate-400">
              Saved cards are charged on the due date. Captains can pay the outstanding balance
at any time, and you can extend the date even after a league starts.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {db.leagues.map((league) => {
                const dueDate = Object.prototype.hasOwnProperty.call(balanceDueDateDrafts, league.id)
                  ? balanceDueDateDrafts[league.id]
                  : league.teamBalanceDueDate || '';
                return (
                  <div
                    key={league.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#090D12] p-3"
                  >
                    <span className="text-xs font-semibold text-slate-200">{league.name} · Due {dueDate || 'not set'}</span>
                    <button type="button" onClick={() => setEditingDueDateLeagueId(league.id)} className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
                      Edit due date
                    </button>
                    <StandardModal
                      open={editingDueDateLeagueId === league.id}
                      title={`Team balance due date · ${league.name}`}
                      description="Choose when automatic balance collection begins."
                      onClose={() => {
                        if (savingBalanceDueDateLeagueId !== league.id) setEditingDueDateLeagueId('');
                      }}
                      footer={
                        <div className="flex justify-end gap-2">
                          <button type="button" disabled={savingBalanceDueDateLeagueId === league.id} onClick={() => setEditingDueDateLeagueId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
                          <button type="submit" form={`balance-due-date-${league.id}`} disabled={savingBalanceDueDateLeagueId === league.id || !account.isSignedIn || !account.emailVerified} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 disabled:opacity-50">
                            {savingBalanceDueDateLeagueId === league.id ? 'Saving…' : 'Save Due Date'}
                          </button>
                        </div>
                      }
                    >
                  <form
                    id={`balance-due-date-${league.id}`}
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!dueDate) {
                        setStatusMsg('Choose a due date for automatic team balance collection.');
                        return;
                      }
                      setSavingBalanceDueDateLeagueId(league.id);
                      try {
                        const token = await account.getToken();
                        if (!token) throw new Error('Sign in with an authorized admin account first.');
                        const response = await fetch(`/api/admin/leagues/${league.id}/team-balance-due-date`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                          },
                          body: JSON.stringify({ dueDate }),
                        });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || 'Could not save the team balance due date.');
                        onDatabaseUpdate(result.db);
                        setBalanceDueDateDrafts((current) => ({ ...current, [league.id]: dueDate }));
                        setStatusMsg(
                          `Team balance collection is scheduled for ${league.name} on ${dueDate}.`
                        );
                        setEditingDueDateLeagueId('');
                      } catch (error) {
                        setStatusMsg(error instanceof Error ? error.message : 'Could not save the due date.');
                      } finally {
                        setSavingBalanceDueDateLeagueId('');
                      }
                    }}
                  >
                    <label className="min-w-[180px] flex-1 text-[10px] text-slate-400">
                      {league.name} · team balance due
                      <input
                        type="date"
                        required
                        value={dueDate}
                        onChange={(event) =>
                          setBalanceDueDateDrafts((current) => ({
                            ...current,
                            [league.id]: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-sm text-white"
                      />
                    </label>
                  </form>
                    </StandardModal>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Fee &amp; Payment Ledger (Player-Formed Teams)
              </h2>
              <p className="text-xs text-slate-400">
                Admin does not manually register teams. Squads appear here once players create and join teams in the League Hub.
              </p>
            </div>
            <span className="text-xs text-slate-400 shrink-0">{db.teams.length} Teams</span>
          </div>
          {db.teams.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No player-formed teams registered yet. Teams appear here automatically as soon as players create or join squads in the League Hub &amp; Clubhouse.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-[#090D12] text-[11px] font-semibold text-slate-400">
                    <th className="py-3 px-4">Team</th>
                    <th className="py-3 px-4">League</th>
                    <th className="py-3 px-3 text-right">Total Fee</th>
                    <th className="py-3 px-3 text-right">Paid</th>
                    <th className="py-3 px-3 text-right">Due</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {db.teams.map((tm) => {
                    const lg = db.leagues.find((l) => l.id === tm.leagueId);
                    const due = Math.max(0, tm.totalFee - tm.amountPaid);
                    const teamHasFixtures = db.matches.some(
                      (match) =>
                        match.leagueId === tm.leagueId &&
                        (match.homeTeamId === tm.id || match.awayTeamId === tm.id)
                    );
                    return (
                      <tr key={tm.id}>
                        <td className="py-3 px-4 font-semibold text-white">{tm.name}</td>
                        <td className="py-3 px-4 text-slate-300">{lg?.name}</td>
                        <td className="py-3 px-3 text-right font-mono-num">${tm.totalFee}</td>
                        <td className="py-3 px-3 text-right font-mono-num text-emerald-400">${tm.amountPaid}</td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-400">${due}</td>
                        <td className="py-3 px-4">
                          {tm.registrationUnavailable ? (
                            <span className="text-rose-300 font-semibold">Cancelled · refund handled manually</span>
                          ) : due === 0 || tm.registrationStatus === 'Complete' ? (
                            <span className="text-emerald-400 font-semibold">Complete (Paid in Full)</span>
                          ) : (
                            <span className="text-amber-400 font-semibold inline-flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5" /> Pending Payment (${due} due)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {!tm.registrationUnavailable && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTeamId(tm.id);
                                  setTeamDraft({
                                    name: tm.name,
                                    totalFee: tm.totalFee,
                                    amountPaid: tm.amountPaid,
                                  });
                                }}
                                className="rounded border border-white/15 px-2.5 py-1 text-slate-200 cursor-pointer inline-flex items-center gap-1"
                              >
                                <Edit3 className="h-3 w-3" /> Edit
                              </button>
                            )}
                                {!tm.registrationUnavailable && (
                                  <button
                                    type="button"
                                    disabled={teamHasFixtures}
                                    title={
                                      teamHasFixtures
                                        ? 'Teams with scheduled or completed fixtures cannot be cancelled here.'
                                        : 'Cancel team registration and open a capacity-waitlist spot.'
                                    }
                                    onClick={() => setPendingAction({ kind: 'cancel', teamId: tm.id, teamName: tm.name, leagueId: tm.leagueId })}
                                    className="rounded border border-rose-400/30 px-2.5 py-1 text-rose-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    Cancel Registration
                                  </button>
                                )}
                                {!tm.registrationUnavailable && due > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const r = await fetch(`/api/teams/${tm.id}/remind`, { method: 'POST' });
                                        if (r.ok) {
                                          onDatabaseUpdate(await r.json());
                                          setStatusMsg(`Reminder sent to ${tm.captainName}.`);
                                        }
                                      }}
                                      className="rounded border border-white/15 px-2.5 py-1 text-slate-200 cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <Send className="h-3 w-3" /> Remind
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPendingAction({ kind: 'record-payment', teamId: tm.id, teamName: tm.name, leagueId: tm.leagueId })}
                                      className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <DollarSign className="h-3 w-3" /> Paid
                                    </button>
                                  </>
                                )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <StandardModal
            open={Boolean(editingTeam)}
            title={editingTeam ? `Edit ${editingTeam.name}` : 'Edit team payment'}
            description="Update the team name, total fee, or amount paid."
            onClose={() => setEditingTeamId('')}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingTeamId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
                <button type="submit" form="edit-team-payment-form" className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">Save Changes</button>
              </div>
            }
          >
            {editingTeam && (
              <form
                id="edit-team-payment-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  try {
                    const response = await fetch(`/api/teams/${editingTeam.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(teamDraft),
                    });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error || 'Could not update team payment details.');
                    onDatabaseUpdate(data);
                    setEditingTeamId('');
                    setStatusMsg(`Updated ${teamDraft.name} fee & payment details.`);
                  } catch (error) {
                    setStatusMsg(error instanceof Error ? error.message : 'Could not update team payment details.');
                  }
                }}
                className="grid gap-3 sm:grid-cols-2"
              >
                <label className="text-xs text-slate-300">
                  Team name
                  <input value={teamDraft.name} onChange={(event) => setTeamDraft((current) => ({ ...current, name: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white" />
                </label>
                <label className="text-xs text-slate-300">
                  Total fee
                  <input type="number" min={0} value={teamDraft.totalFee} onChange={(event) => setTeamDraft((current) => ({ ...current, totalFee: Number(event.target.value) }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white" />
                </label>
                <label className="text-xs text-slate-300">
                  Amount paid
                  <input type="number" min={0} value={teamDraft.amountPaid} onChange={(event) => setTeamDraft((current) => ({ ...current, amountPaid: Number(event.target.value) }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white" />
                </label>
              </form>
            )}
          </StandardModal>
          <StandardModal
            open={pendingAction !== null}
            title={pendingAction?.kind === 'cancel' ? 'Cancel team registration?' : 'Record payment?'}
            description="Review this payment-status change before continuing."
            onClose={() => {
              if (!actionBusy) setPendingAction(null);
            }}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" disabled={actionBusy} onClick={() => setPendingAction(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
                <button type="button" disabled={actionBusy} onClick={() => void confirmPendingAction()} className={`min-h-10 rounded-lg px-4 text-xs font-bold disabled:opacity-50 ${pendingAction?.kind === 'cancel' ? 'bg-rose-500 text-white' : 'bg-emerald-500 text-slate-950'}`}>
                  {actionBusy ? 'Working…' : pendingAction?.kind === 'cancel' ? 'Cancel registration' : 'Record payment'}
                </button>
              </div>
            }
          >
            {pendingAction?.kind === 'cancel' ? (
              <p className="text-sm text-slate-300">Cancel <strong className="text-white">{pendingAction.teamName}</strong>&apos;s registration? This opens the spot and notifies the next eligible waitlist entry. Any refund must be handled manually.</p>
            ) : pendingAction && (
              <p className="text-sm text-slate-300">Mark a payment as received for <strong className="text-white">{pendingAction.teamName}</strong>? Only confirm after payment has actually been received.</p>
            )}
          </StandardModal>
        </div>
  );
}
