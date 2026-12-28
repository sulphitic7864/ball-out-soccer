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

export function LeaguesPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Calculator, Calendar, Copy, Edit3, GitBranch, Lock, Plus, Save, Search, SignInButton, StandardModal, Trash2, account, authRole, busy, calcHoursPerWeek, calcPlannedPrize, calcRefPerGame, calcTurfHourly, calculateSeasonDurationLabel, chargingLeagueId, computeDynamicPrizeDisplay, db, events, expandedEditLeagueId, handlePatchLeague, handlePatchMatch, handleProgramImageUpload, handleScheduleAlert, imageUploading, leagueDrafts, leagueSearch, matchAlertDrafts, matchDrafts, newCompetitionStructure, newKnockoutTeamCount, newLeagueCity, newLeagueCountry, newLeagueDay, newLeagueDescription, newLeagueDivision, newLeagueFeeSolo, newLeagueFeeTeam, newLeagueFormat, newLeagueGameWeeks, newLeagueGamesPerWeek, newLeagueHostEmail, newLeagueHostSocialUrl, newLeagueImageUrl, newLeagueIndoorOutdoor, newLeagueManagedByBallOut, newLeagueMaxPlayers, newLeagueMaxTeams, newLeagueMinPlayers, newLeagueName, newLeaguePickupGoalkeeperCap, newLeaguePickupOutfieldCap, newLeaguePrizeText, newLeagueRegion, newLeagueRegistrationAudience, newLeagueRosterCap, newLeagueRules, newLeagueSkill, newLeagueStartDate, newLeagueTimeWindow, newLeagueType, newLeagueVenueAddress, newLeagueVenueFields, newLeagueVenueName, newTournamentEventDatesText, newTournamentEventFormat, onDatabaseUpdate, openEditEverything, profitEst, section, setBusy, setCalcHoursPerWeek, setCalcPlannedPrize, setCalcRefPerGame, setCalcTurfHourly, setChargingLeagueId, setExpandedEditLeagueId, setLeagueSearch, setMatchAlertDrafts, setMatchDrafts, setNewCompetitionStructure, setNewKnockoutTeamCount, setNewLeagueCity, setNewLeagueCountry, setNewLeagueDay, setNewLeagueDescription, setNewLeagueDivision, setNewLeagueFeeSolo, setNewLeagueFeeTeam, setNewLeagueFormat, setNewLeagueGameWeeks, setNewLeagueGamesPerWeek, setNewLeagueHostEmail, setNewLeagueHostSocialUrl, setNewLeagueImageUrl, setNewLeagueIndoorOutdoor, setNewLeagueManagedByBallOut, setNewLeagueMaxPlayers, setNewLeagueMaxTeams, setNewLeagueMinPlayers, setNewLeagueName, setNewLeaguePickupGoalkeeperCap, setNewLeaguePickupOutfieldCap, setNewLeaguePrizeText, setNewLeagueRegion, setNewLeagueRegistrationAudience, setNewLeagueRosterCap, setNewLeagueSkill, setNewLeagueStartDate, setNewLeagueTimeWindow, setNewLeagueType, setNewLeagueVenueAddress, setNewLeagueVenueFields, setNewLeagueVenueName, setNewTournamentEventDatesText, setNewTournamentEventFormat, setShowNewLeagueForm, setStatusMsg, showNewLeagueForm, updateLeagueDraftField, useState, venueAddress, venueName, visibleLeagues, waitlistNotificationMessage } = scope;
  const [inviteCode, setInviteCode] = useState('');
  const [inviteCodeLeagueId, setInviteCodeLeagueId] = useState('');
  const [inviteCodeBusy, setInviteCodeBusy] = useState('');
  const [allowOnCallRegistration, setAllowOnCallRegistration] = useState(true);
  const [moderationBusy, setModerationBusy] = useState('');
  const [pendingLeagueAction, setPendingLeagueAction] = useState<
    { type: 'start'; id: string; name: string } | { type: 'delete'; id: string; name: string } | null
  >(null);
  const [leagueActionBusy, setLeagueActionBusy] = useState(false);

  const confirmLeagueAction = async () => {
    if (!pendingLeagueAction || leagueActionBusy) return;
    const action = pendingLeagueAction;
    setLeagueActionBusy(true);
    try {
      if (action.type === 'start') {
        setChargingLeagueId(action.id);
        const token = await account.getToken();
        if (!token) throw new Error('Sign in with an authorized admin account first.');
        const response = await fetch(`/api/admin/leagues/${action.id}/charge-team-balances`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Season payment collection failed.');
        const stateResponse = await fetch('/api/state');
        if (!stateResponse.ok) throw new Error('Payments ran, but the updated league state could not be loaded.');
        onDatabaseUpdate(await stateResponse.json());
        const chargedCount = result.results.filter((item: { status: string }) => item.status === 'charged').length;
        const failedCount = result.results.filter(
          (item: { status: string }) => item.status === 'payment-failed' || item.status === 'payment-method-missing'
        ).length;
        setStatusMsg(
          `Season start processed: ${chargedCount} team balance(s) charged; ${failedCount} require attention.${waitlistNotificationMessage(result.waitlistNotification)}`
        );
        setChargingLeagueId('');
      } else {
        const token = await account.getToken();
        if (!token) {
          account.openSignIn();
          throw new Error('Sign in with the administrator account to delete a league.');
        }
        const response = await fetch(`/api/leagues/${action.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await response.json()) as LeagueDatabase & { error?: string };
        if (!response.ok) throw new Error(data.error || 'Could not delete the league.');
        onDatabaseUpdate(data);
        setStatusMsg(`Deleted league "${action.name}". Community posts and polls were kept.`);
      }
      setPendingLeagueAction(null);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not complete the league action.');
    } finally {
      setChargingLeagueId('');
      setLeagueActionBusy(false);
    }
  };

  const updateModeration = async (leagueId: string, changes: { featured?: boolean; unpublished?: boolean; reason?: string }) => {
    setModerationBusy(leagueId);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to moderate events.');
      const response = await fetch(`/api/admin/leagues/${leagueId}/moderation`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(changes),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update event moderation.');
      onDatabaseUpdate(result.db as LeagueDatabase);
      setStatusMsg('Event moderation settings saved.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not update event moderation.');
    } finally {
      setModerationBusy('');
    }
  };

  const handleGenerateInviteCode = async (leagueId: string) => {
    setInviteCodeBusy(leagueId);
    setInviteCode('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to create an invite code.');
      const response = await fetch(`/api/leagues/${leagueId}/invite-code`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not create an invite code.');
      setInviteCodeLeagueId(leagueId);
      setInviteCode(result.code);
      await handlePatchLeague(leagueId, { visibility: 'private' });
      setStatusMsg('Private invite code created. Copy it now; it cannot be retrieved later.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not create an invite code.');
    } finally {
      setInviteCodeBusy('');
    }
  };
  return (
        <div className="space-y-6">
          <div className="flex flex-col items-stretch gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Leagues, Tournaments &amp; Profit Estimator
              </h2>
              <p className="text-xs text-slate-400">
                Admin creates and manages leagues only — players form, join, and manage their own teams directly in the League Hub &amp; Clubhouse.
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative w-full min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="search"
                  value={leagueSearch}
                  onChange={(event) => setLeagueSearch(event.target.value)}
                  placeholder="Filter leagues..."
                  aria-label="Filter leagues"
                  className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#111821] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none focus:ring-2 focus:ring-emerald-400/15"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowNewLeagueForm((p) => !p)}
                className="min-h-[42px] inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                <span>Create League or Tournament</span>
              </button>
            </div>
          </div>

          <StandardModal
            open={showNewLeagueForm}
            title="Create League or Tournament"
            description="New competitions save as drafts and stay off the public directory until you publish them."
            size="wide"
            onClose={() => setShowNewLeagueForm(false)}
            footer={
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewLeagueForm(false)}
                  className="min-
h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="create-league-form"
                  disabled={busy || imageUploading}
                  className="min-h-10 rounded-lg bg-emerald-500 px-5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-50"
                >
                  {busy ? 'Saving draft…' : 'Save as Draft'}
                </button>
              </div>
            }
          >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                id="create-league-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    !Number.isInteger(newLeagueMaxTeams) ||
                    newLeagueMaxTeams < 0 ||
                    newLeagueMaxTeams > 128 ||
                    (newLeagueType === 'Tournament' &&
                      newTournamentEventFormat !== 'standard' &&
                      newLeagueMaxTeams < 2)
                  ) {
                    setStatusMsg('Set one-day event capacity between 2 and 128 teams, or league capacity between 0 and 128 teams.');
                    return;
                  }
                  if (
                    newTournamentEventFormat === 'pickup-soccer' &&
                    (!Number.isInteger(newLeagueMaxPlayers) ||
                      newLeagueMaxPlayers < 1 ||
                      newLeagueMaxPlayers > 128 ||
                      [newLeaguePickupGoalkeeperCap, newLeaguePickupOutfieldCap].some(
                        (cap) => cap !== '' && (!Number.isInteger(Number(cap)) || Number(cap) < 0 || Number(cap) > newLeagueMaxPlayers)
                      ))
                  ) {
                    setStatusMsg('Pickup player capacity must be 1–128; position caps must be blank or within that capacity.');
                    return;
                  }
                  if (imageUploading) {
                    setStatusMsg('Wait for the program image upload to finish before creating the program.');
                    return;
                  }
                  if (
                    newLeagueType === 'Tournament' &&
                    newTournamentEventFormat !== 'standard' &&
                    !/^\d{4}-\d{2}-\d{2}$/.test(newTournamentEventDatesText.trim())
                  ) {
                    setStatusMsg('Choose one event date for Pickup Soccer or Events.');
                    return;
                  }
                  if (
                    !Number.isFinite(newLeagueFeeTeam) ||
                    newLeagueFeeTeam < 0 ||
                    !Number.isFinite(newLeagueFeeSolo) ||
                    newLeagueFeeSolo < 0
                  ) {
                    setStatusMsg('Entry fees must be valid amounts of $0 or more. Enter $0 for a free competition.');
                    return;
                  }
                  if (
                    newCompetitionStructure !== 'league-only' &&
                    newLeagueMaxTeams >= 2 &&
                    (!Number.isInteger(newKnockoutTeamCount) ||
                      newKnockoutTeamCount < 2 ||
                      newKnockoutTeamCount > newLeagueMaxTeams)
                  ) {
                    setStatusMsg('Knockout qualifiers must be between 2 and the competition capacity.');
                    return;
                  }
                  const fieldsArr = newLeagueVenueFields
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  setBusy(true);
                  try {
                    const token = await account.getToken();
                    if (!token) {
                      account.openSignIn();
                      throw new Error('Your sign-in session has expired. Sign in again before publishing.');
                    }
                    const res = await fetch('/api/leagues', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({
                      name: newLeagueName,
                      city: newLeagueCity,
                      region: newLeagueRegion,
                      country: newLeagueCountry,
                      venueName: newLeagueVenueName,
                      venueAddress: newLeagueVenueAddress,
                      indoorOutdoor: newLeagueIndoorOutdoor,
                      venueFields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                      description: newLeagueDescription,
                      imageUrl: newLeagueImageUrl.trim(),
                      rulesSummary: newLeagueRules,
                      managedByBallOut: newLeagueManagedByBallOut,
                      hostEmail: newLeagueManagedByBallOut ? account.email : newLeagueHostEmail,
                      hostSocialUrl: newLeagueManagedByBallOut ? '' : newLeagueHostSocialUrl,
                      leagueType: newLeagueType,
                      tournamentEventFormat:
                        newLeagueType === 'Tournament' ? newTournamentEventFormat : undefined,
                      registrationAudience: newLeagueRegistrationAudience,
                      allowOnCallRegistration,
                      competitionStructure: newCompetitionStructure,
                      knockoutTeamCount: newKnockoutTeamCount,
                      tournamentEventDates: newTournamentEventDatesText
                        .split(/\r?\n/)
                        .map((date) => date.trim())
                        .filter(Boolean),
                      status: 'DRAFT',
                      dayOfWeek: newLeagueDay,
                      format: newLeagueFormat,
                      rosterMaxCap: newLeagueRosterCap,
                      minPlayersToConfirm: newLeagueMinPlayers,
                      division: newLeagueDivision,
                      skillLevel: newLeagueSkill,
                      entryFeeTeam: newLeagueFeeTeam,
                      entryFeeSolo: newLeagueFeeSolo,
                      maxTeams: newLeagueMaxTeams,
                      ...(newTournamentEventFormat === 'pickup-soccer'
                        ? {
                            maxPlayers: newLeagueMaxPlayers,
                            pickupGoalkeeperCap:
                              newLeaguePickupGoalkeeperCap === ''
                                ? null
                                : Number(newLeaguePickupGoalkeeperCap),
                            pickupOutfieldCap:
                              newLeaguePickupOutfieldCap === ''
                                ? null
                                : Number(newLeaguePickupOutfieldCap),
                          }
                        : {}),
                      gameWeeks: newLeagueGameWeeks,
                      gamesPerWeek: newLeagueGamesPerWeek,
                      startDate: newLeagueStartDate,
                      matchTimeWindow: newLeagueTimeWindow,
                      customPrizeText: newLeaguePrizeText,
                      dynamicPrizeScaling: false,
                      prizeTiers: [],
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not create league.');
                    onDatabaseUpdate(data.db);
                    setShowNewLeagueForm(false);
                    setNewLeagueName('');
                    setNewLeagueVenueName('');
                    setNewLeagueVenueAddress('');
                    setNewLeagueDescription('');
                    setNewLeagueImageUrl('');
                    setNewTournamentEventDatesText('');
                    setNewLeagueManagedByBallOut(true);
                    setNewLeagueHostEmail('');
                    setNewLeagueHostSocialUrl('');
                    setStatusMsg(
                      `Saved "${newLeagueName}" as a draft. Set its status to OPEN when you're ready to publish.`
                    );
                  } catch (error) {
                    setStatusMsg(error instanceof Error ? error.message : 'Could not create league.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="lg:col-span-7 rounded-2xl border border-emerald-500/30 bg-[#111821] p-6 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder={
                      newLeagueType === 'League'
                        ? 'League Name'
                        : newTournamentEventFormat === 'pickup-soccer'
                          ? 'Pickup Soccer Name'
                          : newTournamentEventFormat === 'two-team-event'
                            ? 'Event Name'
                            : 'Tournament Name'
                    }
                    value={newLeagueName}
                    onChange={(e) => setNewLeagueName(e.target.value)}
                    className="sm:col-span-2 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={newLeagueType === 'League' ? 'League' : newTournamentEventFormat}
                    aria-label="Program type"
                    onChange={(e) => {
                      const selectedType = e.target.value;
                      if (selectedType === 'League') {
                        setNewLeagueType('League');
                        setNewTournamentEventFormat('standard');
                        setNewLeagueDivision('Co-Ed');
                        setNewCompetitionStructure('league-only');
                        setNewLeagueMaxTeams(10);
                        setNewLeagueGameWeeks(15);
                        setNewLeagueRegistrationAudience('teams-and-free-agents');
                        setNewTournamentEventDatesText('');
                        return;
                      }

                      const nextFormat = selectedType as TournamentEventFormat;
                      setNewLeagueType('Tournament');
                      setNewTournamentEventFormat(nextFormat);
                      setNewTournamentEventDatesText('');
                      if (nextFormat === 'standard') {
                        setNewCompetitionStructure('knockout-only');
                        setNewKnockoutTeamCount(4);
                        setNewLeagueMaxTeams(10);
                        setNewLeagueGameWeeks(15);
                        setNewLeagueRegistrationAudience('teams-and-free-agents');
                      } else {
                        setNewCompetitionStructure('league-only');
                        setNewLeagueMaxTeams(nextFormat === 'pickup-soccer' ? 2 : 6);
                        if (nextFormat === 'pickup-soccer') {
                          setNewLeagueMaxPlayers(14);
                          setNewLeaguePickupGoalkeeperCap('2');
                          setNewLeaguePickupOutfieldCap('12');
                        }
                        setNewLeagueGameWeeks(1);
                        setNewLeagueRegistrationAudience(
                          nextFormat === 'pickup-soccer'
                            ? 'free-agents-only'
                            : 'teams-and-free-agents'
                        );
                      }
                    }}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    <option value="League">Regular League</option>
                    <option value="standard">Tournament</option>
                    <option value="pickup-soccer">Pickup Soccer (One Day)</option>
                    <option value="two-team-event">Event (One Day, Multi-Team)</option>
                  </select>
                  <select
                    value={newLeagueRegistrationAudience}
                    onChange={(e) =>
                      setNewLeagueRegistrationAudience(e.target.value as RegistrationAudience)
                    }
                    aria-label="Who can register for this event"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    <option value="free-agents-only">Free Agents Only</option>
                    <option value="teams-and-free-agents">Teams &amp; Free Agents</option>
                  </select>
                  <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={allowOnCallRegistration}
                      onChange={(event) => setAllowOnCallRegistration(event.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Allow on-call registrations
                  </label>
                </div>
                {newLeagueType === 'Tournament' && newTournamentEventFormat !== 'standard' ? (
                  <p className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
                    {newTournamentEventFormat === 'pickup-soccer'
                      ? 'Pickup Soccer: one-day session for individual free-agent registrations.'
                      : 'Event: a one-day match round for multiple teams. Odd team counts receive a bye.'}
                  </p>
                ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Competition Phases</label>
                    <select
                      value={newCompetitionStructure}
                      onChange={(e) => {
                        const nextStructure = e.target.value as CompetitionStructure;
                        setNewCompetitionStructure(nextStructure);
                        if (nextStructure !== 'league-only') {
                          setNewKnockoutTeamCount((current) =>
                            Math.max(2, Math.min(newLeagueMaxTeams, current || 4))
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value="league-only">League phase only</option>
                      <option value="knockout-only">Knockout only</option>
                      <option value="league-and-knockout">League phase + knockouts</option>
                    </select>
                  </div>
                  {newCompetitionStructure !== 'league-only' && (
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Qualifying Teams</label>
                      <input
                        type="number"
                        min={2}
                        max={Math.max(2, newLeagueMaxTeams)}
                        step={1}
                        value={newKnockoutTeamCount}
                        onChange={(e) => setNewKnockoutTeamCount(Number(e.target.value))}
                        className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        Custom qualifier count; brackets add automatic byes when needed. Increase competition capacity to accept registrations.
                      </p>
                    </div>
                  )}
                </div>
                )}

                {/* Manual City & Venue / Field Inputs (No Pre-Loaded Venue List) */}
                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-3">
                  <div className="text-[11px] font-semibold text-emerald-400">
                    Field &amp; Location Details (Type Manually — Editable Anytime)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">City / Region *</label>
                      <input
                        type="text"
                        required
                        placeholder="Type City (e.g. Toronto, Ottawa, Etobicoke)"
                        value={newLeagueCity}
                        onChange={(e) => setNewLeagueCity(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Province / State</label>
                      <input
                        type="text"
                        placeholder="e.g. Ontario, Alberta, New York"
                        value={newLeagueRegion}
                        onChange={(e) => setNewLeagueRegion(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Country</label>
                      <input
                        type="text"
                        placeholder="e.g. Canada"
                        value={newLeagueCountry}
                        onChange={(e) => setNewLeagueCountry(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Venue / Field / Dome Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Type Field Name (e.g. Downsview Hangar)"
                        value={newLeagueVenueName}
                        onChange={(e) => setNewLeagueVenueName(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Street Address / Location Notes</label>
                      <input
                        type="text"
                        placeholder="e.g. 75 Carl Hall Rd (Optional)"
                        value={newLeagueVenueAddress}
                        onChange={(e) => setNewLeagueVenueAddress(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Environment</label>
                        <select
                          value={newLeagueIndoorOutdoor}
                          onChange={(e) => setNewLeagueIndoorOutdoor(e.target.value as Venue['indoorOutdoor'])}
                          className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                        >
                          <option value="Outdoor Turf">Outdoor Turf</option>
                          <option value="Indoor Dome">Indoor Dome</option>
                          <option value="Outdoor Grass">Outdoor Grass</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Pitch / Field #s (1–3+)</label>
                        <input
                          type="text"
                          value={newLeagueVenueFields}
                          onChange={(e) => setNewLeagueVenueFields(e.target.value)}
                          placeholder="Field 1, Field 2, Field 3"
                          className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-2.5">
                  <label className="block text-[11px] font-semibold text-emerald-400">
                    Program Image — League, Tournament, Pickup Soccer or Event
                  </label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                    disabled={imageUploading}
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const file = input.files?.[0];
                      input.value = '';
                      if (file) void handleProgramImageUpload(file, setNewLeagueImageUrl);
                    }}
                    className="w-full text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-950"
                  />
                  <input
                    type="text"
                    value={newLeagueImageUrl}
                    onChange={(e) => setNewLeagueImageUrl(e.target.value)}
                    placeholder="Or paste an image URL"
                    className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  />
                  {imageUploading && (
                    <p className="text-[10px] text-amber-300">Uploading image…</p>
                  )}
                  {newLeagueImageUrl && (
                    <img
                      src={newLeagueImageUrl}
                      alt={`${newLeagueName || 'Program'} image preview`}
                      className="h-28 w-full rounded-lg object-cover"
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Day</label>
                    <select
                      value={newLeagueDay}
                      onChange={(e) => setNewLeagueDay(e.target.value as League['dayOfWeek'])}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Format</label>
                    <select
                      value={newLeagueFormat}
                      onChange={(e) => {
                        const nextFormat = e.target.value as LeagueFormat;
                        setNewLeagueFormat(nextFormat);
                        setNewLeagueMinPlayers(nextFormat === '5v5' ? 5 : nextFormat === '6v6' ? 6 : nextFormat === '11v11' ? 11 : 7);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['5v5', '6v6', '7v7', '11v11'].map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Division</label>
                    <select
                      value={newLeagueDivision}
                      onChange={(e) => setNewLeagueDivision(e.target.value as LeagueDivision)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-emerald-300 font-semibold"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Co-Ed">Co-Ed</option>
                      {newLeagueType === 'Tournament' && (
                        <option value="Any">Any / Open to all</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Skill Tier</label>
                    <select
                      value={newLeagueSkill}
                      onChange={(e) => setNewLeagueSkill(e.target.value as SkillLevel)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['Recreational', 'Intermediate', 'Competitive', 'Premier'].map((sk) => (
                        <option key={sk} value={sk}>{sk}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Pricing Defaults ($250 Free Agent / $2,500 Full Team — Editable Anytime, No Deposits) */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Full Team Price ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newLeagueFeeTeam}
                      onChange={(e) => setNewLeagueFeeTeam(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Free Agent Price ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newLeagueFeeSolo}
                      onChange={(e) => setNewLeagueFeeSolo(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Max Teams</label>
                    <input
                      type="number"
                      min={newTournamentEventFormat === 'standard' ? 0 : 2}
                      max={newTournamentEventFormat === 'pickup-soccer' ? 2 : 128}
                      step={1}
                      required
                      value={newLeagueMaxTeams}
                      disabled={newTournamentEventFormat === 'pickup-soccer'}
                      onChange={(e) => {
                        const nextMaxTeams = Number(e.target.value);
                        setNewLeagueMaxTeams(nextMaxTeams);
                        if (Number.isInteger(nextMaxTeams) && nextMaxTeams >= 2 && nextMaxTeams <= 128) {
                          setNewKnockoutTeamCount((current) =>
                            Math.max(2, Math.min(nextMaxTeams, current || 4))
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      {newLeagueType === 'Tournament' && newTournamentEventFormat === 'pickup-soccer'
                        ? 'Pickup Soccer uses two sides; set a strict total player cap below.'
                        : newLeagueType === 'Tournament' && newTournamentEventFormat === 'two-team-event'
                          ? 'Choose an event capacity from 2 to 128 teams. One match round is scheduled on the selected date; odd team counts receive a bye.'
                          : 'Enter 0 to create an empty league. Set a capacity of at least 2 before accepting teams or generating fixtures.'}
                    </p>
                  </div>
                  {newLeagueType === 'Tournament' && newTournamentEventFormat === 'pickup-soccer' && (
                    <>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Pickup Player Cap</label>
                        <input
                          type="number"
                          min={1}
                          max={128}
                          step={1}
                          required
                          value={newLeagueMaxPlayers}
                          onChange={(e) => setNewLeagueMaxPlayers(Number(e.target.value))}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Goalkeeper Cap</label>
                        <input
                          type="number"
                          min={0}
                          max={newLeagueMaxPlayers}
                          value={newLeaguePickupGoalkeeperCap}
                          onChange={(e) => setNewLeaguePickupGoalkeeperCap(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">Leave blank for no role limit.</p>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Outfield Cap</label>
                        <input
                          type="number"
                          min={0}
                          max={newLeagueMaxPlayers}
                          value={newLeaguePickupOutfieldCap}
                          onChange={(e) => setNewLeaguePickupOutfieldCap(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">Includes DEF, MID and FWD.</p>
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Players Per Team</label>
                    <input
                      type="number"
                      min={5}
                      max={30}
                      step={1}
                      required
                      value={newLeagueRosterCap}
                      onChange={(e) => {
                        const nextCap = Number(e.target.value);
                        setNewLeagueRosterCap(nextCap);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">Maximum roster size for each team.</p>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Players to Confirm</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={newLeagueMinPlayers}
                      onChange={(e) => setNewLeagueMinPlayers(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      Enter 0 for no roster threshold; a registered team still needs its captain.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Game Weeks</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={newLeagueGameWeeks}
                      disabled={
                        newCompetitionStructure === 'knockout-only' ||
                        (newLeagueType === 'Tournament' && newTournamentEventFormat !== 'standard')
                      }
                      onChange={(e) => setNewLeagueGameWeeks(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Games / Week</label>
                    <select
                      value={newLeagueGamesPerWeek}
                      onChange={(e) => setNewLeagueGamesPerWeek(Number(e.target.value) as 1 | 2)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value={1}>1x / Week</option>
                      <option value={2}>2x / Week (Fast-Track)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date</label>
                    <input
                      type="text"
                      value={newLeagueStartDate}
                      onChange={(e) => setNewLeagueStartDate(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Time Window</label>
                    <input
                      type="text"
                      value={newLeagueTimeWindow}
                      onChange={(e) => setNewLeagueTimeWindow(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {newLeagueType === 'Tournament' && (
                  <div>
                    {newTournamentEventFormat === 'standard' ? (
                      <>
                        <label className="block text-[10px] text-slate-400 mb-1">Tournament Event Dates</label>
                        <textarea
                          rows={3}
                          value={newTournamentEventDatesText}
                          onChange={(e) => setNewTournamentEventDatesText(e.target.value)}
                          placeholder={'2027-01-03\n2027-01-10\n2027-01-17'}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">
                          Enter valid dates in order, one per line. Use one date for a one-day event or list each session.
                        </p>
                      </>
                    ) : (
                      <>
                        <label className="block text-[10px] text-slate-400 mb-1">Event Date</label>
                        <input
                          type="date"
                          required
                          value={newTournamentEventDatesText.trim()}
                          onChange={(e) => setNewTournamentEventDatesText(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">
                          Set one date. Event location is controlled by the venue and field details above.
                        </p>
                      </>
                    )}
                  </div>
                )}

                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  Auto-Calculated Timeline:{' '}
                  <strong>
                    {calculateSeasonDurationLabel(
                      newLeagueGameWeeks,
                      newLeagueGamesPerWeek,
                      newLeagueType,
                      newCompetitionStructure,
                      newKnockoutTeamCount,
                      newTournamentEventDatesText
                        .split(/\r?\n/)
                        .map((date) => date.trim())
                        .filter(Boolean)
                    )}
                  </strong>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={newLeaguePrizeText}
                    onChange={(e) => setNewLeaguePrizeText(e.target.value)}
                    placeholder="Custom Cash Prize Text"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newLeagueDescription}
                    onChange={(e) => setNewLeagueDescription(e.target.value)}
                    placeholder="Short League Description (Optional)"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-3">
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newLeagueManagedByBallOut}
                      onChange={(e) => setNewLeagueManagedByBallOut(e.target.checked)}
                    />
                    <span>Managed by Ball Out Soccer</span>
                  </label>
                  {newLeagueManagedByBallOut ? (
                    <p className="text-[11px] text-slate-400">
                      Public contact: <span className="text-emerald-300">{account.email}</span>
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="email"
                        required
                        maxLength={254}
                        value={newLeagueHostEmail}
                        onChange={(e) => setNewLeagueHostEmail(e.target.value)}
                        placeholder="Host contact email"
                        className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        maxLength={2048}
                        value={newLeagueHostSocialUrl}
                        onChange={(e) => setNewLeagueHostSocialUrl(e.target.value)}
                        placeholder="Host social media URL (optional)"
                        className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                  )}
                </div>

              </form>

              {/* Built-In Profit & Prize Pool Estimator */}
              <div className="lg:col-span-5 rounded-2xl border border-amber-400/25 bg-[#111821] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-amber-400" />
                  <h3 className="font-display text-xl font-bold text-white">
                    Profit & Prize Pool Estimator
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Turf Cost / Hr ($)</label>
                    <input
                      type="number"
                      value={calcTurfHourly}
                      onChange={(e) => setCalcTurfHourly(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Hours / Game Week</label>
                    <input
                      type="number"
                      value={calcHoursPerWeek}
                      onChange={(e) => setCalcHoursPerWeek(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Ref Cost / Game ($)</label>
                    <input
                      type="number"
                      value={calcRefPerGame}
                      onChange={(e) => setCalcRefPerGame(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Planned Cash Prize ($)</label>
                    <input
                      type="number"
                      value={calcPlannedPrize}
                      onChange={(e) => setCalcPlannedPrize(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gross Team Revenue ({newLeagueMaxTeams} teams)</span>
                    <span className="font-mono-num font-bold text-white">${profitEst.grossRevenue}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Turf + Ref Costs ({profitEst.totalGames} games)</span>
                    <span className="font-mono-num text-rose-400">-${profitEst.totalOperatingCost}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Break-Even Point</span>
                    <span className="font-mono-num text-amber-300">{profitEst.breakEvenTeams} Teams</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Safe Max Cash Prize (45% Margin)</span>
                    <span className="font-mono-num text-emerald-400">${profitEst.safeMaxPrize}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-white/10 text-sm font-bold">
                    <span className="text-white">Estimated Net Profit</span>
                    <span className={`font-mono-num ${profitEst.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${profitEst.netProfit}
                    </span>
                  </div>
                </div>
              </div>
              </div>
          </StandardModal>

          {/* Manage Existing Leagues List + Full "Edit Everything" Inline Editor */}
          <div className="space-y-4">
            {db.leagues.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center space-y-3">
                <div className="font-display text-xl font-bold text-white">
                  No Active Leagues Created Yet
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Click &quot;Create League or Tournament&quot; above to launch your first competition, type your venue/field location manually, and customize entry prices anytime.
                </p>
              </div>
            ) : visibleLeagues.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center space-y-3">
                <div className="font-display text-xl font-bold text-white">No matching leagues</div>
                <p className="text-xs text-slate-400">Try another name, location, type, or status.</p>
              </div>
            ) : (
              visibleLeagues.map((lg) => {
                const teamCnt = db.teams.filter((t) => t.leagueId === lg.id).length;
                const ven = db.venues.find((v) => v.id === lg.venueId);
                const isExpanded = expandedEditLeagueId === lg.id;
                const draft = leagueDrafts[lg.id] || {};
                const leagueMatches = db.matches.filter((m) => m.leagueId === lg.id);
                const knockoutGenerated = leagueMatches.some(
                  (match) => match.stage !== 'Regular' && match.stage !== 'Group'
                );
                const competitionStructure =
                  lg.competitionStructure ?? (lg.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');

                return (
                  <div
                    key={lg.id}
                    className="rounded-2xl border border-transparent p-5 space-y-4 transition-shadow hover:shadow-[0_0_24px_rgba(16,185,129,0.12)]"
                    style={{
                      background:
                        'linear-gradient(#111821, #111821) padding-box, linear-gradient(130deg, rgba(16,185,129,0.72), rgba(56,189,248,0.28) 52%, rgba(245,158,11,0.5)) border-box',
                    }}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-xl font-bold text-white">{lg.name}</span>
                          <span className="text-xs text-slate-400">
                            ({lg.leagueType} · {teamCnt}/{lg.maxTeams} Teams · ${lg.entryFeeSolo} Solo / ${lg.entryFeeTeam} Team)
                          </span>
                        </div>
                        <div className="text-xs text-emerald-400 mt-0.5">
                          {lg.city || ven?.city} · {ven?.name || lg.locationName} ·{' '}
                          {calculateSeasonDurationLabel(
                            lg.gameWeeks,
                            lg.gamesPerWeek,
                            lg.leagueType,
                            lg.competitionStructure,
                            lg.knockoutTeamCount ?? 4,
                            lg.tournamentEventDates
                          )} ·{' '}
                          {computeDynamicPrizeDisplay(lg).headlinePrize}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={lg.status}
                          onChange={(e) => handlePatchLeague(lg.id, { status: e.target.value as LeagueStatus })}
                          className="min-h-[38px] rounded-lg border border-amber-400/30 bg-[#090D12] px-3 py-1.5 text-xs font-semibold text-amber-300"
                        >
                          <option value="DRAFT">DRAFT / NOT PUBLISHED</option>
                          <option value="TESTING">TESTING / PRE-SEASON</option>
                          <option value="OPEN">OPEN</option>
                          <option value="LIVE">LIVE</option>
                          <option value="COMPLETED">COMPLETED</option>
                        </select>
                        {authRole === 'admin' && (
                          <>
                            <button
                              type="button"
                              disabled={moderationBusy === lg.id}
                              onClick={() => void updateModeration(lg.id, { featured: !lg.featured })}
                              className="min-h-[38px] rounded-lg border border-amber-300/30 px-3 py-1.5 text-xs font-semibold text-amber-100 disabled:opacity-50"
                            >
                              {lg.featured ? 'Unfeature event' : 'Feature event'}
                            </button>
                            <button
                              type="button"
                              disabled={moderationBusy === lg.id}
                              onClick={() => {
                                if (lg.unpublishedAt) {
                                  void updateModeration(lg.id, { unpublished: false });
                                  return;
                                }
                                const reason = window.prompt('Reason for unpublishing this event:')?.trim();
                                if (reason) void updateModeration(lg.id, { unpublished: true, reason });
                              }}
                              className="min-h-[38px] rounded-lg border border-rose-300/30 px-3 py-1.5 text-xs font-semibold text-rose-100 disabled:opacity-50"
                            >
                              {lg.unpublishedAt ? 'Republish event' : 'Unpublish event'}
                            </button>
                          </>
                        )}
                        {lg.unpublishedAt && (
                          <span className="w-full text-xs text-rose-200">
                            Unpublished: {lg.unpublishedReason || 'Moderation action'}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditEverything(lg)}
                          className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            isExpanded
                              ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          }`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{isExpanded ? 'Close Editor' : 'Edit Everything'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch(`/api/leagues/${lg.id}/duplicate`, { method: 'POST' });
                            if (res.ok) {
                              onDatabaseUpdate(await res.json());
                              setStatusMsg(`Duplicated "${lg.name}" in 1 click.`);
                            }
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Duplicate</span>
                        </button>

                        <button
                          type="button"
                          disabled={inviteCodeBusy === lg.id}
                          onClick={() => void handleGenerateInviteCode(lg.id)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/20 disabled:cursor-wait disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>{inviteCodeBusy === lg.id ? 'Creating…' : 'Create Invite Access'}</span>
                        </button>

                        {inviteCodeLeagueId === lg.id && inviteCode && (
                          <span className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-100">
                            Invite code: <strong className="font-mono tracking-widest">{inviteCode}</strong>
                          </span>
                        )}

                        {competitionStructure !== 'knockout-only' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/leagues/${lg.id}/generate-schedule`, { method: 'POST' });
                              const data = await res.json();
                              if (res.ok) {
                                onDatabaseUpdate(data);
                                setStatusMsg(
                                  lg.leagueType === 'Tournament'
                                    ? `Generated the next tournament session for ${lg.name}.`
                                    : `Generated next week schedule for ${lg.name}.`
                                );
                              } else {
                                setStatusMsg(data.error || 'Could not generate schedule');
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            <span>{lg.leagueType === 'Tournament' ? 'Next Session' : 'Gen Schedule'}</span>
                          </button>
                        )}
                        {competitionStructure !== 'league-only' && !knockoutGenerated && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/leagues/${lg.id}/generate-knockout`, { method: 'POST' });
                              const data = await res.json();
                              if (res.ok) {
                                onDatabaseUpdate(data);
                                setStatusMsg(`Generated the ${lg.knockoutTeamCount ?? 4}-team knockout bracket for ${lg.name}.`);
                              } else {
                                setStatusMsg(data.error || 'Could not generate knockout bracket');
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            <span>Generate Bracket</span>
                          </button>
                        )}

                        {account.configured && authRole === 'admin' && !account.isSignedIn && (
                          <SignInButton mode="modal">
                            <button
                              type="button"
                              className="min-h-[38px] rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200"
                            >
                              Sign in to collect balances
                            </button>
                          </SignInButton>
                        )}
                        {account.configured && authRole === 'admin' && account.isSignedIn && !account.emailVerified && (
                          <span className="text-xs text-amber-200">Verify your admin account email to collect balances.</span>
                        )}
                        {account.configured &&
                          authRole === 'admin' &&
                          account.isSignedIn &&
                          account.emailVerified && (
                          <button
                            type="button"
                            disabled={chargingLeagueId === lg.id}
                            onClick={() => setPendingLeagueAction({ type: 'start', id: lg.id, name: lg.name })}
                            className="min-h-[38px] rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200 disabled:opacity-50"
                          >
                            {chargingLeagueId === lg.id ? 'Processing…' : 'Start Season & Collect Balances'}
                          </button>
                        )}

                        <button
                          type="button"
                          title="Delete League"
                          onClick={() => setPendingLeagueAction({ type: 'delete', id: lg.id, name: lg.name })}
                          className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick Inline Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10 text-xs">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Full Team Price ($)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          defaultValue={lg.entryFeeTeam}
                          onBlur={(e) => handlePatchLeague(lg.id, { entryFeeTeam: Number(e.target.value) })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Free Agent Price ($)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          defaultValue={lg.entryFeeSolo}
                          onBlur={(e) => handlePatchLeague(lg.id, { entryFeeSolo: Number(e.target.value) })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Custom Cash Prize Label</label>
                        <input
                          type="text"
                          defaultValue={lg.customPrizeText}
                          onBlur={(e) => handlePatchLeague(lg.id, { customPrizeText: e.target.value })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date / Window</label>
                        <input
                          type="text"
                          defaultValue={lg.startDate}
                          onBlur={(e) => handlePatchLeague(lg.id, { startDate: e.target.value })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-white"
                        />
                      </div>
                    </div>

                    {/* Full "Edit Everything" Expanded Panel (Title, Field Name, City, Address, Fields, Pricing, Rules, Caps) */}
                    {isExpanded && (
                      <StandardModal
                        open={isExpanded}
                        title={`Edit ${lg.name}`}
                        description="Update league details, location, pricing, rules, and registration caps."
                        size="wide"
                        onClose={() => setExpandedEditLeagueId('')}
                        footer={
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedEditLeagueId('')}
                              className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/5"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              form={`edit-league-form-${lg.id}`}
                              className="min-h-10 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                            >
                              <Save className="h-3.5 w-3.5" />
                              <span>Save Changes</span>
                            </button>
                          </div>
                        }
                      >
                      <form
                        id={`edit-league-form-${lg.id}`}
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const fieldsArr = String(draft.venueFields || '')
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const {
                            tournamentEventDatesText,
                            ...draftFields
                          } = draft;
                          await handlePatchLeague(lg.id, {
                            ...draftFields,
                            managedByBallOut: draftFields.managedByBallOut !== false,
                            hostEmail:
                              draftFields.managedByBallOut !== false
                                ? account.email
                                : String(draftFields.hostEmail ?? ''),
                            hostSocialUrl:
                              draftFields.managedByBallOut !== false
                                ? ''
                                : String(draftFields.hostSocialUrl ?? ''),
                            entryFeeTeam: Number(draft.entryFeeTeam),
                            entryFeeSolo: Number(draft.entryFeeSolo),
                            maxTeams: Number(draft.maxTeams),
                            ...(String(draft.tournamentEventFormat ?? lg.tournamentEventFormat) === 'pickup-soccer'
                              ? {
                                  maxPlayers: Number(draft.maxPlayers),
                                  pickupGoalkeeperCap:
                                    draft.pickupGoalkeeperCap === ''
                                      ? null
                                      : Number(draft.pickupGoalkeeperCap),
                                  pickupOutfieldCap:
                                    draft.pickupOutfieldCap === ''
                                      ? null
                                      : Number(draft.pickupOutfieldCap),
                                }
                              : {}),
                            gameWeeks: Number(draft.gameWeeks),
                            gamesPerWeek: Number(draft.gamesPerWeek) === 2 ? 2 : 1,
                            knockoutTeamCount: Number(draft.knockoutTeamCount ?? 4),
                            gameDurationMins: Number(draft.gameDurationMins),
                            playoffMinGames: Number(draft.playoffMinGames),
                            transferWindowOpenWeek: Number(draft.transferWindowOpenWeek ?? 1),
                            transferDeadlineWeek: Number(draft.transferDeadlineWeek),
                            transferExtensionWeeks: Math.max(0, Number(draft.transferExtensionWeeks ?? 1)),
                            rosterMaxCap: Number(draft.rosterMaxCap),
                            minPlayersToConfirm: Number(draft.minPlayersToConfirm),
                            coedMaleCap: Number(draft.coedMaleCap),
                            coedFemaleCap: Number(draft.coedFemaleCap),
                            deadlineHoursRemaining: Number(draft.deadlineHoursRemaining),
                            venueFields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                            tournamentEventDates: String(tournamentEventDatesText ?? '')
                              .split(/\r?\n/)
                              .map((date) => date.trim())
                              .filter(Boolean),
                          });
                        }}
                        className="rounded-xl border border-emerald-500/30 bg-[#090D12] p-4 sm:p-5 space-y-4 text-xs"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] text-slate-400 mb-1">
                              {String(draft.leagueType ?? lg.leagueType) === 'Tournament' ? 'Tournament Title' : 'League Title'}
                            </label>
                            <input
                              type="text"
                              value={String(draft.name ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'name', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Event Type</label>
                            <select
                              value={String(draft.leagueType ?? 'League')}
                              onChange={(e) => {
                                const nextType = e.target.value;
                                updateLeagueDraftField(lg.id, 'leagueType', nextType);
                                if (nextType === 'League' && draft.division === 'Any') {
                                  updateLeagueDraftField(lg.id, 'division', 'Co-Ed');
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="League">Regular League</option>
                              <option value="Tournament">Tournament</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Who Can Register</label>
                            <select
                              value={String(draft.registrationAudience ?? 'teams-and-free-agents')}
                              onChange={(e) =>
                                updateLeagueDraftField(lg.id, 'registrationAudience', e.target.value)
                              }
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="free-agents-only">Free Agents Only</option>
                              <option value="teams-and-free-agents">Teams &amp; Free Agents</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Competition Phases</label>
                            <select
                              value={String(draft.competitionStructure ?? 'league-only')}
                              onChange={(e) => {
                                const nextStructure = e.target.value;
                                updateLeagueDraftField(lg.id, 'competitionStructure', nextStructure);
                                if (nextStructure !== 'league-only') {
                                  const capacity = Number(draft.maxTeams ?? lg.maxTeams);
                                  const currentCount = Number(draft.knockoutTeamCount ?? lg.knockoutTeamCount ?? 4);
                                  updateLeagueDraftField(
                                    lg.id,
                                    'knockoutTeamCount',
                                    Math.max(2, Math.min(capacity, currentCount || 4))
                                  );
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="league-only">League phase only</option>
                              <option value="knockout-only">Knockout only</option>
                              <option value="league-and-knockout">League phase + knockouts</option>
                            </select>
                          </div>
                          {String(draft.competitionStructure ?? 'league-only') !== 'league-only' && (
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Qualifying Teams</label>
                              <input
                                type="number"
                                min={2}
                                max={Math.min(128, Number(draft.maxTeams ?? lg.maxTeams))}
                                step={1}
                                value={Number(draft.knockoutTeamCount ?? 4)}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'knockoutTeamCount', Number(e.target.value))}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                              />
                              <p className="mt-1 text-[10px] text-slate-500">
                                Non-power-of-two brackets receive automatic byes.
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">City / Region</label>
                            <input
                              type="text"
                              value={String(draft.city ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'city', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Province / State</label>
                            <input
                              type="text"
                              value={String(draft.region ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'region', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Country</label>
                            <input
                              type="text"
                              value={String(draft.country ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'country', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Field / Venue Name</label>
                            <input
                              type="text"
                              value={String(draft.venueName ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'venueName', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Venue Location / Address</label>
                            <input
                              type="text"
                              value={String(draft.venueAddress ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'venueAddress', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Type</label>
                              <select
                                value={String(draft.indoorOutdoor ?? 'Outdoor Turf')}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'indoorOutdoor', e.target.value)}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                              >
                                <option value="Outdoor Turf">Outdoor Turf</option>
                                <option value="Indoor Dome">Indoor Dome</option>
                                <option value="Outdoor Grass">Outdoor Grass</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Pitches</label>
                              <input
                                type="text"
                                value={String(draft.venueFields ?? '')}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'venueFields', e.target.value)}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Day of Week</label>
                            <select
                              value={String(draft.dayOfWeek ?? 'Sunday')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'dayOfWeek', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                                <option key={d} value={d}>{d}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Format</label>
                            <select
                              value={String(draft.format ?? '7v7')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'format', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['5v5', '6v6', '7v7', '11v11'].map((f) => <option key={f} value={f}>{f}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Division</label>
                            <select
                              value={String(draft.division ?? 'Co-Ed')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'division', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-emerald-300 font-semibold"
                            >
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Co-Ed">Co-Ed</option>
                              {String(draft.leagueType ?? lg.leagueType) === 'Tournament' && (
                                <option value="Any">Any / Open to all</option>
                              )}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Skill Tier</label>
                            <select
                              value={String(draft.skillLevel ?? 'Competitive')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'skillLevel', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['Recreational', 'Intermediate', 'Competitive', 'Premier'].map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Full Team ($)</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={Number(draft.entryFeeTeam ?? 2500)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'entryFeeTeam', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Free Agent ($)</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={Number(draft.entryFeeSolo ?? 250)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'entryFeeSolo', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Max Teams</label>
                            <input
                              type="number"
                              min={0}
                              max={128}
                              step={1}
                              required
                              value={Number(draft.maxTeams ?? 10)}
                              onChange={(e) => {
                                const nextMaxTeams = Number(e.target.value);
                                updateLeagueDraftField(lg.id, 'maxTeams', nextMaxTeams);
                                if (Number.isInteger(nextMaxTeams) && nextMaxTeams >= 2 && nextMaxTeams <= 128) {
                                  const currentCount = Number(draft.knockoutTeamCount ?? 4);
                                  updateLeagueDraftField(
                                    lg.id,
                                    'knockoutTeamCount',
                                    Math.max(2, Math.min(nextMaxTeams, currentCount || 4))
                                  );
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              Enter 0 for an empty league. Set at least 2 before accepting teams or generating fixtures.
                            </p>
                          </div>
                          {String(draft.tournamentEventFormat ?? lg.tournamentEventFormat) === 'pickup-soccer' && (
                            <>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Pickup Player Cap</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={128}
                                  step={1}
                                  required
                                  value={Number(draft.maxPlayers ?? 14)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'maxPlayers', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Goalkeeper Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={Number(draft.maxPlayers ?? 14)}
                                  step={1}
                                  value={String(draft.pickupGoalkeeperCap ?? '')}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'pickupGoalkeeperCap', e.target.value)}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                                <p className="mt-1 text-[10px] text-slate-500">Blank means no role limit.</p>
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Outfield Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={Number(draft.maxPlayers ?? 14)}
                                  step={1}
                                  value={String(draft.pickupOutfieldCap ?? '')}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'pickupOutfieldCap', e.target.value)}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                                <p className="mt-1 text-[10px] text-slate-500">Includes DEF, MID and FWD.</p>
                              </div>
                            </>
                          )}
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Game Weeks</label>
                            <input
                              type="number"
                              min={1}
                              value={Number(draft.gameWeeks ?? 15)}
                              disabled={String(draft.competitionStructure ?? 'league-only') === 'knockout-only'}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gameWeeks', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Games / Wk</label>
                            <select
                              value={Number(draft.gamesPerWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gamesPerWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                            >
                              <option value={1}>1x / wk</option>
                              <option value={2}>2x / wk</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Clock (Mins · 25/5/25)</label>
                            <input
                              type="number"
                              min={20}
                              value={Number(draft.gameDurationMins ?? 55)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gameDurationMins', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Playoff Min GP</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.playoffMinGames ?? 2)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'playoffMinGames', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Max Roster</label>
                            <input
                              type="number"
                              min={5}
                              value={Number(draft.rosterMaxCap ?? 11)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'rosterMaxCap', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Players to Confirm</label>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={Number(draft.minPlayersToConfirm ?? 7)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'minPlayersToConfirm', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          {String(draft.division ?? 'Co-Ed') === 'Co-Ed' && (
                            <>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Co-Ed M Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={Number(draft.coedMaleCap ?? 7)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'coedMaleCap', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Co-Ed F Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={Number(draft.coedFemaleCap ?? 4)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'coedFemaleCap', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                            </>
                          )}
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Flip Hrs Left</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.deadlineHoursRemaining ?? 72)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'deadlineHoursRemaining', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Transfer Window Opens (Week)</label>
                            <input
                              type="number"
                              min={1}
                              max={Number(draft.transferDeadlineWeek ?? draft.gameWeeks ?? 1)}
                              value={Number(draft.transferWindowOpenWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferWindowOpenWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Transfer Window Ends (Week)</label>
                            <input
                              type="number"
                              min={1}
                              value={Number(draft.transferDeadlineWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferDeadlineWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Rank 8th–10th Extension (Weeks)</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.transferExtensionWeeks ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferExtensionWeeks', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date</label>
                            <input
                              type="text"
                              value={String(draft.startDate ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'startDate', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Match Time Window</label>
                            <input
                              type="text"
                              value={String(draft.matchTimeWindow ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'matchTimeWindow', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div className="space-y-2 sm:col-span-2">
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Program Image — League, Tournament, Pickup Soccer or Event
                            </label>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                              disabled={imageUploading}
                              onChange={(e) => {
                                const input = e.currentTarget;
                                const file = input.files?.[0];
                                input.value = '';
                                if (file) {
                                  void handleProgramImageUpload(file, (imageUrl) =>
                                    updateLeagueDraftField(lg.id, 'imageUrl', imageUrl)
                                  );
                                }
                              }}
                              className="w-full text-[10px] text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-emerald-500 file:px-2 file:py-1 file:text-[10px] file:font-semibold file:text-slate-950"
                            />
                            <input
                              type="text"
                              value={String(draft.imageUrl ?? '')}
                              placeholder="Upload an image or paste a URL"
                              onChange={(e) => updateLeagueDraftField(lg.id, 'imageUrl', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                            {draft.imageUrl && (
                              <img
                                src={String(draft.imageUrl)}
                                alt={`${lg.name} image preview`}
                                className="h-24 w-full rounded-lg object-cover"
                              />
                            )}
                          </div>
                        </div>

                        {String(draft.leagueType ?? lg.leagueType) === 'Tournament' && (
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Tournament Event Dates</label>
                            <textarea
                              rows={3}
                              value={String(draft.tournamentEventDatesText ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'tournamentEventDatesText', e.target.value)}
                              placeholder={'2027-01-03\n2027-01-10\n2027-01-17'}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs font-mono-num text-white"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              Enter dates in order, one per line. One date runs all rounds on the same day; repeated dates are allowed. League-phase sessions come first, then knockouts; the last date is reused for remaining sessions or rounds.
                            </p>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Description</label>
                            <textarea
                              rows={2}
                              value={String(draft.description ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'description', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">League Rules Summary</label>
                            <textarea
                              rows={2}
                              value={String(draft.rulesSummary ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'rulesSummary', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                        </div>

                        <div className="rounded-xl border border-white/10 bg-[#111821] p-3.5 space-y-3">
                          <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.managedByBallOut !== false}
                              onChange={(e) =>
                                updateLeagueDraftField(lg.id, 'managedByBallOut', e.target.checked)
                              }
                            />
                            <span>Managed by Ball Out Soccer</span>
                          </label>
                          {draft.managedByBallOut !== false ? (
                            <p className="text-[10px] text-slate-400">
                              Public contact: <span className="text-emerald-300">{account.email}</span>
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <input
                                type="email"
                                required
                                maxLength={254}
                                value={String(draft.hostEmail ?? '')}
                                onChange={(e) =>
                                  updateLeagueDraftField(lg.id, 'hostEmail', e.target.value)
                                }
                                placeholder="Host contact email"
                                className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                              />
                              <input
                                type="url"
                                maxLength={2048}
                                value={String(draft.hostSocialUrl ?? '')}
                                onChange={(e) =>
                                  updateLeagueDraftField(lg.id, 'hostSocialUrl', e.target.value)
                                }
                                placeholder="Host social media URL (optional)"
                                className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          {[
                            { key: 'isPlayoffsActive', label: 'Playoffs Active' },
                            { key: 'autoFlipEnabled', label: 'Co-Ed 4M/7F Auto-Flip' },
                            { key: 'rosterLocked', label: 'Lock Rosters' },
                            { key: 'requireAdminTransferSignOff', label: 'Admin Transfer Sign-Off' },
                          ].map((chk) => (
                            <label key={chk.key} className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(draft[chk.key])}
                                onChange={(e) => updateLeagueDraftField(lg.id, chk.key, e.target.checked)}
                              />
                              <span>{chk.label}</span>
                            </label>
                          ))}
                        </div>

                        {/* Inline Match Field, Date & Time Editor */}
                        {leagueMatches.length > 0 && (
                          <div className="pt-3 border-t border-white/10 space-y-2">
                            <div className="text-[11px] font-bold text-amber-300">
                              Edit Scheduled Match Fields, Dates &amp; Kickoff Times
                            </div>
                            <div className="space-y-2 max-h-60 overflow-y-auto">
                              {leagueMatches.map((m) => {
                                const md = matchDrafts[m.id] || {
                                  fieldNumber: m.fieldNumber,
                                  scheduledDate: m.scheduledDate,
                                  scheduledTime: m.scheduledTime,
                                };
                                const alertDraft = matchAlertDrafts[m.id] || {
                                  action: 'Cancelled' as const,
                                  message: '',
                                  scheduledDate: m.scheduledDate,
                                  scheduledTime: m.scheduledTime,
                                  fieldNumber: m.fieldNumber,
                                };
                                return (
                                  <div
                                    key={m.id}
                                    className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center rounded-lg border border-white/10 bg-[#111821] p-2"
                                  >
                                  <span className="sm:col-span-2 font-semibold text-white truncate">
                                    Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName}
                                  </span>
                                  <input
                                    type="text"
                                    value={md.fieldNumber}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, fieldNumber: e.target.value },
                                      }))
                                    }
                                    placeholder="Field / Pitch"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <input
                                    type="text"
                                    value={md.scheduledDate}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, scheduledDate: e.target.value },
                                      }))
                                    }
                                    placeholder="Date"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <input
                                    type="text"
                                    value={md.scheduledTime}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, scheduledTime: e.target.value },
                                      }))
                                    }
                                    placeholder="Time"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handlePatchMatch(m)}
                                    className="rounded bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer"
                                  >
                                    Save Match
                                  </button>
                                  {m.scheduleAlertStatus && (
                                    <div className="sm:col-span-6 text-[11px] text-amber-200">
                                      {m.scheduleAlertStatus}: {m.scheduleAlertMessage}
                                    </div>
                                  )}
                                  {m.status === 'Scheduled' && m.scheduleAlertStatus !== 'Cancelled' && (
                                    <div className="sm:col-span-6 grid grid-cols-1 sm:grid-cols-6 gap-2 border-t border-white/10 pt-2">
                                      <select
                                        value={alertDraft.action}
                                        onChange={(event) =>
                                          setMatchAlertDrafts((current) => ({
                                            ...current,
                                            [m.id]: {
                                              ...alertDraft,
                                              action: event.target.value as 'Cancelled' | 'Delayed',
                                            },
                                          }))
                                        }
                                        className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                      >
                                        <option value="Cancelled">Cancel match</option>
                                        <option value="Delayed">Delay / reschedule</option>
                                      </select>
                                      {alertDraft.action === 'Delayed' && (
                                        <>
                                          <input
                                            type="date"
                                            value={alertDraft.scheduledDate}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, scheduledDate: event.target.value },
                                              }))
                                            }
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                          <input
                                            type="time"
                                            value={alertDraft.scheduledTime}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, scheduledTime: event.target.value },
                                              }))
                                            }
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                          <input
                                            type="text"
                                            value={alertDraft.fieldNumber}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, fieldNumber: event.target.value },
                                              }))
                                            }
                                            placeholder="New field"
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                        </>
                                      )}
                                      <input
                                        type="text"
                                        maxLength={500}
                                        value={alertDraft.message}
                                        onChange={(event) =>
                                          setMatchAlertDrafts((current) => ({
                                            ...current,
                                            [m.id]: { ...alertDraft, message: event.target.value },
                                          }))
                                        }
                                        placeholder="Reason / message for affected players"
                                        className="sm:col-span-2 rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                      />
                                      <button
                                        type="button"
                                        disabled={!alertDraft.message.trim()}
                                        onClick={() => void handleScheduleAlert(m, alertDraft)}
                                        className="rounded bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                                      >
                                        {alertDraft.action === 'Cancelled' ? 'Cancel & Email' : 'Reschedule & Email'}
                                      </button>
                                      <div className="sm:col-span-6 text-[10px] text-slate-400">
                                        Email alerts use configured SMTP. Cancellation does not automatically refund payments.
                                      </div>
                                    </div>
                                  )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </form>
                      </StandardModal>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <StandardModal
            open={pendingLeagueAction !== null}
            title={pendingLeagueAction?.type === 'delete' ? 'Delete league?' : 'Start season and collect balances?'}
            description="Review the consequences before confirming this action."
            onClose={() => {
              if (!leagueActionBusy) setPendingLeagueAction(null);
            }}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" disabled={leagueActionBusy} onClick={() => setPendingLeagueAction(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
                <button type="button" disabled={leagueActionBusy} onClick={() => void confirmLeagueAction()} className={`min-h-10 rounded-lg px-4 text-xs font-bold disabled:opacity-50 ${pendingLeagueAction?.type === 'delete' ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'}`}>
                  {leagueActionBusy ? 'Working…' : pendingLeagueAction?.type === 'delete' ? 'Delete League' : 'Start Season'}
                </button>
              </div>
            }
          >
            {pendingLeagueAction?.type === 'delete' ? (
              <p className="text-sm text-slate-300">
                Permanently delete <strong className="text-white">{pendingLeagueAction.name}</strong> and its teams, players, matches, Clubhouse polls, and other league data? Community posts and polls will be kept.
              </p>
            ) : pendingLeagueAction ? (
              <p className="text-sm text-slate-300">
                Start <strong className="text-white">{pendingLeagueAction.name}</strong> and charge saved payment methods for the remaining balances of eligible teams?
              </p>
            ) : null}
          </StandardModal>
        </div>
  );
}
