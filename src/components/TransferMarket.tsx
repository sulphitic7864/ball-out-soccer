import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Clock,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  UserCheck,
  Users,
  Lock,
  UserPlus,
} from 'lucide-react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import type {
  LeagueDatabase,
  MarketMode,
  Player,
  PlayerPosition,
  TransferOrLoanRequest,
} from '../types.ts';
import {
  checkPlayerMarketCooldown,
  checkTeamLifelineCooldown,
  computeStandings,
  evaluateTeamRosterAddition,
} from '../utils/leagueHelpers.ts';
import { LeagueNewsBoard } from './LeagueNewsBoard.tsx';

interface TransferMarketProps {
  db: LeagueDatabase;
  selectedLeagueId: string;
  onSelectLeague: (id: string) => void;
  initialSubTab?: 'board' | 'requests' | 'subs' | 'deals' | 'roster';
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onRegisterForLeague: (leagueId: string) => void;
  onBrowseLeagues: () => void;
}

export const TransferMarket: React.FC<TransferMarketProps> = ({
  db,
  selectedLeagueId,
  onSelectLeague,
  initialSubTab = 'board',
  onDatabaseUpdate,
  onRegisterForLeague,
  onBrowseLeagues,
}) => {
  const auth = useAppAuth();
  const [marketTab, setMarketTab] = useState<
    'board' | 'requests' | 'subs' | 'deals' | 'roster' | 'news'
  >(initialSubTab === 'subs' || initialSubTab === 'roster' ? 'board' : initialSubTab);
  const [showListForm, setShowListForm] = useState(false);
  const [listMode, setListMode] = useState<MarketMode>('Both');
  const [listPos, setListPos] = useState<PlayerPosition>('MID');
  const [listNotes, setListNotes] = useState('');
  const [teamNeedPosition, setTeamNeedPosition] = useState<PlayerPosition>('FWD');
  const [replacementOpeningId, setReplacementOpeningId] = useState('');
  const [replacementName, setReplacementName] = useState('');
  const [replacementEmail, setReplacementEmail] = useState('');
  const [replacementPosition, setReplacementPosition] = useState<PlayerPosition>('MID');
  const [replacementGender, setReplacementGender] = useState<'Male' | 'Female'>('Male');
  const [replacementDateOfBirth, setReplacementDateOfBirth] = useState('');
  const [replacementWaiverName, setReplacementWaiverName] = useState('');
  const [replacementWaiverRead, setReplacementWaiverRead] = useState(false);

  // Proposal Modal state
  const [proposalKind, setProposalKind] = useState<'swap' | 'loan' | null>(null);
  const [targetTeamId, setTargetTeamId] = useState<string>('');
  const [targetPlayerId, setTargetPlayerId] = useState<string>('');
  const [loanMode, setLoanMode] = useState<'single' | 'rotating'>('single');
  const [rotatingPlayerIds, setRotatingPlayerIds] = useState<string[]>([]);
  const [proposalNote, setProposalNote] = useState('');

  // Sub Request Form state
  const [subMatchId, setSubMatchId] = useState<string>('');
  const [subPosition, setSubPosition] = useState<PlayerPosition | 'ANY'>('ANY');
  const [subFee, setSubFee] = useState<string>('Free / Covered by Team');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const league = db.leagues.find((l) => l.id === selectedLeagueId) || db.leagues[0];
  const latestAdultBirthDate = () => {
    const date = new Date();
    date.setUTCFullYear(date.getUTCFullYear() - 18);
    return date.toISOString().slice(0, 10);
  };
  const leagueTeams = useMemo(
    () => (league ? db.teams.filter((t) => t.leagueId === league.id) : []),
    [league, db.teams]
  );
  const leaguePlayers = useMemo(
    () => (league ? db.players.filter((p) => p.leagueId === league.id) : []),
    [league, db.players]
  );
  const standings = useMemo(
    () => (league ? computeStandings(league.id, db.teams, db.matches) : []),
    [league, db.teams, db.matches]
  );

  const accountEmail = auth.email?.trim().toLowerCase();
  const activePlayer: Player | undefined =
    auth.isSignedIn && auth.emailVerified && accountEmail
      ? leaguePlayers.find((player) => player.email.trim().toLowerCase() === accountEmail)
      : undefined;
  const activeTeam = db.teams.find((t) => t.id === activePlayer?.teamId);
  const activeRank = standings.find((s) => s.teamId === activeTeam?.id)?.rank ?? 99;
  const isStrugglingTeam = activeRank >= 8 && activeRank <= 10;
  const transferDeadline = league
    ? league.transferDeadlineWeek + (isStrugglingTeam ? league.transferExtensionWeeks ?? 1 : 0)
    : 0;
  const transferWindowOpen =
    Boolean(
      league &&
        league.currentWeek >= (league.transferWindowOpenWeek ?? 1) &&
        league.currentWeek <= transferDeadline &&
        !league.rosterLocked &&
        !league.isPlayoffsActive
    );
  const teamLifelineCooldown = activeTeam
    ? checkTeamLifelineCooldown(activeTeam)
    : { unlocked: false, hoursRemaining: 0, label: '' };
  const playerCooldown = activePlayer
    ? checkPlayerMarketCooldown(activePlayer)
    : { unlocked: false, hoursRemaining: 0, label: '' };

  const authenticatedHeaders = async () => {
    const token = await auth.getToken();
    if (!token) {
      auth.openSignIn();
      throw new Error('Sign in with the player account to continue.');
    }
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  };

  const canInitiateMove =
    transferWindowOpen &&
    (Boolean(activePlayer?.isCaptain) || (isStrugglingTeam && teamLifelineCooldown.unlocked));

  const listedPlayers = useMemo(
    () => leaguePlayers.filter((p) => p.marketListing !== null),
    [leaguePlayers]
  );
  const teamListings = useMemo(
    () => leagueTeams.filter((team) => team.teamMarketListing),
    [leagueTeams]
  );
  const rosterOpenings = useMemo(
    () =>
      (db.rosterOpenings || []).filter(
        (opening) =>
          opening.leagueId === league?.id &&
          opening.status === 'Open' &&
          (() => {
            const team = leagueTeams.find((entry) => entry.id === opening.teamId);
            if (!team || !league) return false;
            const roster = leaguePlayers.filter((player) => player.teamId === team.id);
            return evaluateTeamRosterAddition(team, league, roster, opening.gender).allowed;
          })() &&
          db.matches.filter(
            (match) =>
              match.leagueId === opening.leagueId &&
              match.status === 'Scheduled' &&
              (match.stage === 'Regular' || match.stage === 'Group') &&
              (match.homeTeamId === opening.teamId || match.awayTeamId === opening.teamId)
          ).length >= 4
      ),
    [db.rosterOpenings, db.matches, league, leagueTeams, leaguePlayers]
  );

  const leagueTransfers = useMemo(
    () => (league ? db.transfers.filter((t) => t.leagueId === league.id) : []),
    [league, db.transfers]
  );

  const leagueSubs = useMemo(
    () => (league ? db.subRequests.filter((s) => s.leagueId === league.id) : []),
    [league, db.subRequests]
  );

  const leagueDeals = useMemo(
    () => (league ? db.doneDeals.filter((d) => d.leagueId === league.id) : []),
    [league, db.doneDeals]
  );

  if (!league || !activePlayer || !activeTeam) {
    const emptyFeatures = [
      { id: 'board' as const, label: 'Player Transfers', detail: 'Browse team needs and player listings.' },
      { id: 'requests' as const, label: 'Swaps & 4-Game Loans', detail: 'Explore transfer options and eligibility.' },
      { id: 'deals' as const, label: 'Done Deals', detail: 'Review completed player moves.' },
    ];
    return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 pb-24 sm:px-6">
        <header className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">Player Market</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-white">Transfers &amp; Team Needs</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Browse the market even when a league has not started yet. Register for a team or find a team looking for players to get involved.
            </p>
          </div>
          {db.leagues.length > 0 && (
            <label className="text-xs font-semibold text-slate-300">
              League
              <select
                aria-label="Filter Market by League"
                value={league?.id || ''}
                onChange={(event) => onSelectLeague(event.target.value)}
                className="mt-1 block min-h-10 min-w-48 rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
              >
                {db.leagues.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </label>
          )}
        </header>

        <nav className="flex gap-2 overflow-x-auto" aria-label="Transfer Market Sections">
          {emptyFeatures.map((feature) => (
            <button
              key={feature.id}
              type="button"
              aria-pressed={marketTab === feature.id}
              onClick={() => setMarketTab(feature.id)}
              className={`min-h-10 shrink-0 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer ${
                marketTab === feature.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-white/10 bg-[#111821] text-slate-300 hover:text-white'
              }`}
            >
              {feature.label}
            </button>
          ))}
        </nav>

        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
          <div className="space-y-4">
            {marketTab === 'board' && (
              <>
                <div>
                  <h2 className="font-display text-xl font-bold text-white">Teams looking for players</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Team listings are scoped to {league?.name || 'the selected league'}.
                  </p>
                </div>
                {teamListings.length ? teamListings.map((teamListing) => (
                  <article key={teamListing.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-white">{teamListing.name}</h3>
                        <p className="mt-1 text-xs text-slate-300">
                          Needs {teamListing.teamMarketListing?.positionNeeded}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => league && onRegisterForLeague(league.id)}
                        disabled={!league}
                        className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
                      >
                        Register / Join
                      </button>
                    </div>
                  </article>
                )) : (
                  <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-sm text-slate-400">
                    {league ? `No teams in ${league.name} are looking for players right now.` : 'There are no leagues running yet. Browse programs to register when one opens.'}
                  </p>
                )}
              </>
            )}
            {marketTab === 'requests' && (
              <div className="rounded-xl border border-white/10 bg-[#111821] p-6">
                <h2 className="font-display text-xl font-bold text-white">Transfers &amp; 4-Game Loans</h2>
                <p className="mt-2 text-sm text-slate-400">
                  Join or register with a team to propose a transfer. You can also browse teams looking for players before joining.
                </p>
                {teamListings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMarketTab('board')}
                    className="mt-4 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Find a team needing players
                  </button>
                )}
              </div>
            )}
            {marketTab === 'deals' && (
              <div className="space-y-3">
                <h2 className="font-display text-xl font-bold text-white">Completed transfers</h2>
                {leagueDeals.length ? leagueDeals.map((deal) => (
                  <article key={deal.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <p className="text-sm font-semibold text-white">{deal.summary}</p>
                    <p className="mt-1 text-xs text-slate-400">{deal.details}</p>
                  </article>
                )) : (
                  <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-sm text-slate-400">
                    {league ? `No completed moves to show for ${league.name} yet.` : 'Completed moves will appear here once leagues are running.'}
                  </p>
                )}
              </div>
            )}
          </div>

          <aside className="h-fit rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-5">
            <Users className="h-7 w-7 text-emerald-300" aria-hidden="true" />
            <h2 className="mt-3 font-display text-lg font-bold text-white">
              {activePlayer?.isFreeAgent ? 'Find a team' : 'Get started in the market'}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              {league
                ? `Join a team in ${league.name}, or browse teams that have posted player needs.`
                : 'No league is running right now, but you can still browse programs and register when one opens.'}
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {league ? (
                <button
                  type="button"
                  onClick={() => onRegisterForLeague(league.id)}
                  className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  Register for a Team
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onBrowseLeagues}
                  className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  Browse Programs
                </button>
              )}
              <button
                type="button"
                onClick={() => setMarketTab('board')}
                className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                Find Existing Team Needs
              </button>
            </div>
          </aside>
        </section>
      </div>
    );
  }

  const otherTeams = leagueTeams.filter((t) => t.id !== activeTeam.id);

  const myUpcomingMatches = db.matches.filter(
    (m) =>
      m.leagueId === league.id &&
      m.status === 'Scheduled' &&
      (m.stage === 'Regular' || m.stage === 'Group') &&
      (m.homeTeamId === activeTeam.id || m.awayTeamId === activeTeam.id)
  );

  const openSwapProposal = (prefTargetTeamId?: string, prefTargetPlayerId?: string) => {
    const tId = prefTargetTeamId || otherTeams[0]?.id || '';
    const tPlayers = leaguePlayers.filter((p) => p.teamId === tId && !p.activeLoanId);
    setProposalKind('swap');
    setTargetTeamId(tId);
    setTargetPlayerId(prefTargetPlayerId || tPlayers[0]?.id || '');
    setProposalNote('');
    setFeedback(null);
  };

  const moveBlockedReason = () => {
    if (!transferWindowOpen) {
      return `The transfer window is currently closed. It opens in week ${league.transferWindowOpenWeek ?? 1} and closes after week ${transferDeadline}.`;
    }
    if (!activePlayer.isCaptain && !isStrugglingTeam) {
      return 'Only a team captain can initiate moves unless the team qualifies for the 8th–10th place lifeline.';
    }
    if (!activePlayer.isCaptain && !teamLifelineCooldown.unlocked) {
      return `The struggling-team lifeline is on cooldown (${teamLifelineCooldown.label}).`;
    }
    return 'This move is not currently eligible. Check the transfer window and team/player eligibility.';
  };

  const canApproveTransfer = (
    transfer: TransferOrLoanRequest,
    role: string,
    playerId?: string
  ) => {
    if (role === 'admin') return auth.role === 'admin';
    if (!activePlayer) return false;
    if (transfer.kind === 'swap') {
      return (
        (role === 'requestingCaptain' &&
          activePlayer.teamId === transfer.fromTeamId &&
          activePlayer.isCaptain) ||
        (role === 'targetCaptain' &&
          activePlayer.teamId === transfer.toTeamId &&
          activePlayer.isCaptain) ||
        (role === 'offeredPlayer' && activePlayer.id === transfer.offeredPlayerId) ||
        (role === 'requestedPlayer' && activePlayer.id === transfer.requestedPlayerId)
      );
    }
    return (
      (role === 'borrowingCaptain' &&
        activePlayer.teamId === transfer.borrowingTeamId &&
        activePlayer.isCaptain) ||
      (role === 'lendingCaptain' &&
        activePlayer.teamId === transfer.lendingTeamId &&
        activePlayer.isCaptain) ||
      (role === 'player' &&
        playerId === activePlayer.id &&
        transfer.loanPlayerIds?.includes(activePlayer.id) === true)
    );
  };

  const canRejectTransfer = (transfer: TransferOrLoanRequest) => {
    if (auth.role === 'admin') return true;
    if (!activePlayer) return false;
    const teamIds =
      transfer.kind === 'swap'
        ? [transfer.fromTeamId, transfer.toTeamId]
        : [transfer.borrowingTeamId, transfer.lendingTeamId];
    const playerIds =
      transfer.kind === 'swap'
        ? [transfer.offeredPlayerId, transfer.requestedPlayerId]
        : transfer.loanPlayerIds || [];
    return (
      activePlayer.id === transfer.initiatedByPlayerId ||
      playerIds.includes(activePlayer.id) ||
      (activePlayer.isCaptain && teamIds.includes(activePlayer.teamId))
    );
  };

  const requestSwap = (teamId?: string, playerId?: string) => {
    if (!canInitiateMove) {
      setFeedback({ type: 'err', msg: moveBlockedReason() });
      return;
    }
    openSwapProposal(teamId, playerId);
  };

  const requestLoan = (teamId?: string, playerId?: string) => {
    if (!canInitiateMove) {
      setFeedback({ type: 'err', msg: moveBlockedReason() });
      return;
    }
    openLoanProposal(teamId, playerId);
  };

  const openLoanProposal = (prefLendingTeamId?: string, prefLoanPlayerId?: string) => {
    const lId = prefLendingTeamId || otherTeams[0]?.id || '';
    const lPlayers = leaguePlayers.filter(
      (p) => p.teamId === lId && !p.activeLoanId && p.loansUsedThisSeason === 0
    );
    const firstPid = prefLoanPlayerId || lPlayers[0]?.id || '';
    setProposalKind('loan');
    setTargetTeamId(lId);
    setLoanMode('single');
    setTargetPlayerId(firstPid);
    setRotatingPlayerIds(firstPid ? [firstPid] : []);
    setProposalNote('');
    setFeedback(null);
  };

  const handleSelfList = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/players/${activePlayer.id}/market-listing`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
        body: JSON.stringify({
          action: 'list',
          mode: listMode,
          preferredPosition: listPos,
          availabilityNotes: listNotes || 'Available for matches this season.',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not list player');
      onDatabaseUpdate(data);
      setShowListForm(false);
      setFeedback({ type: 'ok', msg: `${activePlayer.name} is now listed on the Market Board.` });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Error listing player' });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlist = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/players/${activePlayer.id}/market-listing`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
        body: JSON.stringify({ action: 'unlist' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not unlist');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: 'Removed from Market Board (3-day cooldown reset).' });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const handleTeamListing = async (action: 'list' | 'unlist') => {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/teams/${activeTeam.id}/market-listing`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
        body: JSON.stringify({
          action,
          playerId: activePlayer.id,
          positionNeeded: teamNeedPosition,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update team listing.');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: action === 'list' ? 'Team recruitment need posted.' : 'Team listing removed.' });
    } catch (error) {
      setFeedback({ type: 'err', msg: error instanceof Error ? error.message : 'Could not update team listing.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReplacementJoin = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const opening = rosterOpenings.find((entry) => entry.id === replacementOpeningId);
      if (!opening) throw new Error('This replacement spot is no longer available.');
      if (!replacementWaiverRead || !replacementWaiverName.trim()) {
        throw new Error('Read and agree to the waiver, then enter your legal name as signature.');
      }
      const response = await fetch(`/api/roster-openings/${opening.id}/join`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
        body: JSON.stringify({
          name: replacementName,
          email: replacementEmail || auth.email || '',
          dateOfBirth: replacementDateOfBirth,
          position: replacementPosition,
          gender: replacementGender,
          waiverSigned: replacementWaiverRead,
          waiverSignatureName: replacementWaiverName,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not join this roster.');
      onDatabaseUpdate(data.db || data);
      setReplacementOpeningId('');
      setReplacementName('');
      setReplacementEmail('');
      setReplacementDateOfBirth('');
      setReplacementWaiverName('');
      setReplacementWaiverRead(false);
      setFeedback({ type: 'ok', msg: `Your request to join ${opening.teamName} was sent to the captain.` });
    } catch (error) {
      setFeedback({ type: 'err', msg: error instanceof Error ? error.message : 'Could not join this roster.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      if (proposalKind === 'swap') {
        const res = await fetch('/api/transfers/swap', {
          method: 'POST',
          headers: await authenticatedHeaders(),
          body: JSON.stringify({
            leagueId: league.id,
            initiatedByPlayerId: activePlayer.id,
            fromTeamId: activeTeam.id,
            toTeamId: targetTeamId,
            offeredPlayerId: activePlayer.id,
            requestedPlayerId: targetPlayerId,
            note: proposalNote,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Swap request rejected');
        onDatabaseUpdate(data);
        setProposalKind(null);
        setMarketTab('requests');
        setFeedback({ type: 'ok', msg: '1-for-1 Swap proposal sent. Awaiting approvals.' });
      } else if (proposalKind === 'loan') {
        const chosenIds =
          loanMode === 'single' ? (targetPlayerId ? [targetPlayerId] : []) : rotatingPlayerIds;
        const res = await fetch('/api/transfers/loan', {
          method: 'POST',
          headers: await authenticatedHeaders(),
          body: JSON.stringify({
            leagueId: league.id,
            initiatedByPlayerId: activePlayer.id,
            borrowingTeamId: activeTeam.id,
            lendingTeamId: targetTeamId,
            loanMode,
            loanPlayerIds: chosenIds,
            note: proposalNote,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Loan proposal rejected');
        onDatabaseUpdate(data);
        setProposalKind(null);
        setMarketTab('requests');
        setFeedback({ type: 'ok', msg: '4-Game Loan proposal created. Awaiting party approvals.' });
      }
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Proposal failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (transferId: string, role: string, playerId?: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transfers/${transferId}/approve`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
        body: JSON.stringify({ role, playerId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval failed');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: 'Approval recorded.' });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (transferId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transfers/${transferId}/reject`, {
        method: 'POST',
        headers: await authenticatedHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reject the transfer request.');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: 'Transfer request rejected.' });
    } catch (error) {
      setFeedback({ type: 'err', msg: error instanceof Error ? error.message : 'Could not reject the transfer request.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePostSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (league.isPlayoffsActive) {
      setFeedback({ type: 'err', msg: 'Emergency sub requests are unavailable during cash-prize playoffs.' });
      return;
    }
    const matchIdToUse = subMatchId || myUpcomingMatches[0]?.id;
    if (!matchIdToUse) {
      setFeedback({ type: 'err', msg: 'No upcoming regular-season match found for your team.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/subs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leagueId: league.id,
          matchId: matchIdToUse,
          teamId: activeTeam.id,
          positionNeeded: subPosition,
          subFee,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not post sub request');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: 'Emergency sub slot posted for eligible division players.' });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const handleClaimSub = async (subId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/subs/${subId}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: activePlayer.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not claim sub spot');
      onDatabaseUpdate(data);
      setFeedback({ type: 'ok', msg: `Sub spot claimed by ${activePlayer.name}.` });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const lendingRoster = leaguePlayers.filter(
    (p) => p.teamId === targetTeamId && !p.activeLoanId
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 pb-24 space-y-6">
      {/* Header + League Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="text-xs font-medium text-emerald-400">
            Player Swaps & 4-Game Loans
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-0.5">
            Transfer Market
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            3-day self-listing timer · 1-for-1 mandatory swaps · 8th–10th Struggling Team Lifeline · Single/Rotating 4-game loans.
          </p>
        </div>

        <select
          aria-label="Filter Market by League"
          value={league.id}
          onChange={(e) => onSelectLeague(e.target.value)}
          className="min-h-[42px] rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-sm font-medium text-white"
        >
          {db.leagues.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.format})
            </option>
          ))}
        </select>
      </div>

      {/* Player Identity & Cooldown / Struggling Lifeline Console */}
      <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-400">Your player profile</p>
            <p className="text-sm font-semibold text-white">{activePlayer.name} · {activeTeam.name}</p>
            <p className="text-xs text-slate-400">
              Only your verified player account can list itself or approve a move.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-[#090D12] px-4 py-2.5 flex items-center gap-2.5">
              <Clock
                className={`h-4 w-4 ${
                  playerCooldown.unlocked ? 'text-emerald-400' : 'text-amber-400'
                }`}
              />
              <div>
                <div className="text-[11px] text-slate-400">3–4 Day Market Timer</div>
                <div
                  className={`font-mono-num text-xs font-bold ${
                    playerCooldown.unlocked ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {playerCooldown.label}
                </div>
              </div>
            </div>

            {activePlayer.marketListing ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleUnlist}
                className="min-h-[44px] rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                Unlist ({activePlayer.marketListing.mode})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (activePlayer.activeLoanId) {
                    setFeedback({ type: 'err', msg: 'Players on an active 4-game loan cannot be listed until the loan ends.' });
                    return;
                  }
                  if (!playerCooldown.unlocked) {
                    setFeedback({ type: 'err', msg: `Self-listing is available after the market cooldown (${playerCooldown.label}).` });
                    return;
                  }
                  setListPos(activePlayer.position);
                  setShowListForm((prev) => !prev);
                }}
                className="min-h-[44px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                List Myself for Transfer / Loan
              </button>
            )}
          </div>
        </div>

        {/* Struggling Team Lifeline Banner */}
        <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-white">
                {activeTeam.name} (Rank #{activeRank} in {league.name})
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              {activePlayer.activeLoanId ? (
                <span className="font-semibold text-rose-400 inline-flex items-center gap-1">
                  <Lock className="h-3.5 w-3.5" />
                  Ineligible for Original Team (4 Games)
                </span>
              ) : isStrugglingTeam ? (
                <span className="font-semibold text-amber-400">
                  Struggling Team Lifeline Unlocked (8th–10th Place Rule)
                </span>
              ) : activePlayer.isCaptain ? (
                <span className="text-emerald-400 font-medium">Captain Authority Active</span>
              ) : (
                <span className="text-slate-400">
                  Captains initiate moves (Ranks 8th–10th unlock any player)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {isStrugglingTeam
                ? `Because ${activeTeam.name} sits in #${activeRank} place, ANY teammate can request a 1-for-1 Swap or 4-Game Loan reinforcement (${teamLifelineCooldown.label}).`
                : 'Captains initiate moves · Max 1 loan per season per player.'}
            </p>
            <p className="text-[11px] text-slate-500">
              Transfer window: Weeks {league.transferWindowOpenWeek ?? 1}–{transferDeadline}
              {isStrugglingTeam ? ` (includes ${league.transferExtensionWeeks ?? 1}-week extension)` : ''}
              {' · '}Admin can adjust the extension.
            </p>
            <p className="text-[11px] text-slate-500">
              Ranks 1–7 can initiate through Week {league.transferDeadlineWeek}; ranks 8–10 can initiate through Week {league.transferDeadlineWeek + (league.transferExtensionWeeks ?? 1)}. Teams past their deadline can still accept or decline pending offers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => requestSwap()}
              className="min-h-[42px] rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              {isStrugglingTeam && !activePlayer.isCaptain
                ? 'Request Reinforcement (Swap)'
                : 'Propose 1-for-1 Swap'}
            </button>
            <button
              type="button"
              onClick={() => requestLoan()}
              className="min-h-[42px] rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 cursor-pointer"
            >
              {isStrugglingTeam && !activePlayer.isCaptain
                ? 'Request Reinforcement (4-Game Loan)'
                : 'Propose 4-Game Loan'}
            </button>
          </div>
        </div>

        {showListForm && (
          <form
            onSubmit={handleSelfList}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-4"
          >
            <div className="text-sm font-semibold text-white">
              List {activePlayer.name} on the Transfer & Loan Market
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={listMode}
                onChange={(e) => setListMode(e.target.value as MarketMode)}
                className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              >
                <option value="Swap Transfer">Swap Transfer (1-for-1)</option>
                <option value="4-Game Loan">4-Game Loan</option>
                <option value="Both">Both (Swap or 4-Game Loan)</option>
              </select>
              <select
                value={listPos}
                onChange={(e) => setListPos(e.target.value as PlayerPosition)}
                className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              >
                <option value="GK">GK</option>
                <option value="DEF">DEF</option>
                <option value="MID">MID</option>
                <option value="FWD">FWD</option>
              </select>
              <input
                type="text"
                placeholder="Availability notes"
                value={listNotes}
                onChange={(e) => setListNotes(e.target.value)}
                className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowListForm(false)}
                className="min-h-[38px] rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Publish Market Listing
              </button>
            </div>
          </form>
        )}

        {activePlayer.isCaptain && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-white">Team Recruitment / Transfer Need</h3>
              <p className="mt-1 text-xs text-slate-400">
                Captains can post the position their team needs. Players list themselves; team listings cannot offer or transfer a player.
              </p>
            </div>
            {activeTeam.teamMarketListing ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-amber-200">
                  Seeking {activeTeam.teamMarketListing.positionNeeded}.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTeamListing('unlist')}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white"
                >
                  Remove team listing
                </button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={teamNeedPosition}
                  onChange={(event) => setTeamNeedPosition(event.target.value as PlayerPosition)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  aria-label="Position your team needs"
                >
                  {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                    <option key={position} value={position}>Need: {position}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTeamListing('list')}
                  className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                >
                  Publish Team Need
                </button>
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {feedback.msg}
          </div>
        )}
      </div>

      {/* Market Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto">
        {[
          { id: 'board' as const, label: `Market Board (${listedPlayers.length})` },
          { id: 'requests' as const, label: `Swaps & 4-Game Loans (${leagueTransfers.length})` },
          { id: 'deals' as const, label: `Done Deals (${leagueDeals.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setMarketTab(t.id)}
            className={`min-h-[42px] rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              marketTab === t.id
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-white/10 bg-[#111821] text-slate-300 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {marketTab === 'news' && (
        <LeagueNewsBoard
          db={db}
          leagueId={league.id}
          activePlayerId={activePlayer.id}
          onDatabaseUpdate={onDatabaseUpdate}
        />
      )}

      {/* TAB 1: MARKET BOARD */}
      {marketTab === 'board' && teamListings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {teamListings.map((team) => (
            <div key={team.id} className="rounded-2xl border border-amber-400/25 bg-[#111821] p-5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">Team transfer need</div>
              <h3 className="font-display text-lg font-bold text-white">{team.name}</h3>
              <p className="text-sm text-slate-300">
                Seeking <strong className="text-white">{team.teamMarketListing?.positionNeeded}</strong>
              </p>
              <div className="text-[11px] text-slate-500">
                Captain: {team.captainName} · Listing is a recruitment post; player moves still require normal approvals.
              </div>
            </div>
          ))}
        </div>
      )}

      {marketTab === 'roster' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <h2 className="font-display text-lg font-bold text-white">Open Squad Roster</h2>
            <p className="mt-1 text-xs text-slate-300">
              Browse teams with available roster spots. Teams that require secure invitations must be contacted by their captain.
            </p>
          </div>
          {rosterOpenings.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#111821] p-10 text-center text-sm text-slate-400">
              No open roster invitations are available in this league right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rosterOpenings.map((opening) => {
            const openingTeam = leagueTeams.find((team) => team.id === opening.teamId);
            const gamesRemaining = db.matches.filter(
              (match) =>
                match.leagueId === opening.leagueId &&
                match.status === 'Scheduled' &&
                (match.stage === 'Regular' || match.stage === 'Group') &&
                (match.homeTeamId === opening.teamId || match.awayTeamId === opening.teamId)
            ).length;
            return (
            <div key={opening.id} className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">Open Spot Roster</div>
              <h3 className="font-display text-lg font-bold text-white">{opening.teamName}</h3>
              <p className="text-sm text-slate-300">
                {Math.max(0, (opening.playersNeeded ?? 1) - (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)))} player spot(s) · {opening.position} · {opening.gender}
              </p>
              {openingTeam?.stripeCustomerId || opening.fee > 0 ? (
                <p className="text-xs text-emerald-300">
                  Captain invitation required · {gamesRemaining} games remain
                </p>
              ) : (
                <p className="text-xs text-emerald-300">Posted roster fee: ${opening.fee} · {gamesRemaining} games remain</p>
              )}
              {openingTeam?.stripeCustomerId || opening.fee > 0 ? (
                <div className="space-y-2">
                  <p className="rounded-lg border border-white/10 bg-[#090D12] p-3 text-xs text-slate-300">
                    This spot requires captain approval and an invitation to complete registration. Contact {openingTeam?.captainName || 'the team captain'} using your verified account email.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setFeedback({
                        type: 'err',
                        msg: `This spot requires an invitation from ${openingTeam?.captainName || 'the captain'}. Contact the captain with the email on your verified account.`,
                      })
                    }
                    className="w-full rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
                  >
                    Request Secure Invitation
                  </button>
                </div>
              ) : replacementOpeningId === opening.id ? (
                <form onSubmit={handleReplacementJoin} className="space-y-2 border-t border-white/10 pt-3">
                  {db.brand.waiverDocumentUrl && (
                    <a
                      href={db.brand.waiverDocumentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex text-[11px] font-semibold text-emerald-300 underline"
                    >
                      Read {db.brand.waiverDocumentName || 'the waiver document'} (PDF)
                    </a>
                  )}
                  <label className="flex items-start gap-2 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={replacementWaiverRead}
                      onChange={(event) => setReplacementWaiverRead(event.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-emerald-500"
                    />
                    I have read and agree to the liability waiver.
                  </label>
                  <input
                    required
                    value={replacementName}
                    onChange={(event) => setReplacementName(event.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <input
                    required
                    type="email"
                    value={replacementEmail || auth.email || ''}
                    onChange={(event) => setReplacementEmail(event.target.value)}
                    placeholder="Verified account email"
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <input
                    required
                    type="date"
                    max={latestAdultBirthDate()}
                    value={replacementDateOfBirth}
                    onChange={(event) => setReplacementDateOfBirth(event.target.value)}
                    aria-label="Date of birth (18+)"
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={replacementPosition}
                      onChange={(event) => setReplacementPosition(event.target.value as PlayerPosition)}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-xs text-white"
                    >
                      {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position}>{position}</option>)}
                    </select>
                    <select
                      value={replacementGender}
                      onChange={(event) => setReplacementGender(event.target.value as 'Male' | 'Female')}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-xs text-white"
                    >
                      <option>Male</option>
                      <option>Female</option>
                    </select>
                  </div>
                  <input
                    required
                    value={replacementWaiverName}
                    onChange={(event) => setReplacementWaiverName(event.target.value)}
                    placeholder="Type your name to sign the waiver"
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <p className="text-[10px] text-amber-200">
                    Your account email must be verified. You join only after the team captain approves.
                  </p>
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy || !auth.isSignedIn || !auth.emailVerified || !replacementWaiverRead || !replacementWaiverName.trim()} className="flex-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950">
                      Request Captain Approval
                    </button>
                    <button type="button" onClick={() => setReplacementOpeningId('')} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300">
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReplacementOpeningId(opening.id);
                    setReplacementPosition(opening.position);
                    setReplacementGender(opening.gender);
                    setReplacementWaiverRead(false);
                  }}
                  className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950"
                >
                  Request to Join
                </button>
              )}
            </div>
            );
          })}
            </div>
          )}
        </div>
      )}
      {marketTab === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {listedPlayers.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-white/10 bg-[#111821] p-10 text-center text-sm text-slate-400">
              No players have self-listed in this league yet.
            </div>
          ) : (
            listedPlayers.map((pl) => {
              const club = db.teams.find((t) => t.id === pl.teamId);
              const clubRank = standings.find((s) => s.teamId === pl.teamId)?.rank ?? 1;
              const isOwnTeam = pl.teamId === activeTeam.id;
              const listing = pl.marketListing!;

              return (
                <div
                  key={pl.id}
                  className="rounded-2xl border border-white/10 bg-[#111821] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-xl font-bold text-white">{pl.name}</h3>
                        <div className="text-xs text-slate-400">
                          {club?.name} (#{clubRank}) · {listing.preferredPosition} · {pl.goals}G / {pl.gamesPlayed}GP
                        </div>
                      </div>
                      <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                        {listing.mode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {listing.availabilityNotes}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        if (isOwnTeam) {
                          setFeedback({ type: 'err', msg: 'You cannot propose a move for a player on your own team.' });
                        } else if (listing.mode === '4-Game Loan') {
                          setFeedback({ type: 'err', msg: 'This player is listed for a 4-game loan, not a swap.' });
                        } else {
                          requestSwap(pl.teamId, pl.id);
                        }
                      }}
                      className="flex-1 min-h-[40px] rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
                    >
                      1-for-1 Swap
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isOwnTeam) {
                          setFeedback({ type: 'err', msg: 'You cannot propose a move for a player on your own team.' });
                        } else if (listing.mode === 'Swap Transfer') {
                          setFeedback({ type: 'err', msg: 'This player is listed for a swap, not a 4-game loan.' });
                        } else if (pl.loansUsedThisSeason >= 1) {
                          setFeedback({ type: 'err', msg: `${pl.name} has already used the season loan limit.` });
                        } else {
                          requestLoan(pl.teamId, pl.id);
                        }
                      }}
                      className="flex-1 min-h-[40px] rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 cursor-pointer"
                    >
                      {pl.loansUsedThisSeason >= 1 ? 'Loan Limit Used' : '4-Game Loan'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: SWAPS & 4-GAME LOANS */}
      {marketTab === 'requests' && (
        <div className="space-y-4">
          {leagueTransfers.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#111821] p-10 text-center text-sm text-slate-400">
              No swap or 4-game loan agreements in this league yet.
            </div>
          ) : (
            leagueTransfers.map((tr) => {
              if (tr.kind === 'swap' && tr.swapApprovals) {
                const tFrom = db.teams.find((t) => t.id === tr.fromTeamId);
                const tTo = db.teams.find((t) => t.id === tr.toTeamId);
                const pOut = db.players.find((p) => p.id === tr.offeredPlayerId);
                const pIn = db.players.find((p) => p.id === tr.requestedPlayerId);
                const app = tr.swapApprovals;

                return (
                  <div
                    key={tr.id}
                    className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <ArrowLeftRight className="h-4 w-4 text-emerald-400" />
                        <span className="font-display text-xl font-bold text-white">
                          Mandatory 1-for-1 Swap: {pOut?.name} ({tFrom?.name}) ↔ {pIn?.name} ({tTo?.name})
                        </span>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          tr.status === 'Completed'
                            ? 'text-emerald-400'
                            : tr.status === 'Rejected'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {tr.status}
                      </span>
                    </div>

                    <div className="text-xs text-slate-400">
                      Initiated by {tr.initiatedByName}
                      {tr.isStrugglingTeamLifeline ? ' · 8th–10th Struggling Team Lifeline' : ''}
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {[
                        { key: 'requestingCaptain', label: `${tFrom?.name} Captain`, ok: app.requestingCaptain },
                        { key: 'targetCaptain', label: `${tTo?.name} Captain`, ok: app.targetCaptain },
                        { key: 'offeredPlayer', label: `${pOut?.name} (Out)`, ok: app.offeredPlayer },
                        { key: 'requestedPlayer', label: `${pIn?.name} (In)`, ok: app.requestedPlayer },
                      ].map((step) => (
                        <div
                          key={step.key}
                          className="rounded-xl border border-white/10 bg-[#090D12] p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] text-slate-400 truncate">{step.label}</div>
                            <div
                              className={`text-xs font-semibold mt-0.5 ${
                                step.ok ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {step.ok ? 'Approved' : 'Pending'}
                            </div>
                          </div>
                          {tr.status === 'Pending' &&
                            !step.ok &&
                            canApproveTransfer(tr, step.key) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApprove(tr.id, step.key)}
                              className="min-h-[34px] shrink-0 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {step.ok && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
                        </div>
                      ))}
                    </div>

                    {tr.status === 'Pending' && (
                      <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs">
                        {league.requireAdminTransferSignOff && !app.admin ? (
                          auth.role === 'admin' ? (
                            <button
                              type="button"
                              onClick={() => handleApprove(tr.id, 'admin')}
                              className="text-amber-400 font-semibold hover:underline cursor-pointer"
                            >
                              Admin Sign-Off Required — Approve
                            </button>
                          ) : (
                            <span className="text-amber-400">Admin sign-off required</span>
                          )
                        ) : (
                          <span className="text-slate-500">
                            Rosters swap automatically once all 4 approvals complete.
                          </span>
                        )}
                        {canRejectTransfer(tr) && (
                          <button
                            type="button"
                            onClick={() => handleReject(tr.id)}
                            className="inline-flex items-center gap-1 text-rose-400 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Cancel Swap</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              const bTeam = db.teams.find((t) => t.id === tr.borrowingTeamId);
              const lTeam = db.teams.find((t) => t.id === tr.lendingTeamId);
              const loanPlayers = (tr.loanPlayerIds || [])
                .map((pid) => db.players.find((p) => p.id === pid))
                .filter(Boolean) as Player[];
              const remaining = tr.gamesRemaining ?? 4;
              const total = tr.gamesTotal ?? 4;
              const completedGames = total - remaining;

              return (
                <div
                  key={tr.id}
                  className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-amber-400" />
                        <span className="font-display text-xl font-bold text-white">
                          4-Game Loan ({tr.loanMode === 'rotating' ? 'Multi-Player Rotating' : 'Single Player'}):{' '}
                          {loanPlayers.map((p) => p.name).join(', ')}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {lTeam?.name} (Parent Club) → {bTeam?.name} (Borrowing Club)
                      </div>
                    </div>

                    <div className="text-right">
                      <div
                        className={`font-mono-num text-sm font-bold ${
                          tr.status === 'Active'
                            ? 'text-amber-400'
                            : tr.status === 'Completed'
                            ? 'text-emerald-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {tr.status === 'Active'
                          ? `${remaining} of ${total} games remaining`
                          : tr.status}
                      </div>
                      {tr.status === 'Active' && (
                        <div className="text-[11px] font-semibold text-rose-400 mt-0.5">
                          Ineligible for Original Team (4 Games)
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((slot) => {
                      const used = slot <= completedGames;
                      const log = tr.gameLogs?.[slot - 1];
                      return (
                        <div
                          key={slot}
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            used
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-white/10 bg-[#090D12] text-slate-400'
                          }`}
                        >
                          <div className="font-mono-num font-bold">Game {slot}/4</div>
                          <div className="truncate text-[11px] mt-0.5">
                            {log ? log.playerName : tr.status === 'Active' ? 'Remaining' : 'Queued'}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {tr.status === 'Pending' && tr.loanApprovals && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                      <div className="rounded-xl border border-white/10 bg-[#090D12] p-3 flex items-center justify-between">
                        <div>
                          <div className="text-[11px] text-slate-400">{bTeam?.name} Captain</div>
                          <div className="text-xs font-semibold text-white">
                            {tr.loanApprovals.borrowingCaptain ? 'Approved' : 'Pending'}
                          </div>
                        </div>
                        {!tr.loanApprovals.borrowingCaptain &&
                          canApproveTransfer(tr, 'borrowingCaptain') && (
                          <button
                            type="button"
                            onClick={() => handleApprove(tr.id, 'borrowingCaptain')}
                            className="rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                      </div>

                      <div className="rounded-xl border border-white/10 bg-[#090D12] p-3 flex items-center justify-between">
                        <div>
                          <div className="text-[11px] text-slate-400">{lTeam?.name} Captain</div>
                          <div className="text-xs font-semibold text-white">
                            {tr.loanApprovals.lendingCaptain ? 'Approved' : 'Pending'}
                          </div>
                        </div>
                        {!tr.loanApprovals.lendingCaptain &&
                          canApproveTransfer(tr, 'lendingCaptain') && (
                          <button
                            type="button"
                            onClick={() => handleApprove(tr.id, 'lendingCaptain')}
                            className="rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                      </div>

                      <div className="rounded-xl border border-white/10 bg-[#090D12] p-3 space-y-1.5">
                        <div className="text-[11px] text-slate-400">Player Acceptance</div>
                        {loanPlayers.map((lp) => {
                          const ok = tr.loanApprovals?.playersAccepted[lp.id];
                          return (
                            <div key={lp.id} className="flex items-center justify-between text-xs">
                              <span className="text-white">{lp.name}</span>
                              {ok ? (
                                <span className="text-emerald-400 font-semibold">Accepted</span>
                              ) : (
                                canApproveTransfer(tr, 'player', lp.id) && (
                                  <button
                                    type="button"
                                    onClick={() => handleApprove(tr.id, 'player', lp.id)}
                                    className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-slate-950 cursor-pointer"
                                  >
                                    Accept
                                  </button>
                                )
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: SINGLE-GAME EMERGENCY SUB REQUEST BOARD ("NEED A SUB TONIGHT") */}
      {marketTab === 'subs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Need a Sub Tonight — Post Slot
              </h2>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              For single-game emergency coverage when RSVPs drop below full strength. The server checks match and playoff eligibility when you post.
            </p>
            {league.isPlayoffsActive && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
                Playoffs are active. You can open the request form, but the server will not accept a new sub request until playoffs end.
              </p>
            )}
            <form onSubmit={handlePostSub} className="space-y-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Upcoming Match ({activeTeam.name})
                  </label>
                  <select
                    value={subMatchId || myUpcomingMatches[0]?.id || ''}
                    onChange={(e) => setSubMatchId(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    {myUpcomingMatches.length === 0 ? (
                      <option value="">No scheduled regular matches</option>
                    ) : (
                      myUpcomingMatches.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.scheduledDate} {m.scheduledTime} — {m.homeTeamName} vs {m.awayTeamName} ({m.fieldNumber})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Position Needed</label>
                    <select
                      value={subPosition}
                      onChange={(e) => setSubPosition(e.target.value as PlayerPosition | 'ANY')}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value="ANY">Any Position</option>
                      <option value="GK">Goalkeeper (GK)</option>
                      <option value="DEF">Defender (DEF)</option>
                      <option value="MID">Midfielder (MID)</option>
                      <option value="FWD">Forward (FWD)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Sub Fee</label>
                    <select
                      value={subFee}
                      onChange={(e) => setSubFee(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value="Free / Covered by Team">Free / Covered by Team</option>
                      <option value="$10 Pitch-In">$10 Pitch-In</option>
                      <option value="$15 Pitch-In">$15 Pitch-In</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[42px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                >
                  Post 1-Click Sub Request
                </button>
              </form>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {leagueSubs.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-10 text-center text-sm text-slate-400">
                No open emergency sub requests in this division.
              </div>
            ) : (
              leagueSubs.map((sub) => (
                <div
                  key={sub.id}
                  className="rounded-2xl border border-white/10 bg-[#111821] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl font-bold text-white">
                        {sub.teamName} needs {sub.positionNeeded}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          sub.status === 'Open' ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        · {sub.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-300">
                      {sub.matchDate} {sub.matchTime} · {sub.fieldLocation}
                    </div>
                    <div className="text-xs text-slate-400">
                      Skill Tier: {sub.skillLevel} · Fee: {sub.subFee}
                    </div>
                    {sub.claimedByName && (
                      <div className="text-xs text-emerald-400 font-medium">
                        Claimed by {sub.claimedByName} (Ref Check-In Ready)
                      </div>
                    )}
                  </div>

                  {sub.status === 'Open' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (sub.teamId === activeTeam.id) {
                          setFeedback({ type: 'err', msg: 'You are already on this team roster and cannot claim its sub spot.' });
                          return;
                        }
                        handleClaimSub(sub.id);
                      }}
                      className="min-h-[42px] shrink-0 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
                    >
                      {sub.teamId === activeTeam.id ? 'Your Team Post' : 'Claim Sub Spot'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DONE DEALS TICKER */}
      {marketTab === 'deals' && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] divide-y divide-white/10">
          {leagueDeals.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">No completed deals yet.</div>
          ) : (
            leagueDeals.map((d) => (
              <div key={d.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-3">
                  <UserCheck className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-white">{d.summary}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{d.details}</div>
                  </div>
                </div>
                <div className="font-mono-num text-xs text-slate-500">
                  {new Date(d.timestamp).toLocaleDateString()}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Proposal Modal */}
      {proposalKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#111821] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-2xl font-bold text-white">
                  {proposalKind === 'swap'
                    ? 'Propose Mandatory 1-for-1 Swap'
                    : 'Propose 4-Game Loan'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {proposalKind === 'swap'
                    ? 'Both players and both captains must approve before rosters update.'
                    : 'Loaned players are locked as Ineligible for Original Team for 4 games.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProposalKind(null)}
                className="text-slate-400 hover:text-white text-sm cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSubmitProposal} className="space-y-4">
              {proposalKind === 'swap' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Target Club</label>
                    <select
                      value={targetTeamId}
                      onChange={(e) => {
                        const tid = e.target.value;
                        setTargetTeamId(tid);
                        const first = leaguePlayers.find((p) => p.teamId === tid && !p.activeLoanId);
                        setTargetPlayerId(first?.id || '');
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    >
                      {otherTeams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Incoming Player
                      </label>
                      <select
                        value={targetPlayerId}
                        onChange={(e) => setTargetPlayerId(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                      >
                        {lendingRoster.map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.position})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-slate-300">
                        Player requesting the move
                      </p>
                      <p className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white">
                        {activePlayer.name} ({activePlayer.position})
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#090D12] p-1 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setLoanMode('single')}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        loanMode === 'single' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                      }`}
                    >
                      Single Player (4 Games)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoanMode('rotating')}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        loanMode === 'rotating' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                      }`}
                    >
                      Multi-Player Rotating (Up to 4)
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Lending Parent Club
                    </label>
                    <select
                      value={targetTeamId}
                      onChange={(e) => {
                        const tid = e.target.value;
                        setTargetTeamId(tid);
                        const first = leaguePlayers.find(
                          (p) => p.teamId === tid && !p.activeLoanId && p.loansUsedThisSeason === 0
                        );
                        setTargetPlayerId(first?.id || '');
                        setRotatingPlayerIds(first ? [first.id] : []);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    >
                      {otherTeams.map((t) => {
                        const r = standings.find((s) => s.teamId === t.id)?.rank ?? 1;
                        return <option key={t.id} value={t.id}>#{r} {t.name}</option>;
                      })}
                    </select>
                  </div>

                  {loanMode === 'single' ? (
                    <select
                      value={targetPlayerId}
                      onChange={(e) => setTargetPlayerId(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    >
                      {lendingRoster.map((p) => (
                        <option key={p.id} value={p.id} disabled={p.loansUsedThisSeason >= 1}>
                          {p.name} ({p.position}){p.loansUsedThisSeason >= 1 ? ' — 1-Loan Used' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-white/10 bg-[#090D12] p-2 space-y-1">
                      {lendingRoster.map((p) => {
                        const checked = rotatingPlayerIds.includes(p.id);
                        const disabled = p.loansUsedThisSeason >= 1 || (!checked && rotatingPlayerIds.length >= 4);
                        return (
                          <label
                            key={p.id}
                            className="flex items-center justify-between rounded-lg px-2.5 py-2 hover:bg-white/5 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                disabled={disabled}
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) setRotatingPlayerIds((prev) => [...prev, p.id]);
                                  else setRotatingPlayerIds((prev) => prev.filter((id) => id !== p.id));
                                }}
                              />
                              <span className="text-xs text-white">{p.name} ({p.position})</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  <div className="rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 flex items-start gap-2.5 text-xs text-amber-200">
                    <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Participating player(s) are locked as <strong>Ineligible for Original Team (4 Games)</strong>.
                    </span>
                  </div>
                </>
              )}

              <input
                type="text"
                placeholder="Note (Optional)"
                value={proposalNote}
                onChange={(e) => setProposalNote(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />

              {feedback?.type === 'err' && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {feedback.msg}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setProposalKind(null)}
                  className="min-h-[42px] rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Send Proposal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
