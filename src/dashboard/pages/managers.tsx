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

interface LeagueManagerRow {
  id: string;
  leagueId: string;
  email: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}
import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';

export function ManagersPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { StandardModal, account, db, leagueManagers, managerActionId, managerEmail, managerLeagueId, managerPasswordDrafts, setLeagueManagers, setManagerActionId, setManagerEmail, setManagerLeagueId, setManagerPasswordDrafts, setStatusMsg, useState } = scope;
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [passwordManagerId, setPasswordManagerId] = useState('');
  const [revokeManagerId, setRevokeManagerId] = useState('');
  const [managerModalBusy, setManagerModalBusy] = useState(false);

  const saveRecoveryPassword = async (manager: LeagueManagerRow) => {
    setManagerModalBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account first.');
      const response = await fetch(
        `/api/admin/leagues/${managerLeagueId}/managers/${manager.id}/recovery-password`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ password: managerPasswordDrafts[manager.id] }),
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save custom password.');
      setManagerPasswordDrafts((current) => ({ ...current, [manager.id]: '' }));
      setStatusMsg(result.message || 'Custom password saved and sessions reset.');
      setPasswordManagerId('');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not save custom password.');
    } finally {
      setManagerModalBusy(false);
    }
  };

  const revokeManager = async (manager: LeagueManagerRow) => {
    setManagerModalBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account first.');
      const response = await fetch(
        `/api/admin/leagues/${managerLeagueId}/managers/${manager.id}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not revoke manager access.');
      setLeagueManagers((current) =>
        current.map((entry) =>
          entry.id === manager.id ? { ...entry, revokedAt: new Date().toISOString() } : entry
        )
      );
      setStatusMsg(`Access revoked for ${manager.email}.`);
      setRevokeManagerId('');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not revoke manager access.');
    } finally {
      setManagerModalBusy(false);
    }
  };

  return (
      <>
        <div className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <h2 className="font-display text-xl font-bold text-white">Season League Managers</h2
>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
              Invite a manager by email. They can view this season’s schedule and standings, add roster participants, and enter or correct scores. Their access ends at the season end date or when you mark the season completed.
            </p>
            <button type="button" onClick={() => setInviteModalOpen(true)} disabled={!managerLeagueId} className="mt-5 min-h-11 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 disabled:opacity-50">
              Invite League Manager
            </button>
            <StandardModal
              open={inviteModalOpen}
              title="Invite League Manager"
              description="Choose a competition and send a manager access code by email."
              onClose={() => setInviteModalOpen(false)}
              footer={
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setInviteModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
                  <button type="submit" form="manager-invite-form" disabled={managerActionId !== '' || !managerLeagueId} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                    {managerActionId === 'create' ? 'Sending…' : 'Send Invite'}
                  </button>
                </div>
              }
            >
            <form
              id="manager-invite-form"
              className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              onSubmit={async (event) => {
                event.preventDefault();
                setManagerActionId('create');
                setStatusMsg('');
                try {
                  const token = await account.getToken();
                  if (!token) throw new Error('Sign in with an administrator account to add a manager.');
                  const response = await fetch(`/api/admin/leagues/${managerLeagueId}/managers`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ email: managerEmail }),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error || 'Could not invite league manager.');
                  setManagerEmail('');
                  setStatusMsg(result.message || 'League manager invitation sent.');
                  setInviteModalOpen(false);
                  const listResponse = await fetch(`/api/admin/leagues/${managerLeagueId}/managers`, {
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  const listResult = await listResponse.json();
                  if (!listResponse.ok) throw new Error(listResult.error || 'Manager invited, but list refresh failed.');
                  setLeagueManagers(listResult.managers as LeagueManagerRow[]);
                } catch (error) {
                  setStatusMsg(error instanceof Error ? error.message : 'Could not invite league manager.');
                } finally {
                  setManagerActionId('');
                }
              }}
            >
              <label className="text-xs text-slate-400">
                Season / competition
                <select
                  required
                  value={managerLeagueId}
                  onChange={(event) => setManagerLeagueId(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-400">
                Manager email
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={managerEmail}
                  onChange={(event) => setManagerEmail(event.target.value)}
                  placeholder="manager@example.com"
                  className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>
            </form>
            </StandardModal>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
            <div className="border-b border-white/10 px-5 py-4">
              <h3 className="font-display text-lg font-bold text-white">
                {db.leagues.find((league) => league.id === managerLeagueId)?.name || 'Selected season'} · Manager access
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                A code is sent to the manager’s email. If it is not received, set a custom password and share it securely.
              </p>
            </div>
            {leagueManagers.length === 0 ? (
              <p className="p-5 text-xs text-slate-400">No managers have been invited to this season.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {leagueManagers.map((manager) => {
                  const revoked = Boolean(manager.revokedAt);
                  return (
                    <li key={manager.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-white">{manager.email}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {revoked ? 'Access revoked' : `Access ends ${new Date(manager.expiresAt).toLocaleDateString()}`}
                        </p>
                      </div>
                      {!revoked && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={managerActionId !== ''}
                            onClick={() => setPasswordManagerId(manager.id)}
                            className="min-h-9 rounded-lg border border-amber-400/25 px-3 py-2 text-xs font-semibold text-amber-200 disabled:opacity-50"
                          >
                            Set password
                          </button>
                          <button
                            type="button"
                            disabled={managerActionId !== ''}
                            onClick={() => setRevokeManagerId(manager.id)}
                            className="min-h-9 rounded-lg border border-rose-400/25 px-3 py-2 text-xs font-semibold text-rose-200 disabled:opacity-50"
                          >
                            Revoke access
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <StandardModal
          open={Boolean(passwordManagerId)}
          title="Set manager recovery password"
          description="Choose a temporary or recovery password. The manager must receive it securely."
          onClose={() => {
            if (!managerModalBusy) setPasswordManagerId('');
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" disabled={managerModalBusy} onClick={() => setPasswordManagerId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
              <button type="button" disabled={managerModalBusy || (managerPasswordDrafts[passwordManagerId] || '').length < 12} onClick={() => {
                const manager = leagueManagers.find((entry) => entry.id === passwordManagerId);
                if (manager) void saveRecoveryPassword(manager);
              }} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                {managerModalBusy ? 'Saving…' : 'Save password'}
              </button>
            </div>
          }
        >
          <label className="block text-xs text-slate-300">
            Password (12–128 characters)
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              value={managerPasswordDrafts[passwordManagerId] || ''}
              onChange={(event) => setManagerPasswordDrafts((current) => ({
                ...current,
                [passwordManagerId]: event.target.value,
              }))}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
            />
          </label>
        </StandardModal>
        <StandardModal
          open={Boolean(revokeManagerId)}
          title="Revoke manager access?"
          description="The manager will immediately lose access to this season."
          onClose={() => {
            if (!managerModalBusy) setRevokeManagerId('');
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" disabled={managerModalBusy} onClick={() => setRevokeManagerId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
              <button type="button" disabled={managerModalBusy} onClick={() => {
                const manager = leagueManagers.find((entry) => entry.id === revokeManagerId);
                if (manager) void revokeManager(manager);
              }} className="min-h-10 rounded-lg bg-rose-500 px-4 text-xs font-bold text-white disabled:opacity-50">
                {managerModalBusy ? 'Revoking…' : 'Revoke access'}
              </button>
            </div>
          }
        >
          <p className="text-sm text-slate-300">Revoke access for <strong className="text-white">{leagueManagers.find((entry) => entry.id === revokeManagerId)?.email}</strong>?</p>
        </StandardModal>
      </>
  );
}
