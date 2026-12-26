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

export function RostersPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Plus, StandardModal, Trash2, UserPlus, account, adminTeamCaptainEmail, adminTeamCaptainGender, adminTeamCaptainName, adminTeamCaptainPosition, adminTeamGenderOptions, adminTeamLeague, adminTeamLeagueId, adminTeamName, busy, db, deletingTeamId, handleAdminAddRosterPlayer, handleAdminCreateTeam, handleAdminDeleteTeam, isPickupTournamentFormat, removingParticipantId, rosterGenderOptions, rosterLeagueId, rosterLeagueParticipants, rosterManagerLeague, rosterManagerPlayers, rosterManagerTeam, rosterManagerTeams, rosterNotice, rosterPlayerEmail, rosterPlayerGender, rosterPlayerName, rosterPlayerPosition, rosterTeamId, setAdminTeamCaptainEmail, setAdminTeamCaptainGender, setAdminTeamCaptainName, setAdminTeamCaptainPosition, setAdminTeamLeagueId, setAdminTeamName, setParticipantPendingRemoval, setRosterLeagueId, setRosterNotice, setRosterPlayerEmail, setRosterPlayerGender, setRosterPlayerName, setRosterPlayerPosition, setRosterTeamId, setTeamPendingRemoval, teamPendingRemoval, useEffect, useState } = scope;
  const [createTeamModalOpen, setCreateTeamModalOpen] = useState(false);
  const [addPlayerModalOpen, setAddPlayerModalOpen] = useState(false);
  useEffect(() => {
    if (rosterNotice?.type === 'success') {
      setCreateTeamModalOpen(false);
      setAddPlayerModalOpen(false);
    }
  }, [rosterNotice]);
  return (
        <div className="space-y-5">
          {rosterNotice && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2.5 text-xs ${
                rosterNotice.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {rosterNotice.message}
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
            <div className="flex flex-col gap-3 border-b border-white/10 p-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-white">Registered Participants</h2>
                <p className="mt-1 text-xs text-slate
-400">
                  View everyone registered in a league, tournament, pickup session, or event. Removing a person does not automatically refund payments.
                </p>
              </div>
              <label className="w-full text-xs text-slate-400 sm:max-w-xs">
                Competition
                <select
                  value={rosterLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    setRosterLeagueId(nextLeagueId);
                    setRosterTeamId(db.teams.find((team) => team.leagueId === nextLeagueId)?.id || '');
                  }}
                  className="mt-1 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {db.leagues.map((league) => {
                    const category =
                      league.leagueType === 'League'
                        ? 'League'
                        : isPickupTournamentFormat(league.tournamentEventFormat)
                          ? `Pickup ${league.sport || 'Soccer'}`
                          : league.tournamentEventFormat === 'two-team-event'
                            ? 'Event'
                            : 'Tournament';
                    return (
                      <option key={league.id} value={league.id}>
                        {league.name} · {category}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
            {!rosterManagerLeague ? (
              <p className="p-5 text-xs text-slate-400">No competitions are available.</p>
            ) : rosterLeagueParticipants.length === 0 ? (
              <p className="p-5 text-xs text-slate-400">
                No participants are currently registered in {rosterManagerLeague.name}.
              </p>
            ) : (
              <ul className="divide-y divide-white/5">
                {rosterLeagueParticipants.map((player) => {
                  const playerTeam = db.teams.find((team) => team.id === player.teamId);
                  return (
                    <li
                      key={player.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">{player.name}</span>
                          {player.isCaptain && (
                            <span className="rounded border border-emerald-500/20 bg-emerald-500/5 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Captain
                            </span>
                          )}
                        </div>
                        <p className="mt-1 break-all text-xs text-slate-400">
                          {player.email} · {playerTeam?.name || 'Unassigned'} · {player.position} · {player.gender || 'Male'}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          {player.registrationStatus || 'Pending Payment'} · ${player.registrationPaidAmount || 0} paid ·{' '}
                          {player.waiverSigned ? 'Waiver signed' : 'Waiver pending'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRosterNotice(null);
                          setParticipantPendingRemoval(player);
                        }}
                        disabled={removingParticipantId !== ''}
                        aria-label={`Remove ${player.name} from ${rosterManagerLeague.name}`}
                        className="min-h-9 shrink-0 rounded-lg border border-rose-400/25 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {removingParticipantId === player.id ? 'Removing…' : 'Remove participant'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-xl font-bold text-white">Create a Team and Add Its Captain</h2>
              <p className="mt-1 text-xs text-slate-400">
                Choose any league, create the team, and link its captain by email. This does not record payment or sign a waiver.
              </p>
            </div>
            <button type="button" onClick={() => setCreateTeamModalOpen(true)} className="min-h-11 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">
              Create Team &amp; Add Captain
            </button>
            <StandardModal
              open={createTeamModalOpen}
              title="Create a Team and Add Its Captain"
              description="Create the team and link its captain. This does not record payment or sign a waiver."
              size="wide"
              onClose={() => {
                if (!busy) setCreateTeamModalOpen(false);
              }}
              footer={<div className="flex justify-end"><button type="button" disabled={busy} onClick={() => setCreateTeamModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Close</button></div>}
            >
            <form onSubmit={handleAdminCreateTeam} className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>League</span>
                <select
                  required
                  value={adminTeamLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    const nextLeague = db.leagues.find((league) => league.id === nextLeagueId);
                    setAdminTeamLeagueId(nextLeagueId);
                    setAdminTeamCaptainGender(nextLeague?.division === 'Female' ? 'Female' : 'Male');
                  }}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  <option value="" disabled>Select league</option>
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Team name</span>
                <input
                  required
                  maxLength={100}
                  value={adminTeamName}
                  onChange={(event) => setAdminTeamName(event.target.value)}
                  placeholder="Team name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain / player name</span>
                <input
                  required
                  maxLength={100}
                  value={adminTeamCaptainName}
                  onChange={(event) => setAdminTeamCaptainName(event.target.value)}
                  placeholder="Full name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain email</span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={adminTeamCaptainEmail}
                  onChange={(event) => setAdminTeamCaptainEmail(event.target.value)}
                  placeholder="captain@example.com"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain gender</span>
                <select
                  required
                  value={adminTeamCaptainGender}
                  onChange={(event) => setAdminTeamCaptainGender(event.target.value as 'Male' | 'Female')}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {adminTeamGenderOptions.map((gender) => (
                    <option key={gender} value={gender}>{gender}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain position</span>
                <select
                  required
                  value={adminTeamCaptainPosition}
                  onChange={(event) =>
                    setAdminTeamCaptainPosition(event.target.value as Player['position'])
                  }
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                    <option key={position} value={position}>{position}</option>
                  ))}
                </select>
              </label>

              <div className="sm:col-span-2">
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  Any team fee remains unpaid, and the captain&apos;s waiver stays unsigned. Team capacity and the selected league&apos;s roster rules still apply.
                </p>
                <button
                  type="submit"
                  disabled={busy || !adminTeamLeague}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {busy ? 'Creating team…' : 'Create team & add captain'}
                </button>
              </div>
            </form>
            </StandardModal>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-xl font-bold text-white">Add a Player to a Team</h2>
              <p className="mt-1 text-xs text-slate-400">
                Add a player to any league roster. Existing player emails are blocked; use the transfer process for roster changes.
              </p>
            </div>

            {!account.isSignedIn ? (
              <div className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-amber-200">
                  Sign in with a verified database administrator account to add players.
                </p>
                <button
                  type="button"
                  onClick={account.openSignIn}
                  className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            ) : null}

            <button type="button" onClick={() => setAddPlayerModalOpen(true)} disabled={!account.isSignedIn || !account.emailVerified} className="min-h-11 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 disabled:opacity-50">
              Add Player to Team
            </button>
            <StandardModal
              open={addPlayerModalOpen}
              title="Add a Player to a Team"
              description="Add a player to a league roster. Payment and waiver remain incomplete."
              size="wide"
              onClose={() => {
                if (!busy) setAddPlayerModalOpen(false);
              }}
              footer={<div className="flex justify-end"><button type="button" disabled={busy} onClick={() => setAddPlayerModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Close</button></div>}
            >
            <form onSubmit={handleAdminAddRosterPlayer} className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>League</span>
                <select
                  required
                  value={rosterLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    const nextLeague = db.leagues.find((league) => league.id === nextLeagueId);
                    setRosterLeagueId(nextLeagueId);
                    setRosterTeamId(db.teams.find((team) => team.leagueId === nextLeagueId)?.id || '');
                    setRosterPlayerGender(nextLeague?.division === 'Female' ? 'Female' : 'Male');
                  }}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  <option value="" disabled>Select league</option>
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Team</span>
                <select
                  required
                  value={rosterTeamId}
                  onChange={(event) => setRosterTeamId(event.target.value)}
                  disabled={rosterManagerTeams.length === 0}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white disabled:opacity-50"
                >
                  <option value="" disabled>Select team</option>
                  {rosterManagerTeams.map((team) => (
                    <option key={team.id} value={team.id}>{team.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Player name</span>
                <input
                  required
                  maxLength={100}
                  value={rosterPlayerName}
                  onChange={(event) => setRosterPlayerName(event.target.value)}
                  placeholder="Full name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Email</span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={rosterPlayerEmail}
                  onChange={(event) => setRosterPlayerEmail(event.target.value)}
                  placeholder="player@example.com"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Division gender</span>
                <select
                  required
                  value={rosterPlayerGender}
                  onChange={(event) => setRosterPlayerGender(event.target.value as 'Male' | 'Female')}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {rosterGenderOptions.map((gender) => (
                    <option key={gender} value={gender}>{gender}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Position</span>
                <select
                  required
                  value={rosterPlayerPosition}
                  onChange={(event) => setRosterPlayerPosition(event.target.value as Player['position'])}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                    <option key={position} value={position}>{position}</option>
                  ))}
                </select>
              </label>

              <div className="sm:col-span-2">
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  This creates an unpaid, waiver-pending player record. It does not record payment or sign a waiver on the player&apos;s behalf.
                  {rosterManagerTeam && ` Current roster: ${rosterManagerPlayers.length}/${rosterManagerTeam.rosterLimit}.`}
                </p>
                <button
                  type="submit"
                  disabled={busy || !rosterManagerLeague || !rosterManagerTeam}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {busy ? 'Adding player…' : 'Add to team'}
                </button>
              </div>
            </form>
            </StandardModal>
          </div>

          {rosterManagerTeam && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
              <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">{rosterManagerTeam.name} Roster</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    {rosterManagerLeague?.name} · {rosterManagerPlayers.length} player{rosterManagerPlayers.length === 1 ? '' : 's'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRosterNotice(null);
                    setTeamPendingRemoval(rosterManagerTeam);
                  }}
                  disabled={deletingTeamId !== ''}
                  className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-rose-400/25 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete team
                </button>
              </div>
              {rosterManagerPlayers.length === 0 ? (
                <p className="p-5 text-xs text-slate-400">No players are currently assigned to this team.</p>
              ) : (
                <ul className="divide-y divide-white/5">
                  {rosterManagerPlayers.map((player) => (
                    <li key={player.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-semibold text-white">{player.name}</div>
                        <div className="mt-0.5 text-xs text-slate-400">{player.email} · {player.position} · {player.gender || 'Male'}</div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[10px] font-semibold">
                        <span className="rounded-md border border-amber-500/20 bg-amber-500/5 px-2 py-1 text-amber-300">
                          {player.registrationStatus || 'Pending Payment'}
                        </span>
                        <span className={`rounded-md border px-2 py-1 ${
                          player.waiverSigned
                            ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300'
                            : 'border-amber-500/20 bg-amber-500/5 text-amber-300'
                        }`}>
                          {player.waiverSigned ? 'Waiver signed' : 'Waiver pending'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <StandardModal
            open={Boolean(teamPendingRemoval)}
            title="Delete team?"
            description="This permanently removes the selected team and its roster."
            size="standard"
            onClose={() => {
              if (deletingTeamId === '') setTeamPendingRemoval(null);
            }}
            footer={
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingTeamId !== ''}
                  onClick={() => setTeamPendingRemoval(null)}
                  className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingTeamId !== ''}
                  onClick={() => {
                    if (teamPendingRemoval) void handleAdminDeleteTeam(teamPendingRemoval);
                  }}
                  className="min-h-10 rounded-lg bg-rose-500 px-4 text-xs font-bold text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deletingTeamId === teamPendingRemoval?.id ? 'Deleting…' : 'Delete team'}
                </button>
              </div>
            }
          >
            {teamPendingRemoval && (
              <div className="space-y-3 text-sm text-slate-300">
                <p>
                  Delete <strong className="text-white">{teamPendingRemoval.name}</strong> from{' '}
                  <strong className="text-white">{rosterManagerLeague?.name || 'this competition'}</strong>?
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  Its players, team invites, roster openings, and team-specific records will be removed. Matches involving this team will also be removed. Payments are not automatically refunded.
                </p>
                {rosterNotice?.type === 'error' && (
                  <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    {rosterNotice.message}
                  </p>
                )}
              </div>
            )}
          </StandardModal>
        </div>
  );
}
