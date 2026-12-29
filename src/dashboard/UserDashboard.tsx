import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  CircleDollarSign,
  ClipboardCheck,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { notifyToast } from '../utils/toastNotifications.ts';
import type { HostSport, LeagueDatabase, Match, Player, PlayerPosition } from '../types.ts';
import { TeamRegistrationInvites } from '../components/TeamRegistrationInvites.tsx';

interface UserDashboardProps {
  db: LeagueDatabase;
  selectedLeagueId: string;
  selectedTeamId: string;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onOpenSchedule: (leagueId?: string) => void;
  onSelectLeague: (leagueId: string) => void;
  onOpenCommunity: (
    section: 'my-leagues' | 'scout' | 'rosters' | 'subs' | 'chat' | 'messages' | 'rides' | 'ticker'
  ) => void;
  onOpenTeam: (
    teamId: string,
    tab?: 'locker' | 'rides' | 'roster'
  ) => void;
  onOpenMarket: (
    tab: 'board' | 'requests' | 'subs' | 'deals' | 'roster',
    leagueId?: string,
    playerId?: string
  ) => void;
  onBrowsePrograms: () => void;
}

interface ProfileDraft {
  name: string;
  position: PlayerPosition;
  availableToSub: boolean;
}

interface ProfileFeedback {
  playerId: string;
  message: string;
  isError: boolean;
}

const money = new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
  maximumFractionDigits: 2,
});

function formatMatchDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium' }).format(parsed);
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  db,
  selectedLeagueId,
  selectedTeamId,
  onDatabaseUpdate,
  onOpenSchedule,
  onSelectLeague,
  onOpenCommunity,
  onOpenTeam,
  onOpenMarket,
  onBrowsePrograms,
}) => {
  const auth = useAppAuth();
  const [selectedSport, setSelectedSport] = useState<HostSport | 'all'>('all');
  const [profileDrafts, setProfileDrafts] = useState<Record<string, ProfileDraft>>({});
  const setProfileFeedback = (feedback: ProfileFeedback | null) => {
    if (feedback) notifyToast(feedback.message, feedback.isError ? 'error' : 'success');
  };
  const [savingPlayerId, setSavingPlayerId] = useState('');
  const [payingPlayerId, setPayingPlayerId] = useState('');
  const [partnerPaymentLinks, setPartnerPaymentLinks] = useState<Record<string, string>>({});
  const setPaymentFeedback = (feedback: { playerId: string; message: string } | null) => {
    if (feedback) notifyToast(feedback.message, feedback.message.includes('already complete') ? 'info' : 'error');
  };
  const [payingBalanceTeamId, setPayingBalanceTeamId] = useState('');
  const setBalancePaymentFeedback = (feedback: { teamId: string; message: string } | null) => {
    if (feedback) notifyToast(feedback.message, feedback.message.includes('already paid') ? 'info' : 'error');
  };
  const { players, teams, leagues, upcomingMatches, recentResults, waitlistEntries } = useMemo(() => {
    const email = auth.email?.trim().toLowerCase();
    const matchingPlayers = db.players.filter(
      (player) =>
        (
          player.email.trim().toLowerCase() === email ||
          player.onCallPartner?.partnerEmail.trim().toLowerCase() === email
        ) &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
    );
    const captainTeams = db.teams.filter(
      (team) =>
        team.captainAccountId === auth.userId &&
        !team.registrationUnavailable
    );
    const hostLeagues = db.leagues.filter(
      (league) =>
        auth.isHostAdmin &&
        league.ownerUserId === auth.userId
    );
    const hostLeagueIds = new Set(hostLeagues.map((league) => league.id));
    const hostedTeams = db.teams.filter(
      (team) =>
        hostLeagueIds.has(team.leagueId) &&
        !team.registrationUnavailable &&
        !team.registrationCancelledAt
    );
    const playerIds = new Set([
      ...matchingPlayers.map((player) => player.id),
      ...captainTeams.map((team) => team.captainId),
    ]);
    const linkedPlayers = db.players.filter((player) => playerIds.has(player.id));
    const teamIds = new Set([
      ...linkedPlayers.map((player) => player.teamId),
      ...captainTeams.map((team) => team.id),
      ...hostedTeams.map((team) => team.id),
    ]);
    const linkedTeams = db.teams.filter((team) => teamIds.has(team.id));
    const leagueIds = new Set([
      ...linkedPlayers.map((player) => player.leagueId),
      ...linkedTeams.map((team) => team.leagueId),
      ...hostLeagues.map((league) => league.id),
    ]);
    const linkedLeagues = db.leagues.filter((league) => leagueIds.has(league.id));
    const linkedMatches = db.matches.filter((match) => {
      if (!teamIds.has(match.homeTeamId) && !teamIds.has(match.awayTeamId)) return false;
      const matchSport = db.leagues.find((league) => league.id === match.leagueId)?.sport || 'soccer';
      if (selectedSport !== 'all' && matchSport !== selectedSport) return false;
      if (
        selectedSport !== 'all' &&
        selectedTeamId &&
        teamIds.has(selectedTeamId) &&
        match.homeTeamId !== selectedTeamId &&
        match.awayTeamId !== selectedTeamId
      ) {
        return false;
      }
      const rotationPlayer = linkedPlayers.find(
        (player) =>
          player.onCallPartner &&
          (player.teamId === match.homeTeamId || player.teamId === match.awayTeamId)
      );
      if (!rotationPlayer?.onCallPartner || !email) return true;
      const role =
        rotationPlayer.email.trim().toLowerCase() === email
          ? 'primary'
          : rotationPlayer.onCallPartner.partnerEmail.trim().toLowerCase() === email
            ? 'partner'
            : undefined;
      return (
        !role ||
        rotationPlayer.onCallPartner.matchAssignments?.[match.id] === role ||
        rotationPlayer.onCallPartner.matchAssignments?.[match.id] === 'both'
      );
    });
    const scheduled = linkedMatches
      .filter((match) => match.status === 'Scheduled')
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
      .slice(0, 5);
    const results = linkedMatches
      .filter((match) => match.status === 'Final')
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate))
      .slice(0, 5);

    return {
      players: linkedPlayers,
      teams: linkedTeams,
      leagues: linkedLeagues,
      upcomingMatches: scheduled,
      recentResults: results,
      waitlistEntries: db.waitlist.filter(
        (entry) =>
          email &&
          entry.email.trim().toLowerCase() === email &&
          (!selectedLeagueId || entry.leagueId === selectedLeagueId)
      ),
    };
  }, [auth.email, auth.isHostAdmin, auth.userId, db, selectedLeagueId, selectedSport, selectedTeamId]);

  const gamesPlayed = players.reduce((total, player) => total + (player.gamesPlayed || 0), 0);
  const goals = players.reduce((total, player) => total + (player.goals || 0), 0);
  const registrationPaid = players.reduce(
    (total, player) => total + (player.registrationPaidAmount || 0),
    0
  );
  const pendingRegistrations = players.filter(
    (player) => player.registrationStatus !== 'Complete' || !player.waiverSigned
  ).length;
  const activeLeague =
    leagues.find((league) => league.id === selectedLeagueId) || leagues[0];
  const activeLeagueId = activeLeague?.id || selectedLeagueId;
  useEffect(() => {
    if (activeLeague && activeLeague.id !== selectedLeagueId) {
      onSelectLeague(activeLeague.id);
    }
  }, [activeLeague?.id, onSelectLeague, selectedLeagueId]);
  const availableSports = Array.from(
    new Set(leagues.map((league) => league.sport || 'soccer'))
  ) as HostSport[];
  useEffect(() => {
    if (activeLeague) setSelectedSport(activeLeague.sport || 'soccer');
  }, [activeLeague?.id, activeLeague?.sport]);
  const scheduleLeagueId =
    upcomingMatches[0]?.leagueId ||
    recentResults[0]?.leagueId ||
    leagues.find(
      (league) =>
        selectedSport === 'all'
          ? league.id === activeLeagueId
          : (league.sport || 'soccer') === selectedSport
    )?.id ||
    activeLeagueId;
  const selectSport = (sport: HostSport | 'all') => {
    setSelectedSport(sport);
    if (sport === 'all') return;
    const sportLeague = leagues.find((league) => (league.sport || 'soccer') === sport);
    if (sportLeague && sportLeague.id !== selectedLeagueId) onSelectLeague(sportLeague.id);
  };
  const activeLeagueTeams = teams.filter((team) => team.leagueId === activeLeagueId);
  const activeTeam =
    activeLeagueTeams.find((team) => team.id === selectedTeamId) ||
    activeLeagueTeams[0];
  const activeTeamRoster = activeTeam
    ? db.players.filter(
        (player) =>
          player.teamId === activeTeam.id &&
          !player.registrationCancelledAt &&
          !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
      )
    : [];
  const normalizedAccountEmail = auth.email?.trim().toLowerCase();
  const activePlayer =
    activeTeamRoster.find(
      (player) => player.email.trim().toLowerCase() === normalizedAccountEmail
    ) ||
    activeTeamRoster.find(
      (player) =>
        player.onCallPartner?.partnerEmail.trim().toLowerCase() === normalizedAccountEmail
    );
  const primaryPlayer =
    activePlayer ||
    players.find(
      (player) =>
        player.leagueId === activeLeagueId &&
        player.email.trim().toLowerCase() === normalizedAccountEmail
    );
  const activeOnCallRole =
    activePlayer?.onCallPartner && normalizedAccountEmail
      ? activePlayer.email.trim().toLowerCase() === normalizedAccountEmail
        ? 'primary'
        : 'partner'
      : undefined;
  const activeTeamMatches = activeTeam
    ? db.matches
        .filter(
          (match) =>
            match.leagueId === activeLeagueId &&
            match.status === 'Scheduled' &&
            match.scheduleAlertStatus !== 'Cancelled' &&
            (match.homeTeamId === activeTeam.id || match.awayTeamId === activeTeam.id) &&
            (!activeOnCallRole ||
              activePlayer?.onCallPartner?.matchAssignments?.[match.id] === activeOnCallRole ||
              activePlayer?.onCallPartner?.matchAssignments?.[match.id] === 'both')
        )
        .sort((a, b) =>
          `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(
            `${b.scheduledDate} ${b.scheduledTime}`
          )
        )
    : [];
  const nextGame = activeTeamMatches[0];
  const activeRosterHeadcount = activeTeamRoster.reduce(
    (count, player) => count + (player.onCallPartner ? 2 : 1),
    0
  );
  const ownedPlayerIds = new Set(
    players
      .filter(
        (player) =>
          player.email.trim().toLowerCase() === auth.email?.trim().toLowerCase() ||
          player.onCallPartner?.partnerEmail.trim().toLowerCase() ===
            auth.email?.trim().toLowerCase()
      )
      .map((player) => player.id)
  );

  const handleRegistrationPayment = async (player: Player) => {
    const team = teams.find((entry) => entry.id === player.teamId);
    if (!team) {
      setPaymentFeedback({ playerId: player.id, message: 'Team details are unavailable.' });
      return;
    }
    setPayingPlayerId(player.id);
    setPaymentFeedback(null);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const endpoint = player.isFreeAgent
        ? `/api/players/${encodeURIComponent(player.id)}/complete-payment`
        : player.isCaptain
          ? `/api/teams/${encodeURIComponent(team.id)}/captain-payment-setup`
          : '';
      if (!endpoint) throw new Error('This registration must be paid through its team invitation.');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not start secure registration payment.');
      if (typeof data.checkoutUrl === 'string') {
        window.location.assign(data.checkoutUrl);
        return;
      }
      if (typeof data.partnerCheckoutUrl === 'string') {
        setPartnerPaymentLinks((current) => ({
          ...current,
          [player.id]: data.partnerCheckoutUrl,
        }));
        notifyToast(
          'Your partner’s secure payment link is ready. Copy it from your registration card.',
          'success'
        );
        return;
      }
      if (data.complete) {
        setPaymentFeedback({
          playerId: player.id,
          message: 'Payment is already complete. Refresh your account to see the updated status.',
        });
      }
    } catch (error) {
      setPaymentFeedback({
        playerId: player.id,
        message: error instanceof Error ? error.message : 'Could not start secure registration payment.',
      });
    } finally {
      setPayingPlayerId('');
    }
  };

  const handleTeamBalancePayment = async (teamId: string) => {
    setPayingBalanceTeamId(teamId);
    setBalancePaymentFeedback(null);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const response = await fetch(`/api/teams/${encodeURIComponent(teamId)}/balance-checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not start secure balance payment.');
      if (typeof data.checkoutUrl === 'string') {
        window.location.assign(data.checkoutUrl);
        return;
      }
      if (data.complete) {
        setBalancePaymentFeedback({ teamId, message: 'The team balance is already paid.' });
        return;
      }
      throw new Error('The payment provider did not return a checkout link.');
    } catch (error) {
      setBalancePaymentFeedback({
        teamId,
        message: error instanceof Error ? error.message : 'Could not start secure balance payment.',
      });
    } finally {
      setPayingBalanceTeamId('');
    }
  };

  const handleProfileSave = async (
    event: React.FormEvent<HTMLFormElement>,
    player: Player
  ) => {
    event.preventDefault();
    const draft = profileDrafts[player.id] || {
      name: player.name,
      position: player.position,
      availableToSub: Boolean(player.availableToSub),
    };
    setSavingPlayerId(player.id);
    setProfileFeedback(null);
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const response = await fetch(`/api/account/players/${encodeURIComponent(player.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(draft),
      });
      const result = (await response.json()) as { player?: Player; error?: string };
      if (!response.ok || !result.player) {
        throw new Error(result.error || 'Could not save your player profile.');
      }
      const updatedPlayer = result.player;
      onDatabaseUpdate({
        ...db,
        players: db.players.map((entry) =>
          entry.id === player.id ? updatedPlayer : entry
        ),
      });
      setProfileDrafts((current) => ({ ...current, [player.id]: {
        name: updatedPlayer.name,
        position: updatedPlayer.position,
        availableToSub: Boolean(updatedPlayer.availableToSub),
      } }));
      setProfileFeedback({ playerId: player.id, message: 'Profile updated.', isError: false });
    } catch (error) {
      setProfileFeedback({
        playerId: player.id,
        message: error instanceof Error ? error.message : 'Could not save your player profile.',
        isError: true,
      });
    } finally {
      setSavingPlayerId('');
    }
  };

  const matchSideLabel = (match: Match): string => {
    const myTeam = teams.find(
      (team) => team.id === match.homeTeamId || team.id === match.awayTeamId
    );
    return myTeam?.id === match.homeTeamId ? 'vs' : '@';
  };

  const renderMatch = (match: Match, isResult: boolean) => {
    const myTeam = teams.find(
      (team) => team.id === match.homeTeamId || team.id === match.awayTeamId
    );
    const opponent =
      myTeam?.id === match.homeTeamId ? match.awayTeamName : match.homeTeamName;
    return (
      <li key={match.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">
            {myTeam?.name || 'Your team'} {matchSideLabel(match)} {opponent}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {formatMatchDate(match.scheduledDate)} · {match.scheduledTime} · {match.fieldNumber}
          </div>
          {match.scheduleAlertStatus && (
            <div className="mt-1 text-xs text-rose-300">
              {match.scheduleAlertStatus === 'Cancelled' ? 'Match cancelled' : 'Match rescheduled'}
              {match.scheduleAlertMessage ? `: ${match.scheduleAlertMessage}` : ''}
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          {isResult ? (
            <span className="rounded-lg bg-white/5 px-3 py-1.5 font-mono text-sm font-bold text-white">
              {match.homeScore} - {match.awayScore}
            </span>
          ) : match.scheduleAlertStatus === 'Cancelled' ? (
            <span className="rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300">
              Cancelled
            </span>
          ) : (
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              Week {match.week}
            </span>
          )}
          {myTeam && (
            <button
              type="button"
              onClick={() => onOpenTeam(myTeam.id)}
              className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
            >
              Team
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 py-8 pb-24 sm:px-6 lg:py-10">
      <header className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-400">
            {auth.isHostAdmin ? 'League workspace' : 'Player account'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-white sm:text-4xl">Overview</h1>
          <p className="mt-2 text-sm text-slate-400">{auth.email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onBrowsePrograms}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Browse programs <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
          {activeTeam && (
            <button
              type="button"
              onClick={() => onOpenTeam(activeTeam.id)}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/5"
            >
              <Users className="h-4 w-4" aria-hidden="true" /> Team space
            </button>
          )}
        </div>
      </header>

      {activeLeague ? (
        <section
          aria-label="Active league overview"
          className="space-y-4 rounded-2xl border border-emerald-400/20 bg-[#111821] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                Active league snapshot
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-white">{activeLeague.name}</h2>
              <p className="mt-1 text-xs text-slate-400">
                {activeLeague.sport || 'soccer'} · {activeLeague.format} · {activeLeague.division} · {activeLeague.city}
              </p>
            </div>
            {activeTeam && (
              <span className="rounded-full border border-white/10 bg-[#090D12] px-3 py-1.5 text-xs font-semibold text-slate-300">
                {activeTeam.name}
              </span>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <article className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Your team</p>
              <p className="mt-1 font-semibold text-white">{activeTeam?.name || 'No team assigned yet'}</p>
              <p className="mt-1 text-xs text-slate-300">
                {activePlayer
                  ? `Player registration: ${activePlayer.registrationStatus || 'Pending Payment'}`
                  : activeTeam
                    ? `Team status: ${activeTeam.isConfirmed ? 'Confirmed' : 'Pending confirmation'}`
                    : 'Your league membership is not linked to an active team.'}
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Roster</p>
              <p className="mt-1 font-display text-2xl font-bold text-white">
                {activeRosterHeadcount}
                {activeTeam ? ` / ${activeTeam.rosterLimit}` : ''}
              </p>
              <p className="mt-1 text-xs text-slate-400">Active player spots, including both on-call partners.</p>
            </article>
            <article className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Next game</p>
              {nextGame ? (
                <>
                  <p className="mt-1 font-semibold text-white">
                    vs {nextGame.homeTeamId === activeTeam?.id ? nextGame.awayTeamName : nextGame.homeTeamName}
                  </p>
                  <p className="mt-1 text-xs text-slate-300">
                    {formatMatchDate(nextGame.scheduledDate)} · {nextGame.scheduledTime} · Week {nextGame.week}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-400">No upcoming game is scheduled.</p>
              )}
            </article>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={() => onOpenSchedule(activeLeagueId)}
              className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              Open Hub
            </button>
            <button
              type="button"
              onClick={() => onOpenMarket('board', activeLeague.id, activePlayer?.id)}
              className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
            >
              Open Market
            </button>
            {activeTeam && (
              <button
                type="button"
                onClick={() => onOpenTeam(activeTeam.id)}
                className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
              >
                Open Clubhouse
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenCommunity('chat')}
              className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
            >
              Open Community
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-300">
          <p className="font-semibold text-white">No active league selected</p>
          <p className="mt-1 text-xs text-slate-400">
            Browse public events to register, or choose one of your joined leagues from the top bar.
          </p>
        </section>
      )}

      <TeamRegistrationInvites
        onDatabaseUpdate={onDatabaseUpdate}
        rulesSummary={db.brand.rulesSummary}
        waiverDocumentUrl={db.brand.waiverDocumentUrl}
        waiverDocumentName={db.brand.waiverDocumentName}
      />

      <section aria-label="Player summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Teams', value: teams.length, icon: <Users className="h-4 w-4" /> },
          { label: 'Games played', value: gamesPlayed, icon: <CalendarDays className="h-4 w-4" /> },
          { label: 'Goals', value: goals, icon: <Target className="h-4 w-4" /> },
          {
            label: 'Registration paid',
            value: money.format(registrationPaid),
            icon: <CircleDollarSign className="h-4 w-4" />,
          },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-white/10 bg-[#111821] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
              <span className="text-emerald-400">{stat.icon}</span>
              {stat.label}
            </div>
            <div className="mt-2 font-display text-2xl font-bold text-white">{stat.value}</div>
          </div>
        ))}
      </section>

      <section aria-labelledby="account-operations-title" className="space-y-4">
        <div>
          <h2 id="account-operations-title" className="font-display text-xl font-bold text-white">
            Your league activity
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Access your leagues, player tools, fixtures, and player-market tools.
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
            <button
              type="button"
              onClick={() => onOpenSchedule(scheduleLeagueId)}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <CalendarDays className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">Fixtures & schedule</span>
                <span className="mt-1 block text-xs text-slate-400">View upcoming games and results</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenMarket('requests', primaryPlayer?.leagueId, primaryPlayer?.id)
              }
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <ArrowLeftRight className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">Transfers & requests</span>
                <span className="mt-1 block text-xs text-slate-400">Manage player moves and proposals</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCommunity('my-leagues')}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <Users className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">My Leagues</span>
                <span className="mt-1 block text-xs text-slate-400">Open a league you play in or host</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCommunity('scout')}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <Target className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">Scout Your League</span>
                <span className="mt-1 block text-xs text-slate-400">Follow public leagues and updates</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCommunity('rosters')}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <Users className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">Open Roster Spots</span>
                <span className="mt-1 block text-xs text-slate-400">Find available player positions</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCommunity('subs')}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 text-left hover:border-emerald-500/30 hover:bg-white/5"
            >
              <Users className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                <span className="block text-sm font-semibold text-white">Substitute requests</span>
                <span className="mt-1 block text-xs text-slate-400">Browse and manage sub requests</span>
              </span>
            </button>
          </div>

          <div className="space-y-3">
            {teams.length === 0 ? (
              <div className="flex h-full min-h-40 flex-col justify-center rounded-xl border border-white/10 bg-[#111821] p-5">
                <p className="text-sm font-semibold text-white">No team spaces linked yet</p>
                <p className="mt-1 text-xs text-slate-400">
                  Register for a program to unlock team chat, match RSVP, rides, and team payment tools.
                </p>
              </div>
            ) : (
              teams.map((team) => {
                const due = Math.max(0, Math.round((team.totalFee - team.amountPaid) * 100) / 100);
                const league = leagues.find((entry) => entry.id === team.leagueId);
                const isCaptain =
                  team.captainAccountId === auth.userId ||
                  ownedPlayerIds.has(team.captainId) ||
                  db.players.some(
                    (player) => player.teamId === team.id && player.isCaptain && ownedPlayerIds.has(player.id)
                  );
                return (
                  <article key={team.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <h3 className="truncate text-sm font-semibold text-white">{team.name}</h3>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenTeam(team.id, 'locker')}
                        className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                      >
                        Team space & RSVP
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTeam(team.id, 'roster')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                      >
                        <CircleDollarSign className="h-3.5 w-3.5" aria-hidden="true" /> Team fees & roster
                      </button>
                    </div>
                    {isCaptain && due > 0 && (
                      <div className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-amber-100">
                              Team balance: {money.format(due)}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {league?.teamBalanceDueDate
                                ? `Automatically collected on ${league.teamBalanceDueDate}; pay early any time.`
                                : 'Pay securely now; your league administrator has not set an automatic collection date.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleTeamBalancePayment(team.id)}
                            disabled={payingBalanceTeamId === team.id || !auth.isSignedIn || !auth.emailVerified}
                            className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {payingBalanceTeamId === team.id ? 'Opening checkout...' : 'Pay balance'}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="account-registrations-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="account-registrations-title" className="font-display text-xl font-bold text-white">
              Your registrations
            </h2>
            <p className="mt-1 text-sm text-slate-400">Teams and player profiles linked to your account.</p>
          </div>
          {pendingRegistrations > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {pendingRegistrations} profile{pendingRegistrations === 1 ? '' : 's'} need attention
            </span>
          )}
        </div>

        {players.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 text-sm text-slate-400">
            No player registrations are linked to this account yet. Register with this email address to see your teams, fixtures, and player stats here.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {players.map((player: Player) => {
              const team = teams.find((entry) => entry.id === player.teamId);
              const league = leagues.find((entry) => entry.id === player.leagueId);
              const registrationComplete = player.registrationStatus === 'Complete';
              const profileDraft = profileDrafts[player.id] || {
                name: player.name,
                position: player.position,
                availableToSub: Boolean(player.availableToSub),
              };
              return (
                <article key={player.id} className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg font-bold text-white">{player.name}</h3>
                      <p className="mt-1 truncate text-sm text-slate-400">
                        {team?.name || 'Team not linked'} · {league?.name || 'League details unavailable'}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      registrationComplete && player.waiverSigned
                        ? 'bg-emerald-500/10 text-emerald-300'
                        : 'bg-amber-400/10 text-amber-200'
                    }`}>
                      {registrationComplete && player.waiverSigned ? 'Complete' : 'Action needed'}
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#090D12] p-3">
                      <span className="block text-slate-500">Position · Jersey</span>
                      <span className="mt-1 block font-semibold text-white">
                        {player.position}{player.jerseyNumber ? ` · #${player.jerseyNumber}` : ''}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#090D12] p-3">
                      <span className="block text-slate-500">Waiver</span>
                      <span className={`mt-1 block font-semibold ${player.waiverSigned ? 'text-emerald-300' : 'text-amber-200'}`}>
                        {player.waiverSigned ? 'Signed' : 'Pending'}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#090D12] p-3">
                      <span className="block text-slate-500">Games · Goals · Assists</span>
                      <span className="mt-1 block font-semibold text-white">
                        {player.gamesPlayed} · {player.goals} · {player.assists}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#090D12] p-3">
                      <span className="block text-slate-500">Amount paid</span>
                      <span className="mt-1 block font-semibold text-white">
                        {money.format(player.registrationPaidAmount || 0)}
                      </span>
                    </div>
                  </div>
                  {ownedPlayerIds.has(player.id) &&
                    player.registrationStatus !== 'Complete' &&
                    player.waiverSigned &&
                    (player.isFreeAgent || player.isCaptain) && (
                      <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3">
                        <p className="text-xs text-amber-100">
                          Registration payment is pending. You are accepted only after Stripe confirms payment.
                        </p>
                        <button
                          type="button"
                          disabled={payingPlayerId === player.id}
                          onClick={() => void handleRegistrationPayment(player)}
                          className="mt-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {payingPlayerId === player.id ? 'Opening Stripe...' : 'Continue to Secure Payment'}
                        </button>
                      </div>
                    )}
                  {partnerPaymentLinks[player.id] && (
                    <div className="mt-4 rounded-lg border border-emerald-400/25 bg-emerald-500/5 p-3">
                      <p className="text-xs font-semibold text-white">Partner payment link</p>
                      <input
                        readOnly
                        value={partnerPaymentLinks[player.id]}
                        aria-label="On-call partner Stripe payment link"
                        className="mt-2 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs font-mono text-slate-200"
                      />
                    </div>
                  )}
                  {team && (
                    <button
                      type="button"
                      onClick={() => onOpenTeam(team.id)}
                      className="mt-4 text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                    >
                      Open team space <ArrowRight className="ml-1 inline h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {ownedPlayerIds.has(player.id) && (
                    <form
                      onSubmit={(event) => void handleProfileSave(event, player)}
                      className="mt-5 space-y-3 border-t border-white/10 pt-4"
                    >
                      <div>
                        <h4 className="text-sm font-semibold text-white">Edit player profile</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Update your display name, position, and substitute availability.
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-medium text-slate-300">
                          Player name
                          <input
                            required
                            maxLength={80}
                            value={profileDraft.name}
                            onChange={(event) =>
                              setProfileDrafts((current) => ({
                                ...current,
                                [player.id]: { ...profileDraft, name: event.target.value },
                              }))
                            }
                            className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-300">
                          Position
                          <select
                            value={profileDraft.position}
                            onChange={(event) =>
                              setProfileDrafts((current) => ({
                                ...current,
                                [player.id]: {
                                  ...profileDraft,
                                  position: event.target.value as PlayerPosition,
                                },
                              }))
                            }
                            className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                          >
                            {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                              <option key={position} value={position}>{position}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={profileDraft.availableToSub}
                          onChange={(event) =>
                            setProfileDrafts((current) => ({
                              ...current,
                              [player.id]: {
                                ...profileDraft,
                                availableToSub: event.target.checked,
                              },
                            }))
                          }
                          className="h-4 w-4 accent-emerald-400"
                        />
                        Available to play as a substitute
                      </label>
                      <button
                        type="submit"
                        disabled={savingPlayerId === player.id}
                        className="min-h-9 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-50"
                      >
                        {savingPlayerId === player.id ? 'Saving…' : 'Save profile'}
                      </button>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Sport schedule filter" className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white">Your schedule</h2>
          <p className="mt-1 text-sm text-slate-400">
            Filter by sport; each sport view follows your selected team.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter schedule by sport">
          {([
            { id: 'all', label: 'All sports' },
            ...availableSports.map((sport) => ({
              id: sport,
              label: sport.charAt(0).toUpperCase() + sport.slice(1),
            })),
          ] as const).map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={selectedSport === option.id}
              onClick={() => selectSport(option.id)}
              className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                selectedSport === option.id
                  ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                  : 'border-white/15 bg-[#111821] text-slate-300 hover:border-emerald-400/50 hover:text-white'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Upcoming matches</h2>
              <p className="mt-1 text-sm text-slate-400">Your next scheduled fixtures.</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSchedule(scheduleLeagueId)}
              className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
            >
              Full schedule
            </button>
          </div>
          {upcomingMatches.length ? (
            <ul className="space-y-2">{upcomingMatches.map((match) => renderMatch(match, false))}</ul>
          ) : (
            <p className="rounded-xl border border-white/10 bg-[#111821] p-4 text-sm text-slate-400">
              No upcoming {selectedSport === 'all' ? '' : `${selectedSport} `}fixtures are scheduled for your linked teams.
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Recent results</h2>
            <p className="mt-1 text-sm text-slate-400">Scores and match activity from your teams.</p>
          </div>
          {recentResults.length ? (
            <ul className="space-y-2">{recentResults.map((match) => renderMatch(match, true))}</ul>
          ) : (
            <p className="rounded-xl border border-white/10 bg-[#111821] p-4 text-sm text-slate-400">
              No completed matches are linked to your account yet.
            </p>
          )}
        </div>
      </section>

      {waitlistEntries.length > 0 && (
        <section aria-labelledby="account-waitlist-title" className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <h2 id="account-waitlist-title" className="font-display text-lg font-bold text-white">
            Waitlist entries
          </h2>
          <ul className="mt-3 space-y-2">
            {waitlistEntries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-2 text-sm">
                <span className="text-slate-200">{db.leagues.find((league) => league.id === entry.leagueId)?.name || 'League details unavailable'}</span>
                <span className="text-slate-400">{entry.entryType} · Submitted {formatMatchDate(entry.createdAt.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
        Account email verified
      </div>
    </div>
  );
};
