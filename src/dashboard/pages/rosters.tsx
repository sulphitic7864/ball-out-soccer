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
  const { CreditCard, Plus, Search, ShieldCheck, StandardModal, Trash2, UserPlus, account, adminTeamCaptainEmail, adminTeamCaptainGender, adminTeamCaptainName, adminTeamCaptainPosition, adminTeamGenderOptions, adminTeamLeague, adminTeamLeagueId, adminTeamName, busy, db, deletingTeamId, handleAdminAddRosterPlayer, handleAdminCreateTeam, handleAdminDeleteTeam, isPickupTournamentFormat, removingParticipantId, rosterGenderOptions, rosterLeagueId, rosterLeagueParticipants, rosterManagerLeague, rosterManagerPlayers, rosterManagerTeam, rosterManagerTeams, rosterNotice, rosterPlayerEmail, rosterPlayerGender, rosterPlayerName, rosterPlayerPosition, rosterTeamId, setAdminTeamCaptainEmail, setAdminTeamCaptainGender, setAdminTeamCaptainName, setAdminTeamCaptainPosition, setAdminTeamLeagueId, setAdminTeamName, setParticipantPendingRemoval, setRosterLeagueId, setRosterNotice, setRosterPlayerEmail, setRosterPlayerGender, setRosterPlayerName, setRosterPlayerPosition, setRosterTeamId, setTeamPendingRemoval, teamPendingRemoval, useEffect, useState } = scope;
  const [createTeamModalOpen, setCreateTeamModalOpen] = useState(false);
  const [addPlayerModalOpen, setAddPlayerModalOpen] = useState(false);
  const [participantSearch, setParticipantSearch] = useState('');
  const normalizedParticipantSearch = participantSearch.trim().toLowerCase();
  const visibleRosterParticipants = rosterLeagueParticipants.filter((player) => {
    if (!normalizedParticipantSearch) return true;
    const teamName = db.teams.find((team) => team.id === player.teamId)?.name || 'Unassigned';
    return `${player.name} ${player.email} ${teamName}`.toLowerCase().includes(normalizedParticipantSearch);
  });
  const pendingPaymentCount = rosterLeagueParticipants.filter((player) => player.registrationStatus !== 'Complete').length;
  const pendingWaiverCount = rosterLeagueParticipants.filter((player) => !player.waiverSigned).length;
  useEffect(() => {
    if (rosterNotice?.type === 'success') {
      setCreateTeamModalOpen(false);
      setAddPlayerModalOpen(false);
    }
  }, [rosterNotice]);
  return (
        <div className="space-y-6">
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
          <section className="relative overflow-hidden rounded-2xl border border-emerald-400/20 bg-gradient-to-br from-emerald-500/10 via-[#111821] to-[#111821] p-5 sm:p-6">
            <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-emerald-400/10 blur-3xl" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-300">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">League operations</p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">Team rosters</h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
                    Find players, check payment and waiver status, and manage teams from one place.
                  </p>
                </div>
              </div>
              {rosterManagerLeague && (
                <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-xs font-medium text-slate-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {rosterManagerLeague.name}
                </span>
              )}
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: 'Registered players', value: rosterLeagueParticipants.length, icon: UserPlus, tone: 'text-emerald-300 bg-emerald-500/10 border-emerald-400/15' },
              { label: 'Teams', value: rosterManagerTeams.length, icon: ShieldCheck, tone: 'text-sky-300 bg-sky-500/10 border-sky-400/15' },
              { label: 'Payment pending', value: pendingPaymentCount, icon: CreditCard, tone: 'text-amber-300 bg-amber-500/10 border-amber-400/15' },
              { label: 'Waiver pending', value: pendingWaiverCount, icon: ShieldCheck, tone: 'text-violet-300 bg-violet-500/10 border-violet-400/15' },
            ].map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-[#111821] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400">{label}</span>
                  <span className={`flex h-8 w-8 items-center justify-center rounded-lg border ${tone}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>
                <div className="mt-3 font-display text-2xl font-bold text-white">{value}</div>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
            <div className="space-y-4 border-b border-white/10 p-5 sm:p-6">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-white">Participant directory</h2>
                  <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-mono-num text-slate-300">
                    {visibleRosterParticipants.length} / {rosterLeagueParticipants.length}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Check each player&apos;s team, payment, and waiver status. Removing someone does not automatically refund payments.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <label className="text-[11px] font-medium text-slate-400">
                  Competition
                  <select
                    value={rosterLeagueId}
                    onChange={(event) => {
                      const nextLeagueId = event.target.value;
                      setRosterLeagueId(nextLeagueId);
                      setRosterTeamId(db.teams.find((team) => team.leagueId === nextLeagueId)?.id || '');
                      setParticipantSearch('');
                    }}
                    className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-xs text-white focus:border-emerald-400/50 focus:outline-none focus:ring-2 focus:ring-emerald-400/10"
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
                <label className="text-[11px] font-medium text-slate-400">
                  Team roster (all competitions)
                  <select
                    value={rosterTeamId}
                    onChange={(event) => {
                      const selectedTeam = db.teams.find((team) => team.id === event.target.value);
                      if (!selectedTeam) return;
                      setRosterTeamId(selectedTeam.id);
                      setRosterLeagueId(selectedTeam.leagueId);
                      setParticipantSearch('');
                      const selectedLeague = db.leagues.find((league) => league.id === selectedTeam.leagueId);
                      setRosterPlayerGender(selectedLeague?.division === 'Female' ? 'Female' : 'Male');
                    }}
                    disabled={db.teams.length === 0}
                    className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-xs text-white focus:border-emerald-400/50 focus:outline-none focus:ring-2 focus:ring-emerald-400/10 disabled:opacity-50"
                  >
                    {db.teams.length === 0 ? (
                      <option value="">No teams in the database</option>
                    ) : (
                      db.leagues.map((league) => {
                        const leagueTeams = db.teams.filter((team) => team.leagueId === league.id);
                        return leagueTeams.length > 0 ? (
                          <optgroup key={league.id} label={league.name}>
                            {leagueTeams.map((team) => (
                              <option key={team.id} value={team.id}>{team.name}</option>
                            ))}
                          </optgroup>
                        ) : null;
                      })
                    )}
                  </select>
                </label>
                <label className="text-[11px] font-medium text-slate-400">
                  Search participants
                  <span className="relative mt-1.5 block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <input
                      type="search"
                      value={participantSearch}
                      onChange={(event) => setParticipantSearch(event.target.value)}
                      placeholder="Name, email, or team"
                      className="min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none focus:ring-2 focus:ring-emerald-400/10"
                    />
                  </span>
                </label>
              </div>
            </div>
            {!rosterManagerLeague ? (
              <p className="p-5 text-xs text-slate-400">No competitions are available.</p>
            ) : rosterLeagueParticipants.length === 0 ? (
              <div className="p-8 text-center">
                <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="mt-3 text-sm font-semibold text-white">No participants yet</p>
                <p className="mt-1 text-xs text-slate-400">Registrations for {rosterManagerLeague.name} will appear here.</p>
              </div>
            ) : visibleRosterParticipants.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-semibold text-white">No matching participants</p>
                <p className="mt-1 text-xs text-slate-400">Try searching by a different name, email, or team.</p>
              </div>
            ) : (
              <div
                role="region"
                aria-label="Participant records"
                tabIndex={0}
                className="max-h-[55vh] overflow-y-auto overscroll-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400/40 sm:max-h-[32rem]"
              >
                <ul className="divide-y divide-white/5">
                {visibleRosterParticipants.map((player) => {
                  const playerTeam = db.teams.find((team) => team.id === player.teamId);
                  return (
                    <li
                      key={player.id}
                      className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-white/[0.025] sm:flex-row sm:items-center sm:justify-between sm:px-6"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs font-bold text-slate-300">
                          {player.name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-white">{player.name}</span>
                            {player.isCaptain && (
                              <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                                Captain
                              </span>
                            )}
                          </div>
                          <p className="mt-1 break-all text-xs text-slate-400">{player.email}</p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {playerTeam?.name || 'Unassigned'} · {player.position} · {player.gender || 'Male'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-12 sm:justify-end sm:pl-0">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                          player.registrationStatus === 'Complete'
                            ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200'
                            : 'border-amber-400/20 bg-amber-400/10 text-amber-200'
                        }`}>
                          {player.registrationStatus || 'Pending Payment'}
                        </span>
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                          player.waiverSigned
                            ? 'border-sky-400/20 bg-sky-400/10 text-sky-200'
                            : 'border-slate-500/30 bg-white/5 text-slate-400'
                        }`}>
                          {player.waiverSigned ? 'Waiver signed' : 'Waiver pending'}
                        </span>
                        <span className="mr-auto text-[11px] text-slate-500 sm:mr-1">${player.registrationPaidAmount || 0} paid</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRosterNotice(null);
                            setParticipantPendingRemoval(player);
                          }}
                          disabled={removingParticipantId !== ''}
                          aria-label={`Remove ${player.name} from ${rosterManagerLeague.name}`}
                          className="min-h-9 shrink-0 rounded-lg border border-rose-400/20 px-3 py-2 text-[11px] font-semibold text-rose-200 transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {removingParticipantId === player.id ? 'Removing…' : 'Remove'}
                        </button>
                      </div>
                    </li>
                  );
                })}
                </ul>
              </div>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
          <div className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-5 sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-300">
                <Plus className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
              <h2 className="font-display text-xl font-bold text-white">Create a team</h2>
              <p className="mt-1 text-xs text-slate-400">
                Add a team and its captain to a competition. Payment and waiver stay pending.
              </p>
              </div>
            </div>
            <button type="button" onClick={() => setCreateTeamModalOpen(true)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create team &amp; add captain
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
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-500/10 text-sky-300">
                <UserPlus className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
              <h2 className="font-display text-xl font-bold text-white">Add a player</h2>
              <p className="mt-1 text-xs text-slate-400">
                Add an unpaid, waiver-pending player to a team roster.
              </p>
              </div>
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

            <button type="button" onClick={() => setAddPlayerModalOpen(true)} disabled={!account.isSignedIn || !account.emailVerified} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add player to team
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
          </div>

          {rosterManagerTeam && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
              <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">{rosterManagerTeam.name} Roster</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    {rosterManagerLeague?.name} · {rosterManagerPlayers.length} of {rosterManagerTeam.rosterLimit} roster spots filled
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
                <div className="p-8 text-center">
                  <p className="text-sm font-semibold text-white">This roster is empty</p>
                  <p className="mt-1 text-xs text-slate-400">Add players to {rosterManagerTeam.name} using the action above.</p>
                </div>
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
          {!rosterManagerTeam && rosterManagerLeague && (
            <div className="rounded-2xl border border-dashed border-white/15 bg-[#111821]/70 p-6 text-center">
              <p className="text-sm font-semibold text-white">No team selected</p>
              <p className="mt-1 text-xs text-slate-400">
                Choose a team above to view its roster, or create a team for {rosterManagerLeague.name}.
              </p>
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
