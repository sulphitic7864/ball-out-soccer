import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Trophy,
  Calendar,
  GitBranch,
  Users,
  UserPlus,
  Shield,
  X,
} from 'lucide-react';
import type { LeagueDatabase, OnCallSwapRequest, StandingRow } from '../types.ts';
import { SignInButton, useAppAuth } from '../auth/AuthProvider.tsx';
import {
  calculateSeasonDurationLabel,
  computeDynamicPrizeDisplay,
  computeMatchClockBreakdown,
  computeSquadChemistry,
  computeStandings,
  isPickupTournamentFormat,
  MATCH_OF_NIGHT_HYPE_THRESHOLD,
} from '../utils/leagueHelpers.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

interface LiveLeagueHubProps {
  db: LeagueDatabase;
  selectedLeagueId: string;
  onSelectLeague: (id: string) => void;
  onOpenMarket: (
    tab?: 'board' | 'requests' | 'subs' | 'deals' | 'roster',
    leagueId?: string,
    playerId?: string
  ) => void;
  onOpenClubhouse: (teamId: string, playerId?: string) => void;
  onOpenRegister: (
    leagueId: string,
    mode?: 'team' | 'split' | 'solo' | 'waitlist',
    splitCode?: string
  ) => void;
  onDatabaseUpdate?: (db: LeagueDatabase) => void;
  onBrowseLeagues: () => void;
  onRefreshDatabase?: () => Promise<LeagueDatabase>;
}

type HubSection = 'standings' | 'schedule' | 'bracket';

function formatMoney(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(2);
}

export const LiveLeagueHub: React.FC<LiveLeagueHubProps> = ({
  db,
  selectedLeagueId,
  onSelectLeague,
  onOpenMarket,
  onOpenClubhouse,
  onOpenRegister,
  onDatabaseUpdate,
  onBrowseLeagues,
  onRefreshDatabase,
}) => {
  const auth = useAppAuth();
  const [section, setSection] = useState<HubSection>('standings');
  const autoSelectedMembershipRef = useRef('');
  const lastSwapRefreshErrorRef = useRef('');
  const swapRefreshInFlightRef = useRef(false);
  const [scheduleFilter, setScheduleFilter] = useState<'all' | 'Scheduled' | 'Final'>('all');
  const [scheduleView, setScheduleView] = useState<'league' | 'team'>('league');
  const [scheduleTeamId, setScheduleTeamId] = useState('');
  const setHypeFeedback = (message: string) => notifyToastFromMessage(message);
  const setSubFeedback = (message: string) => notifyToastFromMessage(message);
  const [subClaimBusyId, setSubClaimBusyId] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, { home: string; away: string }>>({});
  const [scoreBusyMatchId, setScoreBusyMatchId] = useState('');
  const setScoreFeedback = (message: string) => notifyToastFromMessage(message);
  const [swapRequestMatchId, setSwapRequestMatchId] = useState('');
  const [swapTargetMatchId, setSwapTargetMatchId] = useState('');
  const [swapBusyId, setSwapBusyId] = useState('');
  const [handoffBusyId, setHandoffBusyId] = useState('');
  const [hypeByMatch, setHypeByMatch] = useState<
    Record<string, { hypeCount: number; matchOfNight: boolean }>
  >({});

  const league = db.leagues.find((l) => l.id === selectedLeagueId);
  const isOneDayEvent =
    isPickupTournamentFormat(league?.tournamentEventFormat) ||
    league?.tournamentEventFormat === 'two-team-event';
  const leagueTeams = useMemo(
    () =>
      league
        ? db.teams.filter(
            (team) => team.leagueId === league.id && !team.registrationUnavailable
          )
        : [],
    [league, db.teams]
  );
  const currentScheduleTeamId = scheduleTeamId || leagueTeams[0]?.id || '';

  const standings = useMemo(
    () => (league ? computeStandings(league.id, db.teams, db.matches) : []),
    [league, db.teams, db.matches]
  );
  const accountEmail = auth.email?.trim().toLowerCase();
  const paidPlayer = useMemo(
    () =>
      auth.isSignedIn && auth.emailVerified && accountEmail
        ? db.players
            .filter(
              (player) =>
                player.email.trim().toLowerCase() === accountEmail &&
                player.registrationStatus === 'Complete' &&
                Boolean(player.teamId)
            )
            .sort((a, b) =>
              (b.registrationCompletedAt || b.joinedTeamAt).localeCompare(
                a.registrationCompletedAt || a.joinedTeamAt
              )
            )[0]
        : undefined,
    [auth.isSignedIn, auth.emailVerified, accountEmail, db.players]
  );
  const currentLeaguePlayer = useMemo(
    () =>
      auth.isSignedIn && auth.emailVerified && accountEmail && league
        ? db.players
            .filter(
              (player) =>
                player.leagueId === league.id &&
                (
                  player.email.trim().toLowerCase() === accountEmail ||
                  player.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail
                )
            )
            .sort((a, b) =>
              (b.registrationCompletedAt || b.joinedTeamAt).localeCompare(
                a.registrationCompletedAt || a.joinedTeamAt
              )
            )[0]
        : undefined,
    [auth.isSignedIn, auth.emailVerified, accountEmail, db.players, league]
  );
  const onCallRole = useMemo<'primary' | 'partner' | undefined>(() => {
    if (!currentLeaguePlayer?.onCallPartner || !accountEmail) return undefined;
    if (currentLeaguePlayer.email.trim().toLowerCase() === accountEmail) return 'primary';
    if (
      currentLeaguePlayer.onCallPartner.partnerEmail.trim().toLowerCase() === accountEmail
    ) {
      return 'partner';
    }
    return undefined;
  }, [accountEmail, currentLeaguePlayer]);
  const onCallAvailableForHandoff =
    onCallRole === 'primary'
      ? currentLeaguePlayer?.onCallPartner?.primaryAvailableForHandoff === true
      : onCallRole === 'partner'
        ? currentLeaguePlayer?.onCallPartner?.partnerAvailableForHandoff === true
        : false;
  const standingsRows = useMemo<{ row: StandingRow; isOpenSlot: boolean }[]>(() => {
    if (!league) return [];
    const rows = standings.map((row) => ({ row, isOpenSlot: false }));
    const teamCapacity = Number.isFinite(league.maxTeams)
      ? Math.max(0, Math.floor(league.maxTeams))
      : 0;
    const rowCount = Math.max(rows.length, teamCapacity);
    for (let rank = rows.length + 1; rank <= rowCount; rank += 1) {
      rows.push({
        row: {
          teamId: `open-slot:${league.id}:${rank}`,
          teamName: `Team ${rank}`,
          kitColor: '#475569',
          rank,
          gp: 0,
          w: 0,
          d: 0,
          l: 0,
          gf: 0,
          ga: 0,
          gd: 0,
          pts: 0,
          isStrugglingLifeline: false,
          isPlayoffSpot: false,
        },
        isOpenSlot: true,
      });
    }
    return rows;
  }, [league, standings]);
  const currentLeaguePlayerTeam = currentLeaguePlayer
    ? db.teams.find((team) => team.id === currentLeaguePlayer.teamId)
    : undefined;
  const currentLeagueRegistrationComplete =
    currentLeaguePlayer?.registrationStatus === 'Complete' && currentLeaguePlayer.waiverSigned;
  const paidPlayerStanding =
    currentLeagueRegistrationComplete && currentLeaguePlayerTeam
    ? standings.find((row) => row.teamId === currentLeaguePlayerTeam?.id)
    : undefined;
  useEffect(() => {
    if (!auth.isLoaded) return;
    if (currentLeaguePlayer) return;
    if (!paidPlayer) {
      autoSelectedMembershipRef.current = '';
      return;
    }
    const membershipKey = `${paidPlayer.id}:${paidPlayer.registrationCompletedAt || paidPlayer.registrationStatus}`;
    if (autoSelectedMembershipRef.current !== membershipKey) {
      autoSelectedMembershipRef.current = membershipKey;
      onSelectLeague(paidPlayer.leagueId);
    }
  }, [auth.isLoaded, onSelectLeague, paidPlayer]);
  useEffect(() => {
    if (isOneDayEvent && section !== 'schedule') setSection('schedule');
  }, [isOneDayEvent, section]);
  useEffect(() => {
    if (onCallRole && scheduleView !== 'team') setScheduleView('team');
  }, [onCallRole, scheduleView]);
  const chemistryByTeam = useMemo(() => {
    if (!league) return new Map<string, ReturnType<typeof computeSquadChemistry>>();
    return new Map(
      standings.map((row) => [
        row.teamId,
        computeSquadChemistry(league.id, row.teamId, db.teams, db.players, db.matches),
      ])
    );
  }, [league, standings, db.teams, db.players, db.matches]);

  const leagueMatches = useMemo(() => {
    if (!league) return [];
    return db.matches
      .filter((m) => m.leagueId === league.id && (m.stage === 'Regular' || m.stage === 'Group'))
      .filter((m) => scheduleFilter === 'all' || m.status === scheduleFilter)
      .filter(
        (m) =>
          scheduleView === 'league' ||
          m.homeTeamId === currentScheduleTeamId ||
          m.awayTeamId === currentScheduleTeamId
      )
      .filter(
        (m) =>
          !onCallRole ||
          currentLeaguePlayer?.onCallPartner?.matchAssignments?.[m.id] === onCallRole ||
          currentLeaguePlayer?.onCallPartner?.matchAssignments?.[m.id] === 'both'
      )
      .sort((a, b) => b.week - a.week);
  }, [
    league,
    db.matches,
    scheduleFilter,
    scheduleView,
    currentScheduleTeamId,
    currentLeaguePlayer,
    onCallRole,
  ]);
  const partnerAssignedMatches = useMemo(() => {
    if (!league || !onCallRole || !currentLeaguePlayer?.onCallPartner) return [];
    const partnerRole = onCallRole === 'primary' ? 'partner' : 'primary';
    return db.matches
      .filter(
        (match) =>
          match.leagueId === league.id &&
          match.status === 'Scheduled' &&
          currentLeaguePlayer.onCallPartner?.matchAssignments?.[match.id] === partnerRole
      )
      .sort((a, b) =>
        `${a.scheduledDate}${a.scheduledTime}`.localeCompare(
          `${b.scheduledDate}${b.scheduledTime}`
        )
      );
  }, [league, db.matches, currentLeaguePlayer, onCallRole]);
  const pendingSwapRequests = useMemo(
    () =>
      currentLeaguePlayer?.onCallPartner?.swapRequests?.filter(
        (request) => request.status === 'Pending'
      ) || [],
    [currentLeaguePlayer]
  );

  useEffect(() => {
    if (!onCallRole || !onRefreshDatabase) return;
    let active = true;
    const refreshSwapState = async () => {
      if (swapRefreshInFlightRef.current) return;
      swapRefreshInFlightRef.current = true;
      try {
        await onRefreshDatabase();
        lastSwapRefreshErrorRef.current = '';
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Could not refresh on-call schedule updates.';
        if (active && lastSwapRefreshErrorRef.current !== message) {
          lastSwapRefreshErrorRef.current = message;
          notifyToastFromMessage(`Schedule updates could not be refreshed: ${message}`);
        }
      } finally {
        swapRefreshInFlightRef.current = false;
      }
    };
    const timer = window.setInterval(() => void refreshSwapState(), 10000);
    window.addEventListener('focus', refreshSwapState);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshSwapState);
    };
  }, [onCallRole, onRefreshDatabase]);

  useEffect(() => {
    if (!league || section !== 'schedule') return;
    let active = true;
    const refreshHype = async () => {
      try {
        const response = await fetch(`/api/leagues/${league.id}/match-hype`);
        if (!response.ok) throw new Error('Could not refresh match hype.');
        const data = (await response.json()) as Array<{
          id: string;
          hypeCount: number;
          matchOfNight: boolean;
        }>;
        if (active) {
          setHypeByMatch(
            Object.fromEntries(
              data.map((match) => [
                match.id,
                { hypeCount: match.hypeCount, matchOfNight: match.matchOfNight },
              ])
            )
          );
        }
      } catch {
        if (active) setHypeFeedback('Live hype updates are temporarily unavailable.');
      }
    };
    void refreshHype();
    const timer = window.setInterval(() => void refreshHype(), 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [league, section]);

  const claimMatchSub = async (subRequestId: string) => {
    if (!currentLeaguePlayer || !accountEmail) {
      auth.openSignIn();
      setSubFeedback('Sign in with your registered league-player account to claim this matchday spot.');
      return;
    }
    if (!currentLeaguePlayer.availableToSub) {
      setSubFeedback('Enable Available to Sub in your player profile before claiming a matchday spot.');
      return;
    }
    setSubClaimBusyId(subRequestId);
    setSubFeedback('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const response = await fetch(`/api/subs/${subRequestId}/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ playerId: currentLeaguePlayer.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not claim this matchday spot.');
      onDatabaseUpdate?.(result as LeagueDatabase);
      setSubFeedback('Matchday substitute spot claimed.');
    } catch (error) {
      setSubFeedback(error instanceof Error ? error.message : 'Could not claim this matchday spot.');
    } finally {
      setSubClaimBusyId('');
    }
  };

  const submitOnCallSwap = async (
    requestedMatchId: string,
    offeredMatchId: string
  ) => {
    if (!currentLeaguePlayer || !onCallRole) return;
    setSwapBusyId(requestedMatchId);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again.');
      const response = await fetch('/api/on-call/swap-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          playerId: currentLeaguePlayer.id,
          requestedMatchId,
          offeredMatchId,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not request this swap.');
      onDatabaseUpdate?.(result.db);
      notifyToastFromMessage(
        typeof result.notificationDeliveryError === 'string'
          ? result.notificationDeliveryError
          : 'Schedule swap request sent. Your partner can accept or decline it from the league schedule.'
      );
      setSwapRequestMatchId('');
      setSwapTargetMatchId('');
    } catch (error) {
      notifyToastFromMessage(
        error instanceof Error ? error.message : 'Could not request this swap.'
      );
    } finally {
      setSwapBusyId('');
    }
  };

  const respondToOnCallSwap = async (
    request: OnCallSwapRequest,
    action: 'accept' | 'reject'
  ) => {
    if (!currentLeaguePlayer) return;
    setSwapBusyId(request.id);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again.');
      const response = await fetch('/api/on-call/swap-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          playerId: currentLeaguePlayer.id,
          requestId: request.id,
          action,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not respond to this swap.');
      onDatabaseUpdate?.(result.db);
      notifyToastFromMessage(
        action === 'accept' ? 'Schedule swap accepted.' : 'Schedule swap declined.'
      );
    } catch (error) {
      notifyToastFromMessage(
        error instanceof Error ? error.message : 'Could not respond to this swap.'
      );
    } finally {
      setSwapBusyId('');
    }
  };

  const setOnCallAvailability = async (availableForHandoff: boolean) => {
    if (!currentLeaguePlayer || !onCallRole) return;
    setHandoffBusyId('availability');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again.');
      const response = await fetch('/api/on-call/handoff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          playerId: currentLeaguePlayer.id,
          availableForHandoff,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update availability.');
      onDatabaseUpdate?.(result.db);
      notifyToastFromMessage(
        result.message ||
          (availableForHandoff
            ? 'You are now available to cover your partner.'
            : 'You are no longer available to cover your partner.')
      );
    } catch (error) {
      notifyToastFromMessage(
        error instanceof Error ? error.message : 'Could not update availability.'
      );
    } finally {
      setHandoffBusyId('');
    }
  };

  const requestOnCallHandoff = async (matchId: string, unavailable: boolean) => {
    if (!currentLeaguePlayer || !onCallRole) return;
    setHandoffBusyId(matchId);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again.');
      const response = await fetch('/api/on-call/handoff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          playerId: currentLeaguePlayer.id,
          matchId,
          unavailable,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update handoff.');
      onDatabaseUpdate?.(result.db);
      notifyToastFromMessage(
        result.message ||
          (unavailable ? 'Unavailable for this game.' : 'Available for this game.')
      );
    } catch (error) {
      notifyToastFromMessage(
        error instanceof Error ? error.message : 'Could not update handoff.'
      );
    } finally {
      setHandoffBusyId('');
    }
  };

  const bracketMatches = useMemo(() => {
    if (!league) return [];
    return db.matches.filter(
      (m) => m.leagueId === league.id && m.stage !== 'Regular' && m.stage !== 'Group'
    );
  }, [league, db.matches]);

  if (!league) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16 pb-24">
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 sm:p-10 text-center space-y-4">
          <Trophy className="h-10 w-10 text-amber-400 mx-auto" />
          <h1 className="font-display text-3xl font-bold text-white">
            Choose a league to open its Hub
          </h1>
          <p className="text-sm text-slate-400 max-w-lg mx-auto">
            Your active league Hub stays focused on one event. Choose a joined league in the top bar, or browse public events to open one.
          </p>
          <button
            type="button"
            onClick={onBrowseLeagues}
            className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950"
          >
            Browse public events
          </button>
        </div>
      </div>
    );
  }

  const prizeInfo = computeDynamicPrizeDisplay(league);
  const transferOpen =
    !league.rosterLocked &&
    !league.isPlayoffsActive &&
    league.currentWeek >= (league.transferWindowOpenWeek ?? 1) &&
    league.currentWeek <= league.transferDeadlineWeek;
  const lowerTableTransferExtensionOpen =
    !league.rosterLocked &&
    !league.isPlayoffsActive &&
    league.currentWeek > league.transferDeadlineWeek &&
    league.currentWeek <= league.transferDeadlineWeek + (league.transferExtensionWeeks ?? 1);
  const isTestingPreview = league.status === 'TESTING' || standings.every((s) => s.gp === 0);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 pb-24 space-y-6">
      {/* Active league */}
      <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
              <span>Live League & Tournament Hub</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-amber-300 font-semibold">{league.status}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-0.5">
              {league.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 mt-1.5">
              <span>{league.locationName}</span>
              <span aria-hidden="true">·</span>
              <span>
                Fields:{' '}
                {(db.venues.find((v) => v.id === league.venueId)?.fields || ['Turf 1']).join(', ')}
              </span>
              <span aria-hidden="true">·</span>
              <span>25m / 5m HT / 25m (55m)</span>
              <span aria-hidden="true">·</span>
              <span>
                {calculateSeasonDurationLabel(
                  league.gameWeeks,
                  league.gamesPerWeek,
                  league.leagueType,
                  league.competitionStructure,
                  league.knockoutTeamCount ?? 4,
                  league.tournamentEventDates
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span className={transferOpen || lowerTableTransferExtensionOpen ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                {transferOpen
                  ? `Transfer Window Open (Weeks ${league.transferWindowOpenWeek ?? 1}–${league.transferDeadlineWeek})`
                  : lowerTableTransferExtensionOpen
                  ? `Transfer Extension Open for Ranks 8–10 (through Week ${league.transferDeadlineWeek + (league.transferExtensionWeeks ?? 1)}); other teams may only accept or decline`
                  : 'Transfer Window Locked'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Anti-Ringer: Min {league.playoffMinGames} GP</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3.5 py-2">
              <div className="text-[10px] font-medium text-amber-300">Cash Pot</div>
              <div className="font-display text-base font-bold text-amber-300 whitespace-nowrap">
                {prizeInfo.headlinePrize}
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-white/10">
          {[
            ...(!isOneDayEvent
              ? [{ id: 'standings' as const, label: 'Standings', icon: <Trophy className="h-4 w-4" /> }]
              : []),
            { id: 'schedule' as const, label: 'Schedule & Scores', icon: <Calendar className="h-4 w-4" /> },
            ...(!isOneDayEvent
              ? [{ id: 'bracket' as const, label: 'Playoff Bracket', icon: <GitBranch className="h-4 w-4" /> }]
              : []),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                section === tab.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#090D12] text-slate-300 hover:text-white border border-white/10'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {currentLeaguePlayer && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-4 py-3 text-sm ${
            currentLeagueRegistrationComplete
              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
              : 'border-amber-400/30 bg-amber-500/10 text-amber-100'
          }`}
        >
          <span className="font-semibold">
            {currentLeagueRegistrationComplete
              ? `You’re registered for ${league.name}`
              : `Your registration for ${league.name} needs completion`}
          </span>
          <span className="ml-2 text-xs opacity-80">
            {currentLeaguePlayerTeam
              ? `Player: ${currentLeaguePlayer.name} · Team: ${currentLeaguePlayerTeam.name}`
              : `Player: ${currentLeaguePlayer.name}`}
          </span>
          {!currentLeagueRegistrationComplete && (
            <span className="mt-1 block text-xs opacity-80">
              Complete any outstanding payment and sign the waiver to confirm.
            </span>
          )}
        </div>
      )}

      {/* Pre-Season 0-0-0 Testing Preview Callout */}
      {isTestingPreview && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-amber-200 font-medium">
            PRE-SEASON TESTING PREVIEW: No matches have been finalized yet. Confirmed teams show 0 GP · 0 W · 0 D · 0 L · 0 PTS; open rows reflect the team capacity set in Admin ({league.startDate}).
          </span>
          <span className="font-mono-num text-amber-300 font-bold shrink-0">
            Status: {league.status}
          </span>
        </div>
      )}

      {/* Section Content */}
      {section === 'standings' && !isOneDayEvent && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold text-white">Standings</h2>
                <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  Hub Preview
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Official ranks update from finalized results. Open slots reflect the team capacity configured in Admin.
                {currentLeaguePlayer
                  ? !currentLeagueRegistrationComplete
                    ? ` Your registration for ${league.name} is not complete yet.`
                    : paidPlayerStanding
                      ? ` Your team, ${currentLeaguePlayerTeam?.name}, is ranked #${paidPlayerStanding.rank}.`
                      : ` Your registration is linked to ${league.name}; its official rank appears when your team is confirmed.`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <span className="rounded-lg border border-white/10 bg-[#090D12] px-2.5 py-2 text-[10px] font-semibold text-slate-300">
                {standings.length} confirmed
              </span>
              <span className="rounded-lg border border-white/10 bg-[#090D12] px-2.5 py-2 text-[10px] font-semibold text-slate-400">
                {Math.max(0, standingsRows.length - standings.length)} open
              </span>
              <button
                type="button"
                onClick={() => onOpenMarket()}
                className="min-h-[38px] rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-400/20 cursor-pointer"
              >
                Open Transfer &amp; Sub Market
              </button>
            </div>
          </div>

          {standingsRows.length === 0 ? (
            <div className="p-8 sm:p-10 text-center space-y-4">
              <Users className="h-9 w-9 text-emerald-400 mx-auto" />
              <div className="space-y-1">
                <h3 className="font-display text-xl font-bold text-white">
                  No Teams in {league.name} Yet
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Standings will appear here once teams join this league. You can still browse its schedule, community, and other league features.
                </p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-[#090D12] text-[11px] font-semibold text-slate-400">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Team</th>
                    <th className="py-3 px-3 text-right">GP</th>
                    <th className="py-3 px-3 text-right">W</th>
                    <th className="py-3 px-3 text-right">D</th>
                    <th className="py-3 px-3 text-right">L</th>
                    <th className="py-3 px-3 text-right">GF</th>
                    <th className="py-3 px-3 text-right">GA</th>
                    <th className="py-3 px-3 text-right">GD</th>
                    <th className="py-3 px-4 text-right">PTS</th>
                    <th className="py-3 px-4">Zone &amp; Hub</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {standingsRows.map(({ row, isOpenSlot }) => {
                    const chemistry = chemistryByTeam.get(row.teamId);
                    const isUserTeam =
                      currentLeagueRegistrationComplete &&
                      row.teamId === currentLeaguePlayerTeam?.id;
                    return (
                    <tr
                      key={row.teamId}
                      className={`transition-colors ${
                        isUserTeam
                          ? 'bg-emerald-500/10'
                          : isOpenSlot
                            ? 'bg-[#0C121A] text-slate-500'
                            : row.rank === 1
                              ? 'bg-emerald-500/[0.03] hover:bg-emerald-500/[0.06]'
                              : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono-num text-xs font-bold text-slate-400">
                        <span
                          className={`inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-1 ${
                            isUserTeam
                              ? 'bg-emerald-500 text-slate-950'
                              : isOpenSlot
                                ? 'bg-white/5 text-slate-500'
                                : row.rank === 1
                                  ? 'bg-amber-400/15 text-amber-300'
                                  : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {row.rank}
                          {league.status === 'COMPLETED' && row.rank <= 3 && (
                            <Trophy
                              className={`h-3.5 w-3.5 ${
                                row.rank === 1 ? 'text-amber-300' : row.rank === 2 ? 'text-slate-300' : 'text-orange-400'
                              }`}
                              aria-label={`${row.rank === 1 ? 'Gold' : row.rank === 2 ? 'Silver' : 'Bronze'} trophy`}
                            />
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-white whitespace-nowrap">
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-2.5">
                            <span
                              className="h-2.5 w-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: row.kitColor }}
                            />
                            {isOpenSlot ? (
                              <>
                                <span>{row.teamName}</span>
                                <span className="rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                                  Open
                                </span>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onOpenClubhouse(row.teamId)}
                                className="inline-flex items-center gap-2 hover:text-emerald-400 cursor-pointer"
                              >
                                <span>{row.teamName}</span>
                              </button>
                            )}
                            {isUserTeam && (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                Your team
                              </span>
                            )}
                          </div>
                          {!isOpenSlot ? (
                            <div
                              className="flex items-center gap-2"
                              title="Chemistry blends current-roster match continuity, returning teammates from prior seasons, unbeaten and defensive form, and league position."
                            >
                              <span className="text-[10px] font-medium text-slate-400">
                                Chemistry {chemistry?.percentage ?? 20}%
                              </span>
                              <span
                                role="progressbar"
                                aria-label={`${row.teamName} squad chemistry`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={chemistry?.percentage ?? 20}
                                className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10"
                              >
                                <span
                                  className="block h-full rounded-full bg-emerald-400"
                                  style={{ width: `${chemistry?.percentage ?? 20}%` }}
                                />
                              </span>
                              {chemistry?.coreDynasty && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                                  <Shield className="h-3 w-3" />
                                  Core Dynasty
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500">Awaiting team</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.gp}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.w}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.d}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.l}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.gf}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{isOpenSlot ? '—' : row.ga}</td>
                      <td
                        className={`py-3 px-3 text-right font-mono-num font-medium ${
                          isOpenSlot
                            ? 'text-slate-500'
                            : row.gd > 0
                            ? 'text-emerald-400'
                            : row.gd < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {isOpenSlot ? '—' : row.gd > 0 ? `+${row.gd}` : row.gd}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-white">
                        {isOpenSlot ? '—' : row.pts}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {isOpenSlot ? (
                            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                              Open slot
                            </span>
                          ) : isTestingPreview ? (
                            <span className="text-amber-300">Pre-Season Preview</span>
                          ) : row.isPlayoffSpot ? (
                            <span className="font-medium text-emerald-400">Playoff Seed</span>
                          ) : row.isStrugglingLifeline ? (
                            <span className="font-medium text-amber-400">8th–10th Lifeline</span>
                          ) : (
                            <span className="text-slate-500">Mid-Table</span>
                          )}
                          {!isOpenSlot && (
                            <button
                              type="button"
                              onClick={() => onOpenClubhouse(row.teamId)}
                              className="rounded border border-white/15 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300 cursor-pointer"
                            >
                              Manage
                            </button>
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
        </div>
      )}

      {section === 'schedule' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                {onCallRole
                  ? 'My On-Call Schedule'
                  : scheduleView === 'team'
                    ? 'My Team Schedule'
                    : 'League Schedule & Results'}
              </h2>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScheduleView('team')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    scheduleView === 'team' ? 'bg-emerald-500 text-slate-950' : 'border border-white/10 text-slate-300'
                  }`}
                >
                  My Team
                </button>
                {!onCallRole && (
                  <button
                    type="button"
                    onClick={() => setScheduleView('league')}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      scheduleView === 'league' ? 'bg-emerald-500 text-slate-950' : 'border border-white/10 text-slate-300'
                    }`}
                  >
                    All Teams
                  </button>
                )}
                {scheduleView === 'team' && (
                  <select
                    value={currentScheduleTeamId}
                    onChange={(event) => setScheduleTeamId(event.target.value)}
                    className="rounded-md border border-white/10 bg-[#111821] px-2 py-1 text-xs text-white"
                    aria-label="Select team schedule"
                  >
                    {leagueTeams.map((team) => (
                      <option key={team.id} value={team.id}>{team.name}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111821] p-1">
              {(['all', 'Scheduled', 'Final'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setScheduleFilter(st)}
                  className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                    scheduleFilter === st
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {st === 'all' ? 'All Matches' : st === 'Scheduled' ? 'Upcoming' : 'Final'}
                </button>
              ))}
            </div>
          </div>

          {onCallRole && (
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 px-4 py-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white">Rotation balance</p>
                  <p className="mt-1 text-[11px] text-slate-400">Games covered and makeup slots earned</p>
                </div>
                <div className="flex gap-2 text-xs">
                  <span className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-slate-300">
                    <strong className="text-white">{(currentLeaguePlayer?.onCallPartner?.handoffs || []).filter((entry) => entry.coveringRole === onCallRole).length}</strong> games covered
                  </span>
                  <span className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-3 py-2 text-emerald-200">
                    <strong>{((onCallRole === 'primary'
                      ? currentLeaguePlayer?.onCallPartner?.primaryMakeupMatchIds
                      : currentLeaguePlayer?.onCallPartner?.partnerMakeupMatchIds) || []).length}</strong> makeup slots
                  </span>
                </div>
              </div>
              {currentLeaguePlayer?.onCallPartner?.rotationHistory?.length ? (
                <details className="mt-3 border-t border-white/10 pt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-300">Rotation history</summary>
                  <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                    {[...(currentLeaguePlayer.onCallPartner.rotationHistory || [])].reverse().slice(0, 20).map((entry) => (
                      <div key={entry.id} className="rounded-lg border border-white/10 px-3 py-2">
                        <p className="text-[11px] font-semibold text-white">{entry.type}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{entry.message}</p>
                        <p className="mt-1 text-[10px] text-slate-500">{new Date(entry.createdAt).toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          )}

          {onCallRole && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/5 px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-white">Partner coverage availability</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {onCallAvailableForHandoff
                    ? 'You are available to cover your partner’s game and next assigned slot.'
                    : 'Turn this on when you can cover your partner’s game.'}
                </p>
              </div>
              <button
                type="button"
                disabled={handoffBusyId === 'availability'}
                onClick={() => void setOnCallAvailability(!onCallAvailableForHandoff)}
                className={`rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50 ${
                  onCallAvailableForHandoff
                    ? 'border border-emerald-400/40 text-emerald-300'
                    : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {handoffBusyId === 'availability'
                  ? 'Updating…'
                  : onCallAvailableForHandoff
                    ? 'Available to Cover'
                    : 'Mark Available to Cover'}
              </button>
            </div>
          )}

          {leagueMatches.some((match) => (hypeByMatch[match.id]?.matchOfNight ?? match.matchOfNight)) && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm font-bold text-amber-200">
              Crazy Match Happening Now — the sideline has named this the Match of the Night!
            </div>
          )}
          {leagueMatches.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#111821] p-10 text-center text-sm text-slate-400">
              Kickoff Date TBD — Match schedule will publish once registration closes (or Admin generates preview weeks).
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {leagueMatches.map((m) => {
                const matchCancelled = m.scheduleAlertStatus === 'Cancelled';
                const clock = computeMatchClockBreakdown(
                  m.scheduledTime,
                  m.firstHalfMins ?? 25,
                  m.halftimeMins ?? 5,
                  m.secondHalfMins ?? 25
                );
                const acceptedSubs = db.subRequests.filter(
                  (request) =>
                    request.matchId === m.id &&
                    (request.status === 'Claimed' || request.status === 'Filled') &&
                    request.claimedByName
                );
                const openSubs = db.subRequests.filter(
                  (request) => request.matchId === m.id && request.status === 'Open'
                );
                const hypeCount = hypeByMatch[m.id]?.hypeCount ?? m.hypeCount ?? 0;
                const hypeProgress = Math.min(100, (hypeCount / MATCH_OF_NIGHT_HYPE_THRESHOLD) * 100);
                const onCallSwapRequest = pendingSwapRequests.find(
                  (request) =>
                    request.requestedMatchId === m.id ||
                    request.offeredMatchId === m.id
                );
                const isIncomingOnCallSwap =
                  Boolean(onCallSwapRequest) &&
                  onCallSwapRequest?.requestedBy !== onCallRole;
                const isOnCallAssignedMatch =
                  Boolean(onCallRole) &&
                  (
                    currentLeaguePlayer?.onCallPartner?.matchAssignments?.[m.id] === onCallRole ||
                    currentLeaguePlayer?.onCallPartner?.matchAssignments?.[m.id] === 'both'
                  );
                const isBothOnCallAssigned =
                  currentLeaguePlayer?.onCallPartner?.matchAssignments?.[m.id] === 'both';
                const isMakeupWeek =
                  currentLeaguePlayer?.onCallPartner?.makeupMatchIds?.includes(m.id) === true;
                const isUnavailableForOnCall =
                  Boolean(onCallRole) &&
                  (
                    onCallRole === 'primary'
                      ? currentLeaguePlayer?.onCallPartner?.primaryUnavailableMatchIds
                      : currentLeaguePlayer?.onCallPartner?.partnerUnavailableMatchIds
                  )?.includes(m.id) === true;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border border-white/10 bg-[#111821] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-emerald-400">
                        Week {m.week} · Assigned Field: {m.fieldNumber}
                        {matchCancelled && <span className="ml-2 text-rose-300">Cancelled</span>}
                      </span>
                      <span className="font-mono-num text-slate-300">
                        {m.scheduledDate} · {clock.kickoff} – {clock.fullTime}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 py-1">
                      <div className="flex-1 text-sm font-semibold text-white truncate">
                        {m.homeTeamName}
                      </div>
                      <div className="shrink-0 rounded-lg border border-white/10 bg-[#090D12] px-3 py-1.5 font-mono-num text-sm font-bold text-white">
                        {m.status === 'Final' ? `${m.homeScore} — ${m.awayScore}` : 'vs'}
                      </div>
                      <div className="flex-1 text-right text-sm font-semibold text-white truncate">
                        {m.awayTeamName}
                      </div>
                    </div>
                    {m.scheduleAlertStatus && (
                      <div className="rounded-lg border border-rose-400/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-200">
                        {m.scheduleAlertStatus === 'Cancelled' ? 'Match cancelled' : 'Match rescheduled'}
                        {m.scheduleAlertMessage ? `: ${m.scheduleAlertMessage}` : ''}
                      </div>
                    )}

                    {onCallRole && isOnCallAssignedMatch && (
                      <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-slate-300">
                            {isBothOnCallAssigned
                              ? 'Both rotation partners are assigned.'
                              : isMakeupWeek
                                ? 'Makeup week assigned to you.'
                                : isUnavailableForOnCall
                                  ? 'Marked unavailable for this game.'
                                  : 'You are assigned to this game.'}
                          </p>
                          {!isBothOnCallAssigned && (
                            <button
                              type="button"
                              disabled={handoffBusyId === m.id}
                              onClick={() =>
                                void requestOnCallHandoff(m.id, !isUnavailableForOnCall)
                              }
                              className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                                isUnavailableForOnCall
                                  ? 'border border-white/15 text-slate-300'
                                  : 'bg-amber-400 text-slate-950'
                              }`}
                            >
                              {handoffBusyId === m.id
                                ? 'Updating…'
                                : isUnavailableForOnCall
                                  ? 'Mark Available'
                                  : 'Cannot Play This Week'}
                            </button>
                          )}
                        </div>
                        {isUnavailableForOnCall && !isBothOnCallAssigned && (
                          <p className="mt-2 text-[11px] text-slate-400">
                            If your partner is available, they cover this game and your next assigned slot.
                          </p>
                        )}
                      </div>
                    )}

                    {onCallRole && isOnCallAssignedMatch && !isBothOnCallAssigned && (
                      <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-3">
                        {onCallSwapRequest ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-slate-300">
                              {isIncomingOnCallSwap
                                ? 'Your partner requested a schedule swap.'
                                : 'Swap request sent to your partner.'}
                            </p>
                            {isIncomingOnCallSwap && (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={swapBusyId === onCallSwapRequest.id}
                                  onClick={() =>
                                    void respondToOnCallSwap(onCallSwapRequest, 'accept')
                                  }
                                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={swapBusyId === onCallSwapRequest.id}
                                  onClick={() =>
                                    void respondToOnCallSwap(onCallSwapRequest, 'reject')
                                  }
                                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-300 disabled:opacity-50"
                                >
                                  Decline
                                </button>
                              </div>
                            )}
                          </div>
                        ) : swapRequestMatchId === m.id ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-xs text-slate-300">
                              Trade with
                              <select
                                value={swapTargetMatchId}
                                onChange={(event) => setSwapTargetMatchId(event.target.value)}
                                className="ml-2 rounded-lg border border-white/15 bg-[#090D12] px-2 py-1.5 text-xs text-white"
                              >
                                <option value="">Choose partner game</option>
                                {partnerAssignedMatches.map((match) => (
                                  <option key={match.id} value={match.id}>
                                    {match.scheduledDate} · {match.scheduledTime}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              disabled={!swapTargetMatchId || swapBusyId === m.id}
                              onClick={() => void submitOnCallSwap(m.id, swapTargetMatchId)}
                              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                            >
                              Send request
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSwapRequestMatchId('');
                                setSwapTargetMatchId('');
                              }}
                              className="text-xs text-slate-400 hover:text-white"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={partnerAssignedMatches.length === 0}
                            onClick={() => {
                              setSwapRequestMatchId(m.id);
                              setSwapTargetMatchId('');
                            }}
                            className="text-xs font-semibold text-emerald-300 disabled:opacity-50"
                          >
                            Request Swap
                          </button>
                        )}
                      </div>
                    )}

                    {acceptedSubs.length > 0 && !matchCancelled && (
                      <div className="space-y-2 rounded-lg border border-emerald-400/20 bg-emerald-500/5 p-3">
                        {acceptedSubs.map((request) => (
                          <div key={request.id} className="text-xs">
                            <p className="font-semibold text-emerald-300">
                              Sub confirmed: {request.claimedByName} · {request.teamName}
                            </p>
                            <p className="mt-1 text-slate-300">
                              {request.matchDate} · {request.matchTime} · {request.fieldLocation}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {openSubs.length > 0 && !matchCancelled && (
                      <div className="space-y-2 rounded-lg border border-amber-400/20 bg-amber-500/5 p-3">
                        {openSubs.map((request) => {
                          const alreadyInMatch = Boolean(
                            currentLeaguePlayer &&
                            db.players.some(
                              (player) =>
                                player.email.trim().toLowerCase() === accountEmail &&
                                (player.teamId === m.homeTeamId || player.teamId === m.awayTeamId)
                            )
                          );
                          const positionMatches =
                            request.positionNeeded === 'ANY' ||
                            currentLeaguePlayer?.position === request.positionNeeded;
                          const eligibleToClaim =
                            Boolean(currentLeaguePlayer) &&
                            currentLeaguePlayer?.availableToSub === true &&
                            !currentLeaguePlayer.suspendedNextMatch &&
                            currentLeaguePlayer.teamId !== request.teamId &&
                            !alreadyInMatch &&
                            positionMatches;
                          return (
                            <div key={request.id} className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <p className="text-xs font-semibold text-amber-200">
                                  {request.teamName} needs {request.positionNeeded} · {request.subFee}
                                </p>
                                <p className="mt-1 text-[11px] text-slate-400">{request.fieldLocation}</p>
                              </div>
                              {eligibleToClaim && (
                                <button
                                  type="button"
                                  disabled={Boolean(subClaimBusyId)}
                                  onClick={() => void claimMatchSub(request.id)}
                                  className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                                >
                                  {subClaimBusyId === request.id ? 'Claiming…' : 'Claim spot'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-2 border-t border-white/5">
                      <span
                        className={
                          m.status === 'Final'
                            ? 'text-emerald-400 font-medium'
                            : matchCancelled
                              ? 'text-rose-300 font-medium'
                              : 'text-amber-400 font-medium'
                        }
                      >
                        {m.status === 'Final'
                          ? 'Final Score Verified'
                          : matchCancelled
                            ? 'Cancelled'
                            : 'Scheduled Fixture'}
                      </span>
                      <span className="font-mono-num text-slate-400">
                        {clock.timelineLabel}
                      </span>
                    </div>
                    {m.status === 'Scheduled' && !matchCancelled && !m.scoreProposal && (
                      <div className="space-y-2 rounded-lg border border-white/10 bg-[#090D12] p-3">
                        {auth.isSignedIn ? (
                          <form
                            onSubmit={async (event) => {
                              event.preventDefault();
                              setScoreBusyMatchId(m.id);
                              setScoreFeedback('');
                              try {
                                const draft = scoreDrafts[m.id] || { home: '', away: '' };
                                const token = await auth.getToken();
                                if (!token) throw new Error('Your sign-in session expired. Sign in again.');
                                const response = await fetch(`/api/matches/${m.id}/propose-result`, {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`,
                                  },
                                  body: JSON.stringify({
                                    homeScore: Number(draft.home),
                                    awayScore: Number(draft.away),
                                  }),
                                });
                                const data = await response.json();
                                if (!response.ok) throw new Error(data.error || 'Could not report this score.');
                                onDatabaseUpdate?.(data as LeagueDatabase);
                                setScoreDrafts((current) => ({
                                  ...current,
                                  [m.id]: { home: '', away: '' },
                                }));
                                setScoreFeedback('Score reported. It will be saved to the standings after the opposing team accepts.');
                              } catch (error) {
                                setScoreFeedback(error instanceof Error ? error.message : 'Could not report this score.');
                              } finally {
                                setScoreBusyMatchId('');
                              }
                            }}
                            className="flex flex-wrap items-end gap-2"
                          >
                            <span className="mr-auto text-xs text-slate-300">
                              Played? Report the score for both teams:
                            </span>
                            <label className="text-[10px] text-slate-400">
                              {m.homeTeamName}
                              <input
                                type="number"
                                min="0"
                                max="99"
                                step="1"
                                required
                                aria-label={`${m.homeTeamName} reported score`}
                                value={scoreDrafts[m.id]?.home ?? ''}
                                onChange={(event) =>
                                  setScoreDrafts((current) => ({
                                    ...current,
                                    [m.id]: { ...(current[m.id] || { home: '', away: '' }), home: event.target.value },
                                  }))
                                }
                                className="mt-1 block w-16 rounded border border-white/15 bg-[#111821] px-2 py-1.5 text-center text-sm text-white"
                              />
                            </label>
                            <span className="pb-2 text-slate-500">–</span>
                            <label className="text-[10px] text-slate-400">
                              {m.awayTeamName}
                              <input
                                type="number"
                                min="0"
                                max="99"
                                step="1"
                                required
                                aria-label={`${m.awayTeamName} reported score`}
                                value={scoreDrafts[m.id]?.away ?? ''}
                                onChange={(event) =>
                                  setScoreDrafts((current) => ({
                                    ...current,
                                    [m.id]: { ...(current[m.id] || { home: '', away: '' }), away: event.target.value },
                                  }))
                                }
                                className="mt-1 block w-16 rounded border border-white/15 bg-[#111821] px-2 py-1.5 text-center text-sm text-white"
                              />
                            </label>
                            <button
                              type="submit"
                              disabled={scoreBusyMatchId === m.id}
                              className="min-h-9 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                            >
                              {scoreBusyMatchId === m.id ? 'Reporting…' : 'Report score'}
                            </button>
                          </form>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-slate-300">Sign in with the email on your team roster to report a score.</span>
                            <SignInButton mode="modal">
                              <button type="button" className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950">
                                Sign in
                              </button>
                            </SignInButton>
                          </div>
                        )}
                      </div>
                    )}
                    {m.status === 'Scheduled' && !matchCancelled && m.scoreProposal && (
                      <div className="space-y-2 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-amber-200">
                            Reported by {m.scoreProposal.playerName}: {m.homeTeamName} {m.scoreProposal.homeScore} – {m.scoreProposal.awayScore} {m.awayTeamName}
                          </span>
                          <span className="text-[10px] text-slate-400">Awaiting opposing team confirmation</span>
                        </div>
                        {auth.isSignedIn &&
                          db.players.some(
                            (player) =>
                              player.email.trim().toLowerCase() === auth.email?.toLowerCase() &&
                              player.teamId !== m.scoreProposal?.teamId &&
                              (player.teamId === m.homeTeamId || player.teamId === m.awayTeamId)
                          ) && (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={scoreBusyMatchId === m.id}
                                onClick={async () => {
                                  setScoreBusyMatchId(m.id);
                                  setScoreFeedback('');
                                  try {
                                    const token = await auth.getToken();
                                    if (!token) throw new Error('Your sign-in session expired. Sign in again.');
                                    const response = await fetch(`/api/matches/${m.id}/respond-to-result`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                      body: JSON.stringify({ decision: 'accept' }),
                                    });
                                    const data = await response.json();
                                    if (!response.ok) throw new Error(data.error || 'Could not accept this score.');
                                    onDatabaseUpdate?.(data as LeagueDatabase);
                                  } catch (error) {
                                    setScoreFeedback(error instanceof Error ? error.message : 'Could not accept this score.');
                                  } finally {
                                    setScoreBusyMatchId('');
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" /> Accept score
                              </button>
                              <button
                                type="button"
                                disabled={scoreBusyMatchId === m.id}
                                onClick={async () => {
                                  setScoreBusyMatchId(m.id);
                                  setScoreFeedback('');
                                  try {
                                    const token = await auth.getToken();
                                    if (!token) throw new Error('Your sign-in session expired. Sign in again.');
                                    const response = await fetch(`/api/matches/${m.id}/respond-to-result`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                      body: JSON.stringify({ decision: 'reject' }),
                                    });
                                    const data = await response.json();
                                    if (!response.ok) throw new Error(data.error || 'Could not reject this score.');
                                    onDatabaseUpdate?.(data as LeagueDatabase);
                                  } catch (error) {
                                    setScoreFeedback(error instanceof Error ? error.message : 'Could not reject this score.');
                                  } finally {
                                    setScoreBusyMatchId('');
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 px-3 py-1.5 text-xs font-semibold text-rose-200 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" /> Reject score
                              </button>
                            </div>
                          )}
                        {!auth.isSignedIn && (
                          <SignInButton mode="modal">
                            <button type="button" className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10">
                              Sign in to respond
                            </button>
                          </SignInButton>
                        )}
                      </div>
                    )}
                    {m.status === 'Scheduled' && !matchCancelled && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs text-amber-300">
                          {hypeByMatch[m.id]?.matchOfNight || m.matchOfNight
                            ? '🏆 Match of the Night'
                            : `${hypeCount}/${MATCH_OF_NIGHT_HYPE_THRESHOLD} sideline hype taps`}
                        </div>
                        <div
                          className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"
                          aria-label={`${hypeCount} of ${MATCH_OF_NIGHT_HYPE_THRESHOLD} hype taps`}
                        >
                          <div
                            className="h-full rounded-full bg-amber-400 transition-[width]"
                            style={{ width: `${hypeProgress}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            setHypeFeedback('');
                            try {
                              const response = await fetch(`/api/matches/${m.id}/hype`, { method: 'POST' });
                              const data = await response.json();
                              if (!response.ok) throw new Error(data.error || 'Could not send hype.');
                              onDatabaseUpdate?.(data);
                            } catch (error) {
                              setHypeFeedback(error instanceof Error ? error.message : 'Could not send hype.');
                            }
                          }}
                          className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
                        >
                          Hype the match!
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'bracket' && !isOneDayEvent && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {league.knockoutTeamCount ?? 4}-Team Knockout Bracket
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {league.competitionStructure === 'league-and-knockout'
                  ? `Top ${league.knockoutTeamCount ?? 4} teams by league-phase standings qualify.`
                  : 'Teams are seeded into a single-elimination bracket.'}
                {' '}Knockout results must have a winner; enter the shootout-adjusted score if level after play.
              </p>
            </div>
            <div className="text-xs font-semibold text-amber-300">
              Prize Pool: {prizeInfo.headlinePrize}
            </div>
          </div>

          {bracketMatches.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#090D12] p-5 text-sm text-slate-300">
              {(league.competitionStructure ?? (league.leagueType === 'Tournament' ? 'knockout-only' : 'league-only')) === 'league-only'
                ? 'This competition is configured without a knockout phase.'
                : <>The knockout bracket has not been generated yet. {(league.competitionStructure ?? (league.leagueType === 'Tournament' ? 'knockout-only' : 'league-only')) === 'league-and-knockout'
                  ? 'Finish and finalize every league-phase fixture first.'
                  : 'An administrator can generate it once enough teams are confirmed.'}</>}
            </div>
          ) : (
            <div className="space-y-6">
              {Array.from(new Set(bracketMatches.map((match) => match.week)))
                .sort((a, b) => a - b)
                .map((week) => {
                const roundMatches = bracketMatches.filter((match) => match.week === week);
                const stage = roundMatches[0]?.stage;
                const titleByStage: Record<string, string> = {
                  Preliminary: 'Preliminary Round',
                  RoundOf128: 'Round of 128',
                  RoundOf64: 'Round of 64',
                  RoundOf32: 'Round of 32',
                  RoundOf16: 'Round of 16',
                  Quarterfinal: 'Quarter-finals',
                  Semifinal: 'Semi-finals',
                  Final: 'Championship Final',
                };
                const title = stage ? titleByStage[stage] || `Round ${week}` : `Round ${week}`;
                return (
                  <section key={week} className="space-y-3">
                    <h3 className="font-display text-lg font-bold text-amber-300">
                      {title}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                      {roundMatches.map((match) => (
                        <div
                          key={match.id}
                          className={`rounded-xl border p-4 space-y-2 ${
                            match.stage === 'Final'
                              ? 'border-amber-400/35 bg-amber-400/5'
                              : 'border-white/10 bg-[#090D12]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                            <span>{match.bracketSlot} · {match.fieldNumber}</span>
                            <span>Week {match.week}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {match.scheduledDate} · {match.scheduledTime}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-sm font-semibold text-white">
                            <span className="truncate">{match.homeTeamName}</span>
                            <span className="font-mono-num">{match.status === 'Final' ? match.homeScore : '—'}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-sm font-semibold text-white">
                            <span className="truncate">{match.awayTeamName}</span>
                            <span className="font-mono-num">{match.status === 'Final' ? match.awayScore : '—'}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

    </div>
  );
};
