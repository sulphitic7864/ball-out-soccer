import React, { useEffect, useMemo, useState } from 'react';
import { SignInButton, useAppAuth } from '../auth/AuthProvider.tsx';
import {
  MessageSquare,
  Car,
  Users,
  Shield,
  CalendarPlus,
  MapPin,
  AlertTriangle,
  Copy,
  Check,
  Award,
  Flag,
  VolumeX,
  Lock,
  Send,
  Palette,
  Sparkles,
  Trash2,
  UserPlus,
  Calendar,
  Trophy,
} from 'lucide-react';
import type { LeagueDatabase, Player, RideRequest } from '../types.ts';
import {
  checkPlayerMarketCooldown,
  computeMatchClockBreakdown,
  computeStandings,
  getEffectiveTeamCaps,
} from '../utils/leagueHelpers.ts';
import { TeamStudioPanel } from '../components/TeamStudioAndCards.tsx';
import { getPrivateAccessHeaders } from '../utils/privateLeagueAccess.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

type ClubhouseTab = 'locker' | 'press' | 'honors' | 'opponent' | 'rides' | 'roster' | 'studio' | 'sub-request';

interface ClubhouseProps {
  db: LeagueDatabase;
  selectedLeagueId: string;
  selectedTeamId: string;
  onSelectTeam: (id: string) => void;
  initialSubTab?: 'locker' | 'press' | 'honors' | 'opponent' | 'rides' | 'roster' | 'studio';
  onBrowseLeagues: () => void;
  onOpenSplitJoin: (splitCode: string) => void;
  onOpenRegister: (
    leagueId: string,
    mode?: 'team' | 'split' | 'solo' | 'waitlist',
    splitCode?: string
  ) => void;
  onGoToMarket: (tab?: 'board' | 'requests' | 'subs' | 'deals', leagueId?: string, playerId?: string) => void;
  onGoToCommunity: (section: 'chat' | 'messages' | 'rides' | 'subs' | 'rosters') => void;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
}

export const Clubhouse: React.FC<ClubhouseProps> = ({
  db,
  selectedLeagueId,
  selectedTeamId,
  onSelectTeam,
  initialSubTab = 'locker',
  onBrowseLeagues,
  onOpenSplitJoin,
  onOpenRegister,
  onGoToMarket,
  onGoToCommunity,
  onDatabaseUpdate,
}) => {
  const auth = useAppAuth();
  const [subTab, setSubTab] = useState<ClubhouseTab>(initialSubTab);
  const [copied, setCopied] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteGender, setInviteGender] = useState<'Male' | 'Female'>('Male');
  const [invitePos, setInvitePos] = useState<Player['position']>('MID');
  const [rosterInviteOpeningId, setRosterInviteOpeningId] = useState('');
  const [recruitGenderFilter, setRecruitGenderFilter] = useState<'All' | 'Male' | 'Female'>('All');
  const [recruitPosFilter, setRecruitPosFilter] = useState<'All' | Player['position']>('All');
  const [subMatchId, setSubMatchId] = useState('');
  const [subPositionCounts, setSubPositionCounts] = useState<Record<Player['position'], number>>({
    GK: 0,
    DEF: 0,
    MID: 0,
    FWD: 0,
  });
  const [subVisibility, setSubVisibility] = useState<'league-only' | 'open-network'>('league-only');
  const [subFee, setSubFee] = useState<'Free to Sub' | '$10 Drop-In Sub Fee'>('Free to Sub');
  const [subBusy, setSubBusy] = useState(false);

  // Locker Room states
  const [teamMsgText, setTeamMsgText] = useState('');
  const [teamReplyText, setTeamReplyText] = useState('');
  const [replyingToTeamMessageId, setReplyingToTeamMessageId] = useState('');
  const [dmTargetId, setDmTargetId] = useState('');
  const [dmText, setDmText] = useState('');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('Yes, bring ball, Need backup');
  const [pressStatement, setPressStatement] = useState('');

  // Opponent Lobby states
  const [selectedLobbyMatchId, setSelectedLobbyMatchId] = useState('');
  const [opponentMsgText, setOpponentMsgText] = useState('');

  // Ride Hub states
  const [rideLandmarkType, setRideLandmarkType] =
    useState<RideRequest['landmarkType']>('Subway / GO Station');
  const [rideLandmarkName, setRideLandmarkName] = useState('');
  const [rideRiderPhone, setRideRiderPhone] = useState('');
  const [rideMatchTime, setRideMatchTime] = useState('6:30 PM');
  const [rideSeatMap, setRideSeatMap] = useState<Record<string, number>>({});
  const [rideCostMap, setRideCostMap] = useState<Record<string, 'Free Lift' | 'Split Gas ($5)'>>({});
  const [rideDriverPhoneMap, setRideDriverPhoneMap] = useState<Record<string, string>>({});
  const [rideChatInputs, setRideChatInputs] = useState<Record<string, string>>({});
  const [replyToMessageId, setReplyToMessageId] = useState('');
  const [balancePaymentBusy, setBalancePaymentBusy] = useState(false);
  const [openingPlayersNeeded, setOpeningPlayersNeeded] = useState(1);
  const [openingSlotFee, setOpeningSlotFee] = useState('');
  const [openingFeeHandling, setOpeningFeeHandling] =
    useState<'remaining-balance' | 'free'>('remaining-balance');
  const [replacementPlayerId, setReplacementPlayerId] = useState('');

  const setStatusFeedback = (message: string) => notifyToastFromMessage(message);

  const accountEmail = auth.email?.trim().toLowerCase();
  const userPlayers =
    auth.isSignedIn && auth.emailVerified && accountEmail
      ? db.players.filter(
          (player) =>
            (player.email.trim().toLowerCase() === accountEmail ||
              player.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail) &&
            !player.registrationCancelledAt &&
            !db.teams.find((entry) => entry.id === player.teamId)?.registrationUnavailable
        )
      : [];
  const userTeamIds = new Set(userPlayers.map((player) => player.teamId));
  const hostedLeagueIds = new Set(
    auth.isHostAdmin
      ? db.leagues
          .filter((entry) => entry.ownerUserId === auth.userId)
          .map((entry) => entry.id)
      : []
  );
  const userTeams = db.teams.filter(
    (entry) =>
      (userTeamIds.has(entry.id) || hostedLeagueIds.has(entry.leagueId)) &&
      !entry.registrationUnavailable &&
      !entry.registrationCancelledAt
  );
  const activeLeagueTeams = selectedLeagueId
    ? userTeams.filter((entry) => entry.leagueId === selectedLeagueId)
    : userTeams;
  const team =
    activeLeagueTeams.find((entry) => entry.id === selectedTeamId) ||
    activeLeagueTeams[0];
  const league = team ? db.leagues.find((entry) => entry.id === team.leagueId) : undefined;
  const venue = db.venues.find((v) => v.id === league?.venueId);

  const roster = useMemo(
    () => (team ? db.players.filter((p) => p.teamId === team.id) : []),
    [db.players, team]
  );

  const actingPlayer = roster.find(
    (player) =>
      player.email.trim().toLowerCase() === accountEmail ||
      player.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail
  );
  const accountRoleLabel = auth.isHostAdmin
    ? actingPlayer
      ? 'Ball Out Soccer (Host & Player)'
      : 'Ball Out Soccer (Host)'
    : actingPlayer
      ? 'Ball Out Soccer (Player)'
      : '';
  const isActingRosterCaptain = Boolean(
    team &&
      actingPlayer?.teamId === team.id &&
      actingPlayer.isCaptain &&
      roster.some((player) => player.id === actingPlayer.id) &&
      auth.isSignedIn &&
      auth.emailVerified &&
      auth.email?.trim().toLowerCase() === actingPlayer.email.trim().toLowerCase()
  );
  const standings = useMemo(
    () => (league ? computeStandings(league.id, db.teams, db.matches) : []),
    [league, db.teams, db.matches]
  );
  const teamSubMatches = useMemo(
    () =>
      team && league
        ? db.matches
            .filter(
              (match) =>
                match.leagueId === league.id &&
                match.status === 'Scheduled' &&
                (league.blockSubRequestsDuringPlayoffs === false ||
                  (match.stage === 'Regular' || match.stage === 'Group')) &&
                (match.homeTeamId === team.id || match.awayTeamId === team.id)
            )
            .sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime())
        : [],
    [db.matches, league, team]
  );

  useEffect(() => {
    if (team && subTab === 'studio' && !isActingRosterCaptain) setSubTab('locker');
    if (team && subTab === 'sub-request' && !isActingRosterCaptain) setSubTab('locker');
  }, [isActingRosterCaptain, subTab, team]);

  useEffect(() => {
    if (!teamSubMatches.some((match) => match.id === subMatchId)) {
      setSubMatchId(teamSubMatches[0]?.id || '');
    }
  }, [subMatchId, teamSubMatches]);

  if (!auth.isLoaded) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center">
          <p className="text-sm text-slate-400">Loading your Clubhouse...</p>
        </div>
      </div>
    );
  }

  if (!team || !league || !actingPlayer) {
    const previewTabs = [
      { id: 'locker' as const, label: 'Locker Room & RSVP', detail: 'Team chat, match RSVP, polls, and matchday updates.' },
      { id: 'press' as const, label: 'Post-Match Press', detail: 'Share match reports, reactions, and player highlights.' },
      { id: 'honors' as const, label: 'Board & Badges', detail: 'View team achievements, honors, and badges.' },
      { id: 'opponent' as const, label: 'Opponent Match Lobby', detail: 'Connect with the opposing team around an upcoming match.' },
      { id: 'sub-request' as const, label: 'Request a Sub', detail: 'Post a match sub request for eligible players to accept through Community.' },
      { id: 'roster' as const, label: 'Team Roster & Fees', detail: 'Manage your roster, invitations, and team fees.' },
      { id: 'studio' as const, label: 'Team Studio & QR', detail: 'Customize your team space and share its QR code.' },
    ];
    const selectedPreviewTab = previewTabs.find((tab) => tab.id === subTab) || previewTabs[0];
    const previewLeague = db.leagues.find((entry) => entry.id === selectedLeagueId);
    return (
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-8 pb-24 sm:px-6">
        <header className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">Team Hub</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-white">Your Clubhouse</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Explore the team features. Register for a league and join a team to unlock them.
            </p>
          </div>
          <nav className="scrollbar-hidden mt-5 flex items-center gap-2 overflow-x-auto border-t border-white/10 pt-4" aria-label="Clubhouse Features">
            {previewTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={subTab === tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[40px] shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  subTab === tab.id
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-white/10 bg-[#090D12] text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </header>

        <section className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Shield className="h-6 w-6" />
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-emerald-400">{selectedPreviewTab.label}</p>
          <h2 className="mt-2 font-display text-2xl font-bold text-white">
            {previewLeague ? `Register for ${previewLeague.name} to unlock this feature` : 'Register for a league to unlock this feature'}
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-slate-400">{selectedPreviewTab.detail}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {previewLeague ? (
              <button
                type="button"
                onClick={() => onOpenRegister(previewLeague.id, 'team')}
                className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                Create / Join Team
              </button>
            ) : (
              <button
                type="button"
                onClick={onBrowseLeagues}
                className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                Browse public leagues
              </button>
            )}
            {!auth.isSignedIn && (
              <button
                type="button"
                onClick={auth.openSignIn}
                className="min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-5 py-2 text-xs font-semibold text-white hover:bg-white/5 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  const nextMatch = db.matches
    .filter(
      (m) =>
        m.leagueId === league.id &&
        m.status === 'Scheduled' &&
        (m.homeTeamId === team.id || m.awayTeamId === team.id)
    )
    .sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime())[0];
  const lastFinalMatch = db.matches
    .filter(
      (m) =>
        m.leagueId === league.id &&
        m.status === 'Final' &&
        (m.homeTeamId === team.id || m.awayTeamId === team.id)
    )
    .sort((a, b) => new Date(b.scheduledDate).getTime() - new Date(a.scheduledDate).getTime())[0];
  const rsvpOpensAt = lastFinalMatch ? new Date(lastFinalMatch.scheduledDate) : null;
  if (rsvpOpensAt) {
    rsvpOpensAt.setDate(rsvpOpensAt.getDate() + 1);
    rsvpOpensAt.setHours(0, 0, 0, 0);
  }
  const rsvpOpen =
    !rsvpOpensAt || Number.isNaN(rsvpOpensAt.getTime()) || Date.now() >= rsvpOpensAt.getTime();

  const opponentTeamId =
    nextMatch?.homeTeamId === team.id ? nextMatch?.awayTeamId : nextMatch?.homeTeamId;
  const opponentTeam = db.teams.find((t) => t.id === opponentTeamId);

  const matchRsvps = nextMatch
    ? db.rsvps.filter((r) => r.matchId === nextMatch.id && r.teamId === team.id)
    : [];
  const inCount = matchRsvps.filter((r) => r.status === 'IN').length;
  const lowAttendanceAlert = Boolean(nextMatch) && inCount < 6;

  const teamChat = db.teamMessages.filter((m) => m.teamId === team.id);
  const teamPolls = db.polls.filter(
    (poll) =>
      poll.teamId === team.id &&
      (poll.week ?? league.currentWeek) === league.currentWeek
  );

  const dmPeerId = dmTargetId || roster.find((p) => p.id !== actingPlayer.id)?.id || '';
  const dmPeer = db.players.find((p) => p.id === dmPeerId);
  const dmThread = db.directMessages.filter(
    (d) =>
      (d.fromPlayerId === actingPlayer.id && d.toPlayerId === dmPeerId) ||
      (d.fromPlayerId === dmPeerId && d.toPlayerId === actingPlayer.id)
  );

  const lobbyMatches = db.matches.filter(
    (m) => m.leagueId === league.id && (m.homeTeamId === team.id || m.awayTeamId === team.id)
  );
  const activeLobbyMatch =
    lobbyMatches.find((m) => m.id === selectedLobbyMatchId) || nextMatch || lobbyMatches[0];
  const lobbyMessages = activeLobbyMatch
    ? db.opponentMessages.filter((m) => m.matchId === activeLobbyMatch.id)
    : [];
  const lobbyOpponentTeamId = activeLobbyMatch
    ? activeLobbyMatch.homeTeamId === team.id
      ? activeLobbyMatch.awayTeamId
      : activeLobbyMatch.homeTeamId
    : '';
  const lobbyOpponentTeam = db.teams.find((entry) => entry.id === lobbyOpponentTeamId);
  const activeReply = lobbyMessages.find((message) => message.id === replyToMessageId);
  const kitsClash = Boolean(
    lobbyOpponentTeam &&
      team.kitColor.toLowerCase() === lobbyOpponentTeam.kitColor.toLowerCase()
  );

  useEffect(() => {
    if (subTab !== 'opponent' || !activeLobbyMatch) return undefined;
    let active = true;
    const refreshMessages = async () => {
      try {
        const response = await fetch('/api/state', { headers: getPrivateAccessHeaders() });
        if (!response.ok) throw new Error('Could not refresh the opponent chat.');
        const latestDb = (await response.json()) as LeagueDatabase;
        if (active) onDatabaseUpdate(latestDb);
      } catch {
        if (active) setStatusFeedback('Opponent replies are temporarily unavailable.');
      }
    };
    const timer = window.setInterval(() => void refreshMessages(), 7000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [subTab, activeLobbyMatch?.id, onDatabaseUpdate]);

  const downloadCalendarIcs = () => {
    if (!nextMatch) return;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `SUMMARY:${team.name} vs ${opponentTeam?.name || 'Opponent'} (${league.name})`,
      `LOCATION:${venue?.name || league.locationName} - ${nextMatch.fieldNumber}`,
      `DESCRIPTION:Kit Color: ${team.kitColorName || 'Custom'} vs ${opponentTeam?.kitColorName || 'Away'}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n');
    const blob = new Blob([ics], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${team.name.replace(/\s+/g, '_')}_Match.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRsvp = async (status: 'IN' | 'OUT' | 'MAYBE') => {
    if (!nextMatch || !rsvpOpen) return;
    const res = await fetch('/api/clubhouse/rsvp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId: nextMatch.id,
        teamId: team.id,
        playerId: actingPlayer.id,
        playerName: actingPlayer.name,
        status,
      }),
    });
    if (res.ok) onDatabaseUpdate(await res.json());
  };

  const postAuthenticatedMessage = async (
    endpoint: string,
    body: Record<string, unknown>
  ): Promise<LeagueDatabase> => {
    const token = await auth.getToken();
    if (!token) {
      auth.openSignIn();
      throw new Error('Sign in to send messages as yourself.');
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as LeagueDatabase & { error?: string };
    if (!response.ok) throw new Error(data.error || 'Unable to send your message.');
    return data;
  };

  const handleSendTeamMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamMsgText.trim()) return;
    try {
      const data = await postAuthenticatedMessage('/api/clubhouse/team-chat', {
        teamId: team.id,
        senderId: actingPlayer.id,
        senderName: actingPlayer.name,
        text: teamMsgText,
      });
      onDatabaseUpdate(data);
      setTeamMsgText('');
      setStatusFeedback('');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Unable to send your message.');
    }
  };

  const handleReplyToTeamMessage = async (e: React.FormEvent, messageId: string) => {
    e.preventDefault();
    if (!teamReplyText.trim()) return;
    try {
      const data = await postAuthenticatedMessage(`/api/clubhouse/team-chat/${messageId}/reply`, {
        teamId: team.id,
        senderId: actingPlayer.id,
        text: teamReplyText,
      });
      onDatabaseUpdate(data);
      setTeamReplyText('');
      setStatusFeedback('');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Unable to send your reply.');
    }
  };

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dmText.trim() || !dmPeer) return;
    try {
      const data = await postAuthenticatedMessage('/api/clubhouse/dm', {
        fromPlayerId: actingPlayer.id,
        fromName: actingPlayer.name,
        toPlayerId: dmPeer.id,
        toName: dmPeer.name,
        text: dmText,
      });
      onDatabaseUpdate(data);
      setDmText('');
      setStatusFeedback('');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Unable to send your message.');
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const opts = pollOptionsText.split(',').map((s) => s.trim()).filter(Boolean);
    const res = await fetch('/api/clubhouse/polls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teamId: team.id,
        createdByPlayerId: actingPlayer.id,
        question: pollQuestion,
        createdByName: actingPlayer.name,
        options: opts,
      }),
    });
    if (res.ok) {
      onDatabaseUpdate(await res.json());
      setPollQuestion('');
    }
  };

  const handleVotePoll = async (pollId: string, optionId: string) => {
    const res = await fetch(`/api/clubhouse/polls/${pollId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId, playerId: actingPlayer.id }),
    });
    if (res.ok) onDatabaseUpdate(await res.json());
  };

  const handleVoteMotm = async (nomineeId: string) => {
    if (!lastFinalMatch) return;
    const res = await fetch('/api/clubhouse/motm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId: lastFinalMatch.id,
        teamId: team.id,
        voterPlayerId: actingPlayer.id,
        nomineePlayerId: nomineeId,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onDatabaseUpdate(data);
      setStatusFeedback('Man of the Match vote recorded!');
    } else {
      setStatusFeedback(data.error || 'Already voted');
    }
  };

  const handleSendOpponentMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLobbyMatch || !opponentMsgText.trim()) return;
    const res = await fetch('/api/opponent-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId: activeLobbyMatch.id,
        senderPlayerId: actingPlayer.id,
        senderName: actingPlayer.name,
        teamName: team.name,
        text: opponentMsgText,
        replyToMessageId: replyToMessageId || undefined,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onDatabaseUpdate(data);
      setOpponentMsgText('');
      setReplyToMessageId('');
    } else {
      setStatusFeedback(data.error || 'Could not send message');
    }
  };

  const handlePostRide = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/rides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leagueId: league.id,
          riderPlayerId: actingPlayer.id,
          riderPhone: rideRiderPhone,
          landmarkType: rideLandmarkType,
          landmarkName: rideLandmarkName,
          matchDate: nextMatch?.scheduledDate || 'Next Matchday',
          matchTime: rideMatchTime,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not post ride request.');
      onDatabaseUpdate(data);
      setRideLandmarkName('');
      setRideRiderPhone('');
      setStatusFeedback('Public landmark pickup pin posted to Ride Hub.');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Could not post ride request.');
    }
  };

  const handlePostSubRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (actingPlayer.registrationStatus !== 'Complete') {
      setStatusFeedback('Only players with completed registration can post sub requests.');
      return;
    }
    const match = teamSubMatches.find((entry) => entry.id === subMatchId);
    if (!match) {
      setStatusFeedback('Choose an upcoming match before posting a sub request.');
      return;
    }
    const positionsNeeded = (Object.entries(subPositionCounts) as [Player['position'], number][])
      .flatMap(([position, count]) => Array.from({ length: Math.max(0, Math.floor(count)) }, () => position));
    if (!positionsNeeded.length || positionsNeeded.length > 10) {
      setStatusFeedback('Choose between 1 and 10 substitutes and assign each a position.');
      return;
    }
    const token = await auth.getToken();
    if (!token) {
      auth.openSignIn();
      setStatusFeedback('Sign in with your team player account to post a sub request.');
      return;
    }
    setSubBusy(true);
    setStatusFeedback('');
    try {
      const response = await fetch('/api/subs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          leagueId: league.id,
          matchId: match.id,
          teamId: team.id,
          requestedByPlayerId: actingPlayer.id,
          positionsNeeded,
          subVisibility,
          subFee,
        }),
      });
      const data = (await response.json()) as LeagueDatabase & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not post the sub request.');
      onDatabaseUpdate(data);
      setSubPositionCounts({ GK: 0, DEF: 0, MID: 0, FWD: 0 });
      setStatusFeedback(
        positionsNeeded.length === 1
          ? 'Sub request posted. Eligible players can accept it in Community.'
          : `${positionsNeeded.length} sub requests posted for the selected match.`
      );
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Could not post the sub request.');
    } finally {
      setSubBusy(false);
    }
  };

  const respondToRosterApplication = async (
    application: LeagueDatabase['teamInvites'][number],
    decision: 'accept' | 'decline'
  ) => {
    try {
      const token = await auth.getToken();
      if (!token) {
        auth.openSignIn();
        throw new Error('Sign in with the verified captain account to review applications.');
      }
      const response = await fetch(`/api/roster-applications/${application.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ decision }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not review this application.');
      onDatabaseUpdate(data.db);
      setStatusFeedback(
        decision === 'accept'
          ? application.feeDue
            ? `Approved ${application.invitedName}; a secure payment invitation was emailed.`
            : `${application.invitedName} joined as a replacement.`
          : `Declined ${application.invitedName}'s replacement application.`
      );
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Could not review this application.');
    }
  };

  const rank = standings.find((s) => s.teamId === team.id)?.rank ?? 1;
  const balanceDue = Math.max(0, Math.round((team.totalFee - team.amountPaid) * 100) / 100);
  const startTeamBalanceCheckout = async () => {
    if (!auth.isSignedIn) {
      auth.openSignIn();
      setStatusFeedback('Sign in with the verified team captain account to pay the team balance.');
      return;
    }
    if (!auth.emailVerified) {
      setStatusFeedback('Verify the team captain account email before paying the team balance.');
      return;
    }
    setBalancePaymentBusy(true);
    setStatusFeedback('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const response = await fetch(`/api/teams/${encodeURIComponent(team.id)}/balance-checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not start secure balance payment.');
      if (typeof result.checkoutUrl === 'string') {
        window.location.assign(result.checkoutUrl);
        return;
      }
      if (result.complete) {
        setStatusFeedback('The team balance is already paid.');
        return;
      }
      throw new Error('The payment provider did not return a checkout link.');
    } catch (error) {
      setStatusFeedback(error instanceof Error ? error.message : 'Could not start secure balance payment.');
    } finally {
      setBalancePaymentBusy(false);
    }
  };
  const splitLink = `${window.location.origin}/?join=${team.splitPayCode}`;
  const perPlayerSplit = Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100;
  const perCurrentRosterSplit = Math.round((team.totalFee / Math.max(1, roster.length)) * 100) / 100;
  const maxRosterCount = getEffectiveTeamCaps(team, league).rosterCap;
  const teamGamesRemaining = db.matches.filter(
    (match) =>
      match.leagueId === league.id &&
      match.status === 'Scheduled' &&
      (match.stage === 'Regular' || match.stage === 'Group') &&
      (match.homeTeamId === team.id || match.awayTeamId === team.id)
  ).length;
  const teamRosterOpenings = (db.rosterOpenings || []).filter(
    (opening) => opening.teamId === team.id && opening.status === 'Open'
  );
  const alreadyPostedSlots = teamRosterOpenings.reduce(
    (total, opening) =>
      total +
      Math.max(
        0,
        (opening.playersNeeded ?? 1) -
          (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0))
      ),
    0
  );
  const pendingNonOpeningInvites = db.teamInvites.filter(
    (invite) =>
      invite.teamId === team.id &&
      (!invite.rosterOpeningId ||
        !teamRosterOpenings.some((opening) => opening.id === invite.rosterOpeningId)) &&
      (invite.status === 'Pending' || invite.status === 'Payment Pending')
  ).length;
  const openSlots = Math.max(
    0,
    maxRosterCount - roster.length - alreadyPostedSlots - pendingNonOpeningInvites
  );
  const inviteableRosterOpenings = teamRosterOpenings.filter((opening) => {
    const pendingInvites = db.teamInvites.filter(
      (invite) =>
        (invite.source === 'open-roster' || invite.source === 'open-roster-application') &&
        invite.rosterOpeningId === opening.id &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    ).length;
    return (
      teamGamesRemaining >= 4 &&
      (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + pendingInvites <
        Math.max(1, opening.playersNeeded ?? 1)
    );
  });
  const selectedRosterOpening =
    inviteableRosterOpenings.find((opening) => opening.id === rosterInviteOpeningId) ||
    inviteableRosterOpenings[0];
  const completedTeamMatches = db.matches
    .filter(
      (match) =>
        match.leagueId === league.id &&
        match.status === 'Final' &&
        (match.stage === 'Regular' || match.stage === 'Group') &&
        (match.homeTeamId === team.id || match.awayTeamId === team.id)
    )
    .sort((left, right) => right.week - left.week);
  const inactiveReplacementPlayers = roster.filter((player) => {
    if (player.id === actingPlayer.id) return false;
    const neverPlayedAfterWeekOne = player.gamesPlayed === 0 && completedTeamMatches.length >= 1;
    const missedLatestTwo = completedTeamMatches.length >= 2 &&
      completedTeamMatches.slice(0, 2).every(
        (match) => !db.rsvps.some((rsvp) => rsvp.matchId === match.id && rsvp.playerId === player.id)
      );
    return neverPlayedAfterWeekOne || missedLatestTwo;
  });
  const replacementSlots = replacementPlayerId ? 1 : 0;
  const requestableRosterSlots = Math.max(0, openSlots + replacementSlots);
  const pendingRosterApplications = db.teamInvites.filter(
    (invite) =>
      invite.teamId === team.id &&
      invite.source === 'open-roster-application' &&
      invite.status === 'Pending'
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 pb-24 space-y-6">
      {/* Header Switchers */}
      <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-emerald-400">
              Team Locker Room, Opponent Match Lobby & Team Roster Management
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-0.5">
              {team.name} Clubhouse
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {league.name} · Rank #{rank} · Signed in as:{' '}
              <span className="text-white font-semibold">{actingPlayer.name}</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {accountRoleLabel && (
              <span className="inline-flex min-h-[42px] items-center rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
                {accountRoleLabel}
              </span>
            )}
            {userTeams.length > 1 && (
              <select
                aria-label="Select your team"
                value={team.id}
                onChange={(event) => onSelectTeam(event.target.value)}
                className="min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-medium text-white"
              >
                {userTeams.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            )}

          </div>
        </div>

        <div className="scrollbar-hidden flex items-center gap-2 overflow-x-auto pt-2 border-t border-white/10">
          {[
            { id: 'locker' as const, label: 'Locker Room & RSVP', icon: <MessageSquare className="h-4 w-4" /> },
            { id: 'sub-request' as const, label: 'Request a Sub', icon: <UserPlus className="h-4 w-4" /> },
            { id: 'press' as const, label: 'Post-Match Press', icon: <Award className="h-4 w-4" /> },
            { id: 'honors' as const, label: 'Board & Badges', icon: <Sparkles className="h-4 w-4" /> },
            { id: 'opponent' as const, label: 'Opponent Match Lobby', icon: <Shield className="h-4 w-4" /> },
            { id: 'roster' as const, label: 'Team Roster & Fees', icon: <Users className="h-4 w-4" /> },
            { id: 'studio' as const, label: 'Team Studio & QR', icon: <Palette className="h-4 w-4" /> },
          ]
            .filter((tab) =>
              !['studio', 'sub-request'].includes(tab.id) || isActingRosterCaptain
            )
            .map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-white/10 bg-[#090D12] text-slate-300 hover:text-white'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      <section
        aria-labelledby="clubhouse-teammates-heading"
        className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 id="clubhouse-teammates-heading" className="font-display text-xl font-bold text-white">
              Teammates
            </h2>
            <p className="mt-1 text-xs text-slate-400">{team.name} roster · {roster.length} players</p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {roster.map((teammate) => (
            <article
              key={teammate.id}
              className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090D12] px-4 py-3"
            >
              <span className="truncate text-sm font-semibold text-white">{teammate.name}</span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {teammate.isCaptain ? `Captain · ${teammate.position}` : teammate.position}
              </span>
            </article>
          ))}
        </div>
      </section>

      {subTab === 'sub-request' && isActingRosterCaptain && (
        <section className="max-w-3xl rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-xl font-bold text-white">Request a Sub</h2>
            <p className="mt-1 text-sm text-slate-400">
              Choose the positions needed, then decide whether only league players or verified players across Ball Out can apply.
            </p>
            {actingPlayer.registrationStatus !== 'Complete' && (
              <p className="mt-2 text-xs text-amber-300">
                Complete your player registration payment before posting a sub request.
              </p>
            )}
          </div>
          <form onSubmit={handlePostSubRequest} className="space-y-4">
            <label className="block text-xs font-semibold text-slate-300">
              Match
              <select
                required
                value={subMatchId}
                onChange={(event) => setSubMatchId(event.target.value)}
                disabled={!teamSubMatches.length}
                className="mt-1.5 block min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white disabled:opacity-60"
              >
                {teamSubMatches.length ? teamSubMatches.map((match) => (
                  <option key={match.id} value={match.id}>
                    {match.scheduledDate} · {match.homeTeamName} vs {match.awayTeamName}
                  </option>
                )) : <option value="">No upcoming matches permitted by the host settings</option>}
              </select>
            </label>
            <fieldset className="rounded-xl border border-white/10 p-3">
              <legend className="px-1 text-xs font-semibold text-slate-300">Subs needed by position</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                  <label key={position} className="text-xs font-semibold text-slate-300">
                    {position}
                    <input
                      type="number"
                      min="0"
                      max="10"
                      value={subPositionCounts[position]}
                      onChange={(event) => setSubPositionCounts((counts) => ({
                        ...counts,
                        [position]: Number(event.target.value),
                      }))}
                      className="mt-1.5 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-xs font-semibold text-slate-300">
              Who can see this request?
              <select
                value={subVisibility}
                onChange={(event) => setSubVisibility(event.target.value as typeof subVisibility)}
                className="mt-1.5 block min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
              >
                <option value="league-only">League-only — registered players and free agents in this league</option>
                <option value="open-network" disabled={!league?.allowCrossLeagueSubs}>
                  Open Network — verified players across Ball Out{!league?.allowCrossLeagueSubs ? ' (disabled by host)' : ''}
                </option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              Sub fee
              <select
                value={subFee}
                onChange={(event) => setSubFee(event.target.value as typeof subFee)}
                className="mt-1.5 block min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
              >
                <option value="Free to Sub">Free to Sub</option>
                <option value="$10 Drop-In Sub Fee">$10 Drop-In Sub Fee</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={
                  subBusy ||
                  !teamSubMatches.length ||
                  actingPlayer.registrationStatus !== 'Complete' ||
                  (subVisibility === 'open-network' && !league?.allowCrossLeagueSubs) ||
                  Object.values(subPositionCounts).reduce((total, count) => total + count, 0) < 1 ||
                  Object.values(subPositionCounts).reduce((total, count) => total + count, 0) > 10
                }
                className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
              >
                {subBusy ? 'Posting…' : 'Post Sub Request'}
              </button>
              <button
                type="button"
                onClick={() => onGoToCommunity('subs')}
                className="min-h-11 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 hover:text-white cursor-pointer"
              >
                View Community Sub Requests
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 1: LOCKER ROOM, RSVP, POLLS, DMs & MOTM */}
      {subTab === 'locker' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Matchday RSVP + Kit Check + Polls + MOTM */}
          <div className="lg:col-span-5 space-y-6">
            {nextMatch && (() => {
              const nextClock = computeMatchClockBreakdown(
                nextMatch.scheduledTime,
                nextMatch.firstHalfMins ?? 25,
                nextMatch.halftimeMins ?? 5,
                nextMatch.secondHalfMins ?? 25
              );
              return (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-emerald-400">
                      Next Matchday Card · Assigned Field: {nextMatch.fieldNumber}
                    </div>
                    <h2 className="font-display text-2xl font-bold text-white mt-0.5">
                      {team.name} vs {opponentTeam?.name || 'Opponent'}
                    </h2>
                    <div className="text-xs text-slate-400 mt-0.5 font-mono-num">
                      {nextMatch.scheduledDate} · {nextClock.timelineLabel}
                    </div>
                  </div>
                </div>

                {/* Jersey / Kit Check */}
                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3 flex items-center justify-between text-xs">
                  <span>
                    Your Kit: <strong className="text-white">{team.kitColorName || 'Home'}</strong>
                  </span>
                  <span className="text-slate-600">|</span>
                  <span>
                    Opponent: <strong className="text-white">{opponentTeam?.kitColorName || 'Away'}</strong>
                  </span>
                </div>

                {/* 1-Tap RSVP */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">1-Tap Game Day RSVP</span>
                    <span className="font-mono-num text-emerald-400">{inCount} Marked IN</span>
                  </div>
                  {rsvpOpen ? (
                    <div className="grid grid-cols-3 gap-2">
                      {(['IN', 'MAYBE', 'OUT'] as const).map((st) => {
                        const current = matchRsvps.find((r) => r.playerId === actingPlayer.id)?.status;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleRsvp(st)}
                            className={`min-h-[42px] rounded-lg border text-xs font-bold cursor-pointer ${
                              current === st
                                ? st === 'IN'
                                  ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                  : st === 'MAYBE'
                                  ? 'border-amber-400 bg-amber-400 text-slate-950'
                                  : 'border-rose-500 bg-rose-500 text-white'
                                : 'border-white/15 bg-[#090D12] text-slate-300 hover:bg-white/5'
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs text-slate-400">
                      Match check-in opens {rsvpOpensAt?.toLocaleDateString()} — the day after your previous game.
                    </p>
                  )}
                </div>

                {/* Low Attendance Captain Warning */}
                {lowAttendanceAlert && (
                  <div className="rounded-xl border border-amber-400/35 bg-amber-400/10 p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        Low RSVP Alert: Only <strong>{inCount}</strong> players marked IN. Request a 4-Game Loan or Emergency Sub before kickoff.
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSubTab('sub-request')}
                        className="rounded-md bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                      >
                        Post Sub Request
                      </button>
                      <button
                        type="button"
                        onClick={() => onGoToMarket('board', league.id, actingPlayer.id)}
                        className="rounded-md border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        Request 4-Game Loan
                      </button>
                    </div>
                  </div>
                )}

                {/* Calendar Sync & Maps Directions */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={downloadCalendarIcs}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    <CalendarPlus className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Sync Calendar</span>
                  </button>
                  <a
                    href={venue?.mapsUrl || `https://maps.google.com/?q=${encodeURIComponent(league.locationName)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
                  >
                    <MapPin className="h-3.5 w-3.5 text-amber-400" />
                    <span>Field Directions</span>
                  </a>
                </div>
              </div>
              );
            })()}

            {/* Post-Match MOTM Voting */}
            {lastFinalMatch && (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-400" />
                  <h3 className="font-display text-xl font-bold text-white">
                    Post-Match Man of the Match Vote
                  </h3>
                </div>
                <p className="text-xs text-slate-400">
                  Vote for your standout teammate from {lastFinalMatch.homeTeamName} vs {lastFinalMatch.awayTeamName}.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {roster.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleVoteMotm(p.id)}
                      className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-left text-xs text-white hover:border-amber-400/40 cursor-pointer"
                    >
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-[11px] text-amber-300 font-mono-num">
                        {p.motmAwards ?? 0} MOTM
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Private Team Group Chat & 1-on-1 DMs */}
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 flex flex-col h-[380px]">
              <div className="border-b border-white/10 pb-3 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    {team.name} Private Locker Room Chat
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Reply to any team message. There is no message or reply count limit.
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-3">
                {teamChat.map((m) => (
                  <div key={m.id} className="rounded-xl border border-white/5 bg-[#090D12] p-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-emerald-400">{m.senderName}</span>
                      <span className="font-mono-num">
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-100 mt-1">{m.text}</p>
                    {m.replies?.map((reply) => (
                      <div key={reply.id} className="ml-4 mt-2 rounded-lg border-l-2 border-emerald-400/40 bg-[#111821] px-3 py-2">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span className="font-semibold text-emerald-300">{reply.senderName}</span>
                          <span>{new Date(reply.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-200">{reply.text}</p>
                      </div>
                    ))}
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingToTeamMessageId((current) => current === m.id ? '' : m.id);
                          setTeamReplyText('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-emerald-400/40 hover:text-white"
                      >
                        <MessageSquare className="h-3 w-3" />
                        Reply{m.replies?.length ? ` (${m.replies.length})` : ''}
                      </button>
                      {replyingToTeamMessageId === m.id && (
                        <form onSubmit={(event) => void handleReplyToTeamMessage(event, m.id)} className="mt-2 flex gap-2">
                          <input
                            type="text"
                            required
                            maxLength={500}
                            aria-label={`Reply to ${m.senderName}'s message`}
                            placeholder={`Reply to ${m.senderName}…`}
                            value={teamReplyText}
                            onChange={(event) => setTeamReplyText(event.target.value)}
                            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950"
                          >
                            <Send className="h-3 w-3" />
                            Reply
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendTeamMsg} className="flex gap-2 pt-3 border-t border-white/10">
                <input
                  type="text"
                  placeholder={`Message ${team.name} locker room…`}
                  value={teamMsgText}
                  onChange={(e) => setTeamMsgText(e.target.value)}
                  className="flex-1 min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>

          </div>
        </div>
      )}

      {subTab === 'press' && (
        <div className="space-y-5">
          {!lastFinalMatch ? (
            <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center text-sm text-slate-400">
              Captain statements and player reactions will appear after your first completed match.
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
                <div>
                  <div className="text-xs font-semibold text-emerald-400">FULL-TIME PRESS CONFERENCE</div>
                  <h2 className="mt-1 font-display text-xl font-bold text-white">
                    {lastFinalMatch.homeTeamName} {lastFinalMatch.homeScore} – {lastFinalMatch.awayScore} {lastFinalMatch.awayTeamName}
                  </h2>
                  <p className="text-xs text-slate-400">{lastFinalMatch.scheduledDate}</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {[lastFinalMatch.homeTeamId, lastFinalMatch.awayTeamId].map((matchTeamId) => {
                    const teamPress = (db.pressConferences || []).find(
                      (press) => press.matchId === lastFinalMatch.id && press.teamId === matchTeamId
                    );
                    const matchTeam = db.teams.find((entry) => entry.id === matchTeamId);
                    return (
                      <div key={matchTeamId} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
                        <div className="text-xs font-semibold text-white">{matchTeam?.name || 'Team'}</div>
                        {teamPress ? (
                          <blockquote className="mt-2 text-sm text-slate-300">
                            “{teamPress.statement}”
                            <footer className="mt-2 text-[11px] text-slate-500">— {teamPress.captainName}, Captain</footer>
                          </blockquote>
                        ) : (
                          <p className="mt-2 text-xs text-slate-500">No captain statement yet.</p>
                        )}
                      </div>
                    );
                  })}
                </div>
                {actingPlayer.isCaptain && (
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      try {
                        const response = await fetch(`/api/matches/${lastFinalMatch.id}/press-conference`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            teamId: team.id,
                            captainId: actingPlayer.id,
                            statement: pressStatement,
                          }),
                        });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.error || 'Could not post statement.');
                        onDatabaseUpdate(data);
                        setStatusFeedback('Your post-match statement is published.');
                      } catch (error) {
                        setStatusFeedback(error instanceof Error ? error.message : 'Could not post statement.');
                      }
                    }}
                    className="space-y-2"
                  >
                    <label className="block text-xs font-semibold text-white" htmlFor="press-statement">
                      Your captain’s statement
                    </label>
                    <textarea
                      id="press-statement"
                      maxLength={500}
                      required
                      value={
                        pressStatement ||
                        (db.pressConferences || []).find(
                          (press) => press.matchId === lastFinalMatch.id && press.teamId === team.id
                        )?.statement ||
                        ''
                      }
                      onChange={(event) => setPressStatement(event.target.value)}
                      placeholder="How did your team feel about the match?"
                      className="min-h-24 w-full rounded-lg border border-white/15 bg-[#090D12] p-3 text-sm text-white"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
                    >
                      Publish / Update Statement
                    </button>
                  </form>
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                <h3 className="font-display text-lg font-bold text-white">Player Reactions</h3>
                <p className="mt-1 text-xs text-slate-400">Players from either team can leave positive or negative feedback on the post-match press.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {(['👍', '👎', '🔥', '👏', '💪', '😮', '❤️'] as const).map((emoji) => {
                    const reactions = (db.matchReactions || []).filter(
                      (reaction) => reaction.matchId === lastFinalMatch.id && reaction.emoji === emoji
                    );
                    const current = reactions.some((reaction) => reaction.playerId === actingPlayer.id);
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={async () => {
                          try {
                            const response = await fetch(`/api/matches/${lastFinalMatch.id}/reactions`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ playerId: actingPlayer.id, emoji }),
                            });
                            const data = await response.json();
                            if (!response.ok) throw new Error(data.error || 'Could not save reaction.');
                            onDatabaseUpdate(data);
                          } catch (error) {
                            setStatusFeedback(error instanceof Error ? error.message : 'Could not save reaction.');
                          }
                        }}
                        className={`rounded-lg border px-3 py-2 text-sm ${
                          current ? 'border-amber-400 bg-amber-400/15' : 'border-white/10 bg-[#090D12]'
                        }`}
                        aria-label={`${emoji === '👍' ? 'Positive' : emoji === '👎' ? 'Negative' : 'React'} ${emoji}, ${reactions.length} reactions`}
                        title={emoji === '👍' ? 'Good reaction' : emoji === '👎' ? 'Bad reaction' : undefined}
                      >
                        {emoji} {reactions.length}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'honors' && (() => {
        const unclaimedFinal =
          lastFinalMatch &&
          !(db.teamAchievements || []).some(
            (achievement) =>
              achievement.teamId === team.id && achievement.matchId === lastFinalMatch.id
          );
        const objectiveMatch = unclaimedFinal ? lastFinalMatch : nextMatch || lastFinalMatch;
        const standingsBeforeMatch = objectiveMatch
          ? computeStandings(
              league.id,
              db.teams,
              db.matches.filter((match) => match.id !== objectiveMatch.id)
            )
          : standings;
        const objectiveRank = standingsBeforeMatch.find((row) => row.teamId === team.id)?.rank ?? 99;
        const teamScore = objectiveMatch
          ? objectiveMatch.homeTeamId === team.id
            ? objectiveMatch.homeScore ?? 0
            : objectiveMatch.awayScore ?? 0
          : 0;
        const opponentScore = objectiveMatch
          ? objectiveMatch.homeTeamId === team.id
            ? objectiveMatch.awayScore ?? 0
            : objectiveMatch.homeScore ?? 0
          : 0;
        const objectiveTitle =
          team.seasonObjectiveTitle ||
          (objectiveRank <= 3 ? 'Champions Standard' : objectiveRank >= 8 ? 'Climb the Table' : 'Build Momentum');
        const objectiveMet =
          objectiveMatch?.status === 'Final' &&
          (objectiveTitle === 'Champions Standard'
            ? teamScore > opponentScore
            : objectiveTitle === 'Climb the Table'
              ? teamScore >= 1
              : teamScore >= opponentScore);
        const existingAchievement = objectiveMatch
          ? (db.teamAchievements || []).find(
              (achievement) =>
                achievement.teamId === team.id && achievement.matchId === objectiveMatch.id
            )
          : undefined;
        const objectiveDescription =
          team.seasonObjectiveDescription ||
          (objectiveTitle === 'Champions Standard'
            ? 'Win your match to maintain the top-three standard.'
            : objectiveTitle === 'Climb the Table'
              ? 'Score at least one goal to start climbing the table.'
              : 'Earn at least one point with a draw or win.');
        const finalRank = standings.find((row) => row.teamId === team.id)?.rank;
        const seasonMatches = db.matches.filter((match) => match.leagueId === league.id);
        const seasonEndDate = seasonMatches
          .map((match) => match.scheduledDate)
          .sort()
          .at(-1);
        const seasonStart = league.startDate || 'Start date TBD';
        const seasonEnd = seasonEndDate || 'End date TBD';
        const milestoneGames = [1, 10, 20, 30, 40, 50];
        return (
          <div className="space-y-5">
            <div className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                    {team.name} Board Objective
                  </div>
                  <h2 className="mt-1 font-display text-xl font-bold text-white">{objectiveTitle}</h2>
                  <p className="mt-1 text-sm text-slate-300">{objectiveDescription}</p>
                </div>
                {league.status === 'COMPLETED' && finalRank && finalRank <= 3 && (
                  <Trophy className={`h-7 w-7 ${finalRank === 1 ? 'text-amber-300' : finalRank === 2 ? 'text-slate-300' : 'text-orange-400'}`} />
                )}
              </div>
              {objectiveMatch ? (
                <>
                  <div className="text-xs text-slate-400">
                    {objectiveMatch.homeTeamName} {objectiveMatch.status === 'Final' ? `${objectiveMatch.homeScore} – ${objectiveMatch.awayScore}` : 'vs'} {objectiveMatch.awayTeamName}
                    {' · '}Season challenge
                    {team.objectiveUpdatedForTransferWeek
                      ? ` · Updated at transfer window opening (Week ${team.objectiveUpdatedForTransferWeek})`
                      : ` · Position-based refresh when the transfer window opens (Week ${league.transferWindowOpenWeek ?? 1})`}
                  </div>
                  {existingAchievement ? (
                    <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-200">
                      Badge earned: {existingAchievement.badge} · {existingAchievement.points} points
                    </div>
                  ) : objectiveMet ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const response = await fetch(`/api/teams/${team.id}/objectives/claim`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ matchId: objectiveMatch.id, playerId: actingPlayer.id }),
                          });
                          const data = await response.json();
                          if (!response.ok) throw new Error(data.error || 'Could not claim objective.');
                          onDatabaseUpdate(data);
                          setStatusFeedback('Board objective completed — team badge and 50 points awarded.');
                        } catch (error) {
                          setStatusFeedback(error instanceof Error ? error.message : 'Could not claim objective.');
                        }
                      }}
                      className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
                    >
                      Complete Objective &amp; Claim Badge
                    </button>
                  ) : (
                    <div className="text-xs text-slate-400">
                      {objectiveMatch.status === 'Final'
                        ? 'Objective not achieved this match. Your season challenge stays the same until the transfer-window refresh.'
                        : 'Objective progress is recorded when the match result is final.'}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400">Your next board objective will appear when the schedule is published.</p>
              )}
            </div>

            {league.status === 'COMPLETED' && finalRank && (
              <div className="rounded-2xl border border-amber-400/25 bg-[#111821] p-5">
                <div className="flex items-center gap-3">
                  {finalRank <= 3 && (
                    <Trophy
                      className={`h-7 w-7 ${
                        finalRank === 1 ? 'text-amber-300' : finalRank === 2 ? 'text-slate-300' : 'text-orange-400'
                      }`}
                      aria-label={`Trophy for ${finalRank}${finalRank === 1 ? 'st' : finalRank === 2 ? 'nd' : 'rd'} place`}
                    />
                  )}
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-amber-300">
                      {league.name} Season Finish
                    </div>
                    <div className="mt-1 text-sm font-bold text-white">
                      Position #{finalRank}{finalRank <= 3 ? ' · Trophy earned' : ''}
                    </div>
                    <div className="text-xs text-slate-400">{seasonStart} – {seasonEnd}</div>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
              <h3 className="font-display text-lg font-bold text-white">Player Milestone Badges</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {roster.map((player) => {
                  const earnedMilestones = milestoneGames.filter((games) => player.gamesPlayed >= games);
                  return (
                    <div key={player.id} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
                      <div className="font-semibold text-white">{player.name}</div>
                      <div className="mt-1 text-xs text-slate-400">{player.gamesPlayed} games played</div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {earnedMilestones.length ? earnedMilestones.map((games) => (
                          <span key={games} className="rounded bg-amber-400/10 px-2 py-1 text-[10px] font-semibold text-amber-200">
                            {games === 1 ? 'First Game' : `${games} Games`}
                          </span>
                        )) : (
                          <span className="text-[10px] text-slate-500">First-game badge is next</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {(db.teamAchievements || []).filter((achievement) => achievement.teamId === team.id).length > 0 && (
                <div className="border-t border-white/10 pt-4">
                  <h4 className="text-xs font-semibold text-white">Team Reward Badges</h4>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(db.teamAchievements || [])
                      .filter((achievement) => achievement.teamId === team.id)
                      .map((achievement) => (
                        <span key={achievement.id} className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                          {achievement.badge} · {achievement.points} pts
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 2: OPPONENT MATCHDAY CHAT ("PRE-GAME LOBBY") */}
      {subTab === 'opponent' && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Opponent Matchday Chat ("Pre-Game Lobby")
              </h2>
              <p className="text-xs text-slate-400">
                Shared lobby unlocked 48h before kickoff to confirm jersey colors, coordinate late arrivals, and share post-game GG.
              </p>
            </div>
            <select
              value={activeLobbyMatch?.id || ''}
              onChange={(e) => setSelectedLobbyMatchId(e.target.value)}
              className="min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
            >
              {lobbyMatches.map((m) => (
                <option key={m.id} value={m.id}>
                  Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName}
                </option>
              ))}
            </select>
          </div>

          {activeLobbyMatch ? (
            <>
              <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-slate-400">Fixture: </span>
                  <strong className="text-white">
                    {activeLobbyMatch.homeTeamName} vs {activeLobbyMatch.awayTeamName}
                  </strong>
                  <span className="text-slate-500 ml-2">
                    ({activeLobbyMatch.fieldNumber} · {activeLobbyMatch.scheduledDate} {activeLobbyMatch.scheduledTime})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {[team, lobbyOpponentTeam].filter(Boolean).map((matchTeam) => (
                    <span key={matchTeam!.id} className="inline-flex items-center gap-1.5 text-slate-300">
                      <span className="h-3 w-3 rounded-sm border border-white/20" style={{ backgroundColor: matchTeam!.kitColor }} />
                      {matchTeam!.name}: {matchTeam!.kitColorName || matchTeam!.kitColor}
                    </span>
                  ))}
                  {kitsClash ? (
                    <span className="font-semibold text-rose-300">Possible kit clash — message the opponent.</span>
                  ) : (
                    <span className="font-semibold text-emerald-400">Kits look distinct.</span>
                  )}
                </div>
              </div>

              <div className="space-y-3 max-h-80 overflow-y-auto">
                {lobbyMessages.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4">
                    No messages in this match lobby yet. Confirm your jersey colors below!
                  </p>
                ) : (
                  lobbyMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className="rounded-xl border border-white/10 bg-[#090D12] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                      <div>
                        {msg.replyToMessageId && (
                          <div className="mb-1 rounded border-l-2 border-emerald-500/60 bg-white/[0.03] px-2 py-1 text-[11px] text-slate-400">
                            Replying to: {lobbyMessages.find((entry) => entry.id === msg.replyToMessageId)?.text || 'Earlier message'}
                          </div>
                        )}
                        <div className="text-xs">
                          <span className="font-bold text-white">{msg.senderName}</span>
                          <span className="text-emerald-400 ml-1.5">({msg.teamName})</span>
                          {msg.reported && (
                            <span className="ml-2 text-rose-400 font-semibold">[Reported]</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-200 mt-1">{msg.text}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          title="Reply to this message"
                          onClick={() => setReplyToMessageId(msg.id)}
                          className="rounded px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/10"
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          title="Report message"
                          onClick={async () => {
                            const r = await fetch(`/api/opponent-chat/${msg.id}/report`, { method: 'POST' });
                            if (r.ok) onDatabaseUpdate(await r.json());
                          }}
                          className="p-1.5 rounded hover:bg-white/10 text-slate-400 hover:text-amber-400 cursor-pointer"
                        >
                          <Flag className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Mute player"
                          onClick={async () => {
                            const r = await fetch('/api/opponent-chat/mute', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ playerId: msg.senderPlayerId }),
                            });
                            if (r.ok) {
                              onDatabaseUpdate(await r.json());
                              setStatusFeedback(`Muted ${msg.senderName} in Matchday Lobby.`);
                            }
                          }}
                          className="p-1.5 rounded hover:bg-white/10 text-slate-400 hover:text-rose-400 cursor-pointer"
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendOpponentMsg} className="space-y-2">
                {activeReply && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs">
                    <span className="truncate text-slate-300">
                      Replying to {activeReply.senderName}: {activeReply.text}
                    </span>
                    <button type="button" onClick={() => setReplyToMessageId('')} className="text-slate-400 hover:text-white">
                      Cancel
                    </button>
                  </div>
                )}
                <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Confirm kit colors, delay alerts, or say GG…"
                  value={opponentMsgText}
                  onChange={(e) => setOpponentMsgText(e.target.value)}
                  className="flex-1 min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Send to Lobby
                </button>
                </div>
              </form>
            </>
          ) : (
            <p className="text-sm text-slate-400">No matches scheduled for this squad yet.</p>
          )}
        </div>
      )}

      {/* TAB 3: RIDE HUB (SAFE PUBLIC CARPOOL MATCHER) */}
      {subTab === 'rides' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePostRide}
            className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4 self-start"
          >
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Post Safe Public Pickup Pin
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Never enter home addresses. Pin a public gas station, subway/GO station, bus stop, or plaza.
              </p>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Public Landmark Type</label>
              <select
                value={rideLandmarkType}
                onChange={(e) => setRideLandmarkType(e.target.value as RideRequest['landmarkType'])}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              >
                <option value="Subway / GO Station">Subway / GO Station</option>
                <option value="Gas Station">Gas Station (Petro-Canada, Esso, Shell)</option>
                <option value="Bus Stop">Bus Stop</option>
                <option value="Plaza / Tim Hortons">Plaza / Tim Hortons</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Public Landmark Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Esso — Queen & Spadina"
                value={rideLandmarkName}
                onChange={(e) => setRideLandmarkName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Your phone number</label>
              <input
                type="tel"
                required
                autoComplete="tel"
                value={rideRiderPhone}
                onChange={(e) => setRideRiderPhone(e.target.value)}
                placeholder="Shared after a driver accepts"
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Match Kickoff Time</label>
              <input
                type="text"
                value={rideMatchTime}
                onChange={(e) => setRideMatchTime(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[42px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              Drop Public Pickup Pin
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {db.rides.filter((ride) => ride.leagueId === league.id).map((ride) => (
              <div
                key={ride.id}
                className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-emerald-400">
                      {ride.landmarkType} · {ride.detourEstimate}
                    </div>
                    <h3 className="font-display text-xl font-bold text-white">
                      {ride.landmarkName}
                    </h3>
                    <div className="text-xs text-slate-400">
                      Rider: {ride.riderName} ({ride.riderTeamName}) · Heading to {ride.venueName} ({ride.matchTime})
                    </div>
                  </div>
                  <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300 self-start">
                    {ride.status}
                  </span>
                </div>

                {ride.status === 'Open' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <select
                      value={rideSeatMap[ride.id] || 2}
                      onChange={(e) =>
                        setRideSeatMap((prev) => ({ ...prev, [ride.id]: Number(e.target.value) }))
                      }
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-1.5 text-xs text-white"
                    >
                      {[1, 2, 3, 4].map((s) => (
                        <option key={s} value={s}>{s} Seats Open</option>
                      ))}
                    </select>
                    <select
                      value={rideCostMap[ride.id] || 'Free Lift'}
                      onChange={(e) =>
                        setRideCostMap((prev) => ({
                          ...prev,
                          [ride.id]: e.target.value as 'Free Lift' | 'Split Gas ($5)',
                        }))
                      }
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="Free Lift">Free Lift</option>
                      <option value="Split Gas ($5)">Split Gas ($5)</option>
                    </select>
                    <input
                      type="tel"
                      autoComplete="tel"
                      required
                      value={rideDriverPhoneMap[ride.id] || ''}
                      onChange={(event) =>
                        setRideDriverPhoneMap((previous) => ({
                          ...previous,
                          [ride.id]: event.target.value,
                        }))
                      }
                      placeholder="Your phone (shared on accept)"
                      className="min-w-40 flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (actingPlayer.id === ride.riderPlayerId) {
                          setStatusFeedback('You cannot accept your own ride request. Another player can accept it.');
                          return;
                        }
                        try {
                          const res = await fetch(`/api/rides/${ride.id}/accept`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              driverPlayerId: actingPlayer.id,
                              driverPhone: rideDriverPhoneMap[ride.id],
                              seatsAvailable: rideSeatMap[ride.id] || 2,
                              costOption: rideCostMap[ride.id] || 'Free Lift',
                            }),
                          });
                          const data = await res.json();
                          if (!res.ok) throw new Error(data.error || 'Could not accept this ride.');
                          onDatabaseUpdate(data);
                        } catch (error) {
                          setStatusFeedback(error instanceof Error ? error.message : 'Could not accept this ride.');
                        }
                      }}
                      className="min-h-[36px] rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                    >
                      {actingPlayer.id === ride.riderPlayerId ? 'Your Ride Request' : 'Accept Pickup'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-white/10">
                    {(actingPlayer.id === ride.riderPlayerId || actingPlayer.id === ride.driverPlayerId) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs">
                        {ride.riderPhone && (
                          <a href={`tel:${ride.riderPhone}`} className="text-emerald-200 hover:underline">
                            Rider: {ride.riderPhone}
                          </a>
                        )}
                        {ride.driverPhone && (
                          <a href={`tel:${ride.driverPhone}`} className="text-emerald-200 hover:underline">
                            Driver: {ride.driverPhone}
                          </a>
                        )}
                        <span className="basis-full text-[10px] text-slate-400">
                          Contact numbers are shared after acceptance for pickup coordination.
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300">
                        Driver: <strong className="text-white">{ride.driverName}</strong> ·{' '}
                        {ride.seatsAvailable} seats ·{' '}
                        <span className="text-amber-300">{ride.costOption}</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(['On My Way', 'At Pickup Spot', 'Picked Up'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/rides/${ride.id}/status`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: st }),
                              });
                              if (res.ok) onDatabaseUpdate(await res.json());
                            }}
                            className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              ride.status === st
                                ? 'bg-emerald-500 text-slate-950'
                                : 'border border-white/15 bg-[#090D12] text-slate-300'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Carpool Mini-Chat */}
                    <div className="space-y-1.5">
                      {ride.messages.map((m) => (
                        <div key={m.id} className="rounded bg-[#090D12] px-3 py-1.5 text-xs">
                          <span className="font-semibold text-emerald-400">{m.senderName}: </span>
                          <span className="text-slate-200">{m.text}</span>
                        </div>
                      ))}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Quick carpool note (e.g. 5 mins away)…"
                          value={rideChatInputs[ride.id] || ''}
                          onChange={(e) =>
                            setRideChatInputs((prev) => ({ ...prev, [ride.id]: e.target.value }))
                          }
                          className="flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const txt = rideChatInputs[ride.id];
                            if (!txt?.trim()) return;
                            const res = await fetch(`/api/rides/${ride.id}/message`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ senderName: actingPlayer.name, text: txt }),
                            });
                            if (res.ok) {
                              onDatabaseUpdate(await res.json());
                              setRideChatInputs((prev) => ({ ...prev, [ride.id]: '' }));
                            }
                          }}
                          className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: ROSTER, INVITES, WAITLIST & SPLIT-PAY */}
      {subTab === 'roster' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-bold text-white">Team Fee &amp; Even Split</h2>
                  <span
                    className={`text-xs font-semibold ${
                      balanceDue === 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {balanceDue === 0 ? 'Registration Complete ($0 Due)' : `Pending Payment ($${balanceDue} Due)`}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                  <div>
                    <div className="text-[11px] text-slate-400">Total Cost</div>
                    <div className="font-mono-num text-lg font-bold text-white">${team.totalFee}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Paid</div>
                    <div className="font-mono-num text-lg font-bold text-emerald-400">
                      ${team.amountPaid}
                    </div>
                  </div>
                  {league.teamBalanceDueDate && balanceDue > 0 && (
                    <p className="text-[11px] text-slate-400">
                      The saved payment method will be charged on {league.teamBalanceDueDate}. The captain can pay early below.
                    </p>
                  )}
                  <div>
                    <div className="text-[11px] text-slate-400">Balance</div>
                    <div className="font-mono-num text-lg font-bold text-amber-400">${balanceDue}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between text-slate-200">
                    <span>
                      Current Roster ({roster.length} {roster.length === 1 ? 'player' : 'players'}):
                    </span>
                    <span className="font-mono-num font-bold text-emerald-400">
                      ${perCurrentRosterSplit}/player
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-300">
                    <span>Split Target Players:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={2}
                        max={22}
                        defaultValue={team.splitTargetPlayers}
                        onBlur={async (e) => {
                          const nextCount = Math.max(2, Math.min(22, Number(e.target.value) || 10));
                          if (nextCount === team.splitTargetPlayers) return;
                          const r = await fetch(`/api/teams/${team.id}/studio`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ splitTargetPlayers: nextCount }),
                          });
                          if (r.ok) {
                            onDatabaseUpdate(await r.json());
                            setStatusFeedback(
                              `Updated team split to ${nextCount} players ($${Math.round((team.totalFee / nextCount) * 100) / 100}/ea).`
                            );
                          }
                        }}
                        className="w-16 rounded border border-white/15 bg-[#090D12] px-2 py-1 text-right font-mono-num text-white"
                      />
                      <span className="font-mono-num text-amber-300 font-semibold">
                        = ${perPlayerSplit}/ea
                      </span>
                    </div>
                  </div>
                </div>

                {!team.stripeCustomerId && (
                <div className="space-y-2">
                  <div className="text-xs text-slate-300">
                    Invite Code: <span className="font-mono-num text-amber-400">{team.splitPayCode}</span>{' '}
                    ({balanceDue === 0 ? '$0 Free Friend Join' : `$${perPlayerSplit}/player`})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={splitLink}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs font-mono text-slate-300"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(splitLink);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                      className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSplitJoin(team.splitPayCode)}
                    className="w-full min-h-[42px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    {balanceDue === 0
                      ? 'Invite / Join Paid-in-Full Squad ($0)'
                      : `Join Team via Split-Pay ($${perPlayerSplit})`}
                  </button>
                </div>
                )}

                {actingPlayer.isCaptain && balanceDue > 0 && (
                  <div className="space-y-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
                    <div className="text-xs font-semibold text-amber-200">Pay outstanding team balance</div>
                    <p className="text-[11px] text-slate-400">
                      Securely pay the current balance of ${balanceDue} now, even if the league has not started yet.
                    </p>
                    <button
                      type="button"
                      onClick={startTeamBalanceCheckout}
                      disabled={balancePaymentBusy || !auth.configured}
                      className="w-full rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {balancePaymentBusy ? 'Opening secure checkout...' : `Pay $${balanceDue} Balance`}
                    </button>
                    {!auth.configured && (
                      <p className="text-[10px] text-amber-200">Secure sign-in is not configured for this team.</p>
                    )}
                  </div>
                )}

                {actingPlayer.isCaptain && openSlots > 0 && balanceDue > 0 && (
                  <p className="text-xs text-amber-200">
                    The team balance must be paid before a roster request can be accepted. You can still submit the request to see the current requirements.
                  </p>
                )}
                {actingPlayer.isCaptain && openSlots > 0 && team.stripeCustomerId && !auth.configured && (
                  <p className="text-xs text-amber-200">Secure sign-in is not configured for this team.</p>
                )}
                {actingPlayer.isCaptain && openSlots > 0 && team.stripeCustomerId && auth.configured && !auth.isSignedIn && (
                  <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs text-amber-100">
                    Sign in as the team captain to post a paid roster request.
                    <SignInButton mode="modal">
                      <button type="button" className="ml-3 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950">
                        Captain sign-in
                      </button>
                    </SignInButton>
                  </div>
                )}
                {actingPlayer.isCaptain && openSlots > 0 && team.stripeCustomerId && auth.isSignedIn && !auth.emailVerified && (
                  <p className="text-xs text-amber-200">Verify the captain account email before posting roster requests.</p>
                )}
                {actingPlayer.isCaptain && openSlots > 0 && teamGamesRemaining < 4 && (
                  <p className="text-xs text-amber-200">New roster requests require at least 4 scheduled games to remain.</p>
                )}
                {actingPlayer.isCaptain && (openSlots > 0 || inactiveReplacementPlayers.length > 0) && (
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      try {
                        const token = await auth.getToken();
                        if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
                        const response = await fetch(`/api/teams/${team.id}/roster-openings`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                          },
                          body: JSON.stringify({
                            playerId: actingPlayer.id,
                            playersNeeded: Math.min(openingPlayersNeeded, requestableRosterSlots),
                            feeHandling: team.stripeCustomerId ? openingFeeHandling : 'free',
                            fee:
                              team.stripeCustomerId && openingFeeHandling === 'remaining-balance'
                                ? Number(openingSlotFee || perPlayerSplit)
                                : 0,
                            position: invitePos,
                            gender: inviteGender,
                            replacementPlayerId: replacementPlayerId || undefined,
                          }),
                        });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.error || 'Could not post roster spots.');
                        onDatabaseUpdate(data.db);
                        setOpeningPlayersNeeded(1);
                        setOpeningSlotFee('');
                        setReplacementPlayerId('');
                        setStatusFeedback('Open roster request posted to the free-agent board.');
                      } catch (error) {
                        setStatusFeedback(error instanceof Error ? error.message : 'Could not post roster spots.');
                      }
                    }}
                    className="space-y-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3"
                  >
                    <div>
                      <div className="text-xs font-semibold text-emerald-200">Open Squad Roster Request</div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {openSlots} vacant roster spot(s). Select an eligible inactive player to open a replacement slot; at least 4 scheduled games must remain.
                      </p>
                    </div>
                    {inactiveReplacementPlayers.length > 0 && (
                      <label className="block text-[10px] text-slate-400">
                        Replace inactive player
                        <select
                          value={replacementPlayerId}
                          onChange={(event) => setReplacementPlayerId(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                        >
                          <option value="">Use an already-vacant roster spot</option>
                          {inactiveReplacementPlayers.map((player) => (
                            <option key={player.id} value={player.id}>
                              {player.name} · {player.gamesPlayed} appearances
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10px] text-slate-400">
                        Players needed
                        <input
                          type="number"
                          min={1}
                          max={requestableRosterSlots}
                          value={Math.min(openingPlayersNeeded, requestableRosterSlots)}
                          onChange={(event) => setOpeningPlayersNeeded(Number(event.target.value))}
                          className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                        />
                      </label>
                      <label className="text-[10px] text-slate-400">
                        Replacement fee
                        <select
                          value={team.stripeCustomerId ? openingFeeHandling : 'free'}
                          onChange={(event) => setOpeningFeeHandling(event.target.value as typeof openingFeeHandling)}
                          disabled={!team.stripeCustomerId}
                          className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white disabled:opacity-60"
                        >
                          <option value="remaining-balance">Player takes remaining split-pay balance</option>
                          <option value="free">Free — previous player paid</option>
                        </select>
                      </label>
                    </div>
                    {team.stripeCustomerId && openingFeeHandling === 'remaining-balance' && (
                      <label className="block text-[10px] text-slate-400">
                        Balance due from replacement ($)
                        <input
                          type="number"
                          min={0}
                          max={league.entryFeeTeam}
                          step="0.01"
                          value={openingSlotFee || perPlayerSplit}
                          onChange={(event) => setOpeningSlotFee(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                        />
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={invitePos}
                        onChange={(event) => setInvitePos(event.target.value as Player['position'])}
                        className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-2 text-xs text-white"
                      >
                        {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position}>{position}</option>)}
                      </select>
                      <select
                        value={inviteGender}
                        onChange={(event) => setInviteGender(event.target.value as 'Male' | 'Female')}
                        className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-2 text-xs text-white"
                      >
                        <option>Male</option>
                        <option>Female</option>
                      </select>
                    </div>
                    <button type="submit" disabled={requestableRosterSlots < 1 || teamGamesRemaining < 4} className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer">
                      Post Roster Request
                    </button>
                    {teamGamesRemaining < 4 && (
                      <p className="text-[11px] text-amber-200">New roster requests close when fewer than 4 scheduled games remain.</p>
                    )}
                  </form>
                )}
                {actingPlayer.isCaptain && openSlots === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setStatusFeedback('There are no unreserved roster spots available. An administrator must raise the team roster limit before more players can be requested.')
                    }
                    className="w-full rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
                  >
                    Post Roster Request
                  </button>
                )}
                {!actingPlayer.isCaptain && (
                  <button
                    type="button"
                    onClick={() => setStatusFeedback('Only the team captain can post roster requests.')}
                    className="w-full rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
                  >
                    Post Roster Request
                  </button>
                )}

                {actingPlayer.isCaptain && pendingRosterApplications.length > 0 && (
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs">
                    <h4 className="font-semibold text-white">Replacement applications</h4>
                    <div className="mt-2 space-y-2">
                      {pendingRosterApplications.map((application) => (
                        <div key={application.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#090D12] p-3">
                          <span className="text-slate-200">
                            {application.invitedName} · {application.position} · {application.feeDue ? `$${application.feeDue} due` : 'Free'}
                          </span>
                          <span className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void respondToRosterApplication(application, 'accept')}
                              className="rounded bg-emerald-500 px-2.5 py-1.5 font-bold text-slate-950"
                            >
                              {application.feeDue ? 'Approve & send payment invite' : 'Accept'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void respondToRosterApplication(application, 'decline')}
                              className="rounded border border-white/15 px-2.5 py-1.5 text-slate-300"
                            >
                              Decline
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">Open Spot Roster Requests</span>
                    {!team.stripeCustomerId && (
                      <span className="text-emerald-300">League credit: ${team.leagueCreditBalance || 0}</span>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {team.stripeCustomerId
                      ? 'Fill requested spots by sending secure email invitations. Invitees review the fee and complete payment through Programs.'
                      : 'Each joined player’s posted fee is recorded as team league credit. This is a demo credit ledger, not a cash payout.'}
                  </p>
                  {teamRosterOpenings.length === 0 ? (
                    <p className="mt-2 text-slate-500">No open requests for this team.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {teamRosterOpenings.map((opening) => (
                        <div key={opening.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 px-3 py-2">
                          <span className="text-slate-300">
                          {Math.max(0, (opening.playersNeeded ?? 1) - (opening.playersJoined ?? 0))} player(s) · ${opening.fee} invite fee · {opening.position}
                          </span>
                          {actingPlayer.isCaptain && (
                            <button
                              type="button"
                              onClick={async () => {
                                  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
                                  if (team.stripeCustomerId) {
                                    const token = await auth.getToken();
                                    if (!token) {
                                      setStatusFeedback('Your sign-in session has expired. Sign in again.');
                                      return;
                                    }
                                    headers.Authorization = `Bearer ${token}`;
                                  }
                                const response = await fetch(`/api/roster-openings/${opening.id}`, {
                                  method: 'DELETE',
                                    headers,
                                  body: JSON.stringify({ playerId: actingPlayer.id }),
                                });
                                const data = await response.json();
                                if (response.ok) {
                                  onDatabaseUpdate(data);
                                  setStatusFeedback('Roster request removed.');
                                } else {
                                  setStatusFeedback(data.error || 'Could not remove roster request.');
                                }
                              }}
                              className="rounded border border-rose-500/30 px-2 py-1 text-[10px] text-rose-300"
                            >
                              Delete request
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Team Schedule */}
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-emerald-400" />
                  <h3 className="font-display text-xl font-bold text-white">Team Schedule</h3>
                </div>
                {lobbyMatches.length === 0 ? (
                  <p className="text-xs text-slate-400">No fixtures generated for this squad yet.</p>
                ) : (
                  <div className="divide-y divide-white/10 text-xs">
                    {lobbyMatches.map((m) => {
                      const mClock = computeMatchClockBreakdown(
                        m.scheduledTime,
                        m.firstHalfMins ?? 25,
                        m.halftimeMins ?? 5,
                        m.secondHalfMins ?? 25
                      );
                      return (
                        <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-white">
                              Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono-num">
                              Assigned Field: {m.fieldNumber} · {m.scheduledDate} · {mClock.kickoff} – {mClock.fullTime} (HT {mClock.halftimeStart})
                            </div>
                          </div>
                          <span className="font-mono-num font-bold text-amber-300">
                            {m.status === 'Final' ? `${m.homeScore}–${m.awayScore}` : m.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Team Standby Waitlist */}
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-bold text-white">
                    Team Standby Waitlist ({(team.standbyWaitlist || []).length})
                  </h3>
                  <span className="text-[11px] text-emerald-400">Auto-Promotes on Drop</span>
                </div>
                {(team.standbyWaitlist || []).length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No players currently queued on Standby. Players who try to join a full team/gender cap can enter Standby.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 text-xs">
                    {(team.standbyWaitlist || []).map((w, idx) => (
                      <div key={w.id} className="py-2 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-white">#{idx + 1} {w.name}</span>
                          <span className="text-slate-400 ml-2">({w.gender} · {w.position})</span>
                        </div>
                        <span
                          className={`text-[11px] ${
                            (w.registrationPaidAmount ?? 0) >= league.entryFeeSolo
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {(w.registrationPaidAmount ?? 0) >= league.entryFeeSolo
                            ? `Paid $${w.registrationPaidAmount} · Auto-promote eligible`
                            : `Payment required: $${league.entryFeeSolo}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="rounded-2xl border border-white/10 bg-[#111821] divide-y divide-white/10">
                <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-xl font-bold text-white">
                      Team Roster ({roster.length}/{getEffectiveTeamCaps(team, league).rosterCap})
                    </h2>
                    {league.division === 'Co-Ed' && (
                      <div className="text-[11px] text-amber-300 mt-0.5">
                        Co-Ed Split: {roster.filter((p) => (p.gender || 'Male') === 'Male').length}/{getEffectiveTeamCaps(team, league).maleCap}M ·{' '}
                        {roster.filter((p) => p.gender === 'Female').length}/{getEffectiveTeamCaps(team, league).femaleCap}F
                      </div>
                    )}
                  </div>
                  {isActingRosterCaptain && (
                    <button
                      type="button"
                      onClick={() => setSubTab('studio')}
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
                    >
                      Edit Team Kits →
                    </button>
                  )}
                </div>

                {roster.map((p) => {
                  const cd = checkPlayerMarketCooldown(p);
                  return (
                    <div
                      key={p.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                          <span>{p.name}</span>
                          <span className="text-xs font-normal text-slate-400">
                            {p.position} · {p.gender || 'Male'}
                            {p.isCaptain ? ' · Captain' : p.isViceCaptain ? ' · Vice-Captain' : ''}
                          </span>
                          {p.isTeamDriver && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Team Driver
                            </span>
                          )}
                          {(p.motmAwards ?? 0) > 0 && (
                            <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                              {p.motmAwards}x MOTM
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 mt-1 flex flex-wrap gap-2">
                          <span className="font-mono-num">
                            {p.gamesPlayed} GP · {p.goals}G · {p.assists}A
                          </span>
                          <span>·</span>
                          {p.suspendedNextMatch ? (
                            <span className="text-rose-400 font-semibold">Suspended Next Match</span>
                          ) : p.activeLoanId ? (
                            <span className="text-rose-400 font-semibold inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" /> Ineligible for Original Team (4 Games)
                            </span>
                          ) : (
                            <span>Market: {cd.label}</span>
                          )}
                          <span>·</span>
                          <span
                            className={
                              p.registrationStatus === 'Complete'
                                ? 'text-emerald-400 font-semibold'
                                : 'text-amber-300 font-semibold'
                            }
                          >
                            Reg: {p.registrationStatus === 'Complete' ? 'Complete' : 'Pending Payment'}
                          </span>
                          {p.onCallPartner && (
                            <>
                              <span>·</span>
                              <span className={p.onCallPartner.status === 'Inactive' ? 'text-rose-300 font-semibold' : 'text-cyan-300 font-semibold'}>
                                On-Call: {p.onCallPartner.status === 'Inactive'
                                  ? `Inactive (${p.onCallPartner.inactiveRole === 'primary' ? p.name : p.onCallPartner.partnerName})`
                                  : `${p.onCallPartner.primaryAvailableForHandoff ? 'Primary Available' : 'Primary Availability Off'} · ${p.onCallPartner.partnerAvailableForHandoff ? 'Partner Available' : 'Partner Availability Off'}`
                                }
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                        {p.registrationStatus !== 'Complete' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await fetch(`/api/players/${p.id}/complete-payment`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({}),
                              });
                              const data = await r.json();
                              if (r.ok) {
                                onDatabaseUpdate(data.db);
                                setStatusFeedback(`${p.name}'s payment processed — registration marked Complete!`);
                              } else {
                                setStatusFeedback(data.error || 'Could not complete payment');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                          >
                            Pay &amp; Complete
                          </button>
                        )}
                        {p.onCallPartner && p.onCallPartner.status !== 'Inactive' && (isActingRosterCaptain || auth.isHostAdmin) && (
                          <button
                            type="button"
                            onClick={async () => {
                              const reason = window.prompt('Why is this on-call partner becoming inactive?', 'Partner dropped out or became inactive mid-season');
                              if (reason === null) return;
                              try {
                                const token = await auth.getToken();
                                if (!token) throw new Error('Sign in again before updating on-call status.');
                                const response = await fetch('/api/on-call/deactivate', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                  body: JSON.stringify({ playerId: p.id, reason }),
                                });
                                const data = await response.json();
                                if (!response.ok) throw new Error(data.error || 'Could not deactivate the rotation partner.');
                                onDatabaseUpdate(data.db);
                                setStatusFeedback('Partner inactivity recorded. The remaining partner and host were alerted.');
                              } catch (error) {
                                setStatusFeedback(error instanceof Error ? error.message : 'Could not update on-call status.');
                              }
                            }}
                            className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200"
                          >
                            Mark Partner Inactive
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onGoToMarket('board', league.id, p.id)}
                          className="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/5 cursor-pointer"
                        >
                          Market →
                        </button>
                        {!p.isCaptain && (
                          <button
                            type="button"
                            title={
                              p.gamesPlayed > 0
                                ? 'Only players who have not played this season can be released.'
                                : 'Release inactive player; auto-promote standby or open a replacement spot when 4+ games remain.'
                            }
                            onClick={async () => {
                              const headers: Record<string, string> = {};
                              if (team.stripeCustomerId) {
                                const token = await auth.getToken();
                                if (!token) {
                                  setStatusFeedback('Your sign-in session has expired. Sign in again.');
                                  return;
                                }
                                headers.Authorization = `Bearer ${token}`;
                              }
                              const r = await fetch(`/api/teams/${team.id}/roster/${p.id}`, {
                                method: 'DELETE',
                                headers,
                              });
                              const data = await r.json();
                              if (r.ok) {
                                onDatabaseUpdate(data.db);
                                const removalMessage = data.promotedName
                                  ? `${p.name} removed. ${data.promotedName} auto-promoted from Standby Waitlist!`
                                  : data.opening
                                    ? `${p.name} removed. An open roster request is available at $${data.opening.fee} per invite.`
                                    : `${p.name} removed from roster.`;
                                const capacityMessage =
                                  data.capacityWaitlistNotification === 'sent'
                                    ? ' The next eligible capacity-waitlist player was emailed.'
                                    : data.capacityWaitlistNotification === 'not-configured'
                                      ? ' SMTP is not configured, so no capacity-waitlist email was sent.'
                                      : data.capacityWaitlistNotification === 'failed'
                                        ? ' The capacity-waitlist email failed; review server logs.'
                                        : '';
                                setStatusFeedback(`${removalMessage}${capacityMessage}`);
                              } else {
                                setStatusFeedback(data.error || 'Could not remove player');
                              }
                            }}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Invite Friends & Free-Agent Recruiting Pool */}
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-emerald-400" />
                    <h3 className="font-display text-xl font-bold text-white">
                      {team.stripeCustomerId ? 'Invite a Player to an Open Roster Spot' : 'Invite a Friend or Recruit a Player'}
                    </h3>
                  </div>
                  {!team.stripeCustomerId && balanceDue === 0 && (
                    <span className="text-[11px] font-bold text-emerald-400">$0 Paid-in-Full Join</span>
                  )}
                </div>

                {team.stripeCustomerId && !auth.configured ? (
                  <p className="text-xs text-amber-200">Secure sign-in is not configured for this team.</p>
                ) : team.stripeCustomerId && !auth.isSignedIn ? (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                    <span>Sign in as the team captain to send a secure roster invitation.</span>
                    <SignInButton mode="modal">
                      <button type="button" className="rounded-lg bg-emerald-500 px-3 py-2 font-semibold text-slate-950">
                        Captain sign-in
                      </button>
                    </SignInButton>
                  </div>
                ) : team.stripeCustomerId && !auth.emailVerified ? (
                  <p className="text-xs text-amber-200">Verify the captain account email before sending roster invitations.</p>
                ) : team.stripeCustomerId && inviteableRosterOpenings.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Post an open roster request first. Invitations are available while a request has unfilled spots and at least 4 scheduled games remain.
                  </p>
                ) : !team.stripeCustomerId && openSlots === 0 ? (
                  <p className="text-xs text-slate-400">
                    The team roster is full or all remaining spots are already reserved.
                  </p>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
                        let url = `/api/teams/${team.id}/invite`;
                        let body: Record<string, unknown> = {
                          invitedName: inviteName,
                          invitedEmail: inviteEmail,
                          invitedByPlayerId: actingPlayer.id,
                          invitedGender: inviteGender,
                          position: invitePos,
                        };
                        if (team.stripeCustomerId) {
                          const token = await auth.getToken();
                          if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
                          if (!selectedRosterOpening) throw new Error('Choose an open roster request first.');
                          headers.Authorization = `Bearer ${token}`;
                          url = `/api/teams/${team.id}/roster-openings/${selectedRosterOpening.id}/invites`;
                        }
                        const response = await fetch(url, {
                          method: 'POST',
                          headers,
                          body: JSON.stringify(body),
                        });
                        const data = await response.json();
                        if (data.db) onDatabaseUpdate(data.db as LeagueDatabase);
                        if (!response.ok) throw new Error(data.error || 'Invite blocked by roster rules.');
                        setInviteName('');
                        setInviteEmail('');
                        setStatusFeedback(
                          team.stripeCustomerId
                            ? `Secure invitation emailed to ${data.invite.invitedEmail}. They can accept it and pay through Programs.`
                            : `Invite for ${data.invite.invitedName} is posted in the app for ${data.invite.invitedEmail}.`
                        );
                      } catch (error) {
                        setStatusFeedback(error instanceof Error ? error.message : 'Could not send roster invitation.');
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-6 gap-2 rounded-xl border border-white/10 bg-[#090D12] p-3 text-xs"
                  >
                  {team.stripeCustomerId && (
                    <select
                      value={selectedRosterOpening?.id || ''}
                      onChange={(event) => {
                        const opening = inviteableRosterOpenings.find((entry) => entry.id === event.target.value);
                        setRosterInviteOpeningId(event.target.value);
                        if (opening) {
                          setInviteGender(opening.gender);
                          setInvitePos(opening.position);
                        }
                      }}
                      className="rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-white sm:col-span-2"
                      aria-label="Select open roster request"
                    >
                      {inviteableRosterOpenings.map((opening) => {
                        const pendingInvites = db.teamInvites.filter(
                          (invite) =>
                            (invite.source === 'open-roster' || invite.source === 'open-roster-application') &&
                            invite.rosterOpeningId === opening.id &&
                            (invite.status === 'Pending' || invite.status === 'Payment Pending')
                        ).length;
                        const spotsAvailable =
                          Math.max(1, opening.playersNeeded ?? 1) -
                          (opening.playersJoined ?? (opening.filledPlayerIds?.length || (opening.filledByPlayerId ? 1 : 0))) -
                          pendingInvites;
                        return (
                          <option key={opening.id} value={opening.id}>
                            {spotsAvailable} spot(s) · {opening.position} · {opening.gender}
                          </option>
                        );
                      })}
                    </select>
                  )}
                  <input
                    type="text"
                    required
                    placeholder="Friend Name"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-white"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Friend Email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-white"
                  />
                  <select
                    value={inviteGender}
                    disabled={Boolean(team.stripeCustomerId && selectedRosterOpening)}
                    onChange={(e) => setInviteGender(e.target.value as 'Male' | 'Female')}
                    className="rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                  <select
                    value={invitePos}
                    onChange={(e) => setInvitePos(e.target.value as Player['position'])}
                    className="rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-white"
                  >
                    {(['GK', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                      <option key={pos} value={pos}>{pos}</option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={team.stripeCustomerId ? !selectedRosterOpening : openSlots === 0}
                    className="rounded-lg bg-emerald-500 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50 cursor-pointer"
                  >
                    {team.stripeCustomerId ? 'Send Secure Invitation' : 'Send Invite'}
                  </button>
                  </form>
                )}

                {/* Pending Invites */}
                {db.teamInvites.filter(
                  (invite) =>
                    (invite.status === 'Pending' || invite.status === 'Payment Pending') &&
                    invite.teamId === team.id &&
                    invite.source !== 'open-roster-application'
                ).length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-400">Invitations Awaiting Player Decision</div>
                    {db.teamInvites
                      .filter(
                        (invite) =>
                          (invite.status === 'Pending' || invite.status === 'Payment Pending') &&
                          invite.teamId === team.id &&
                          invite.source !== 'open-roster-application'
                      )
                      .map((invite) => (
                        <div
                          key={invite.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#090D12] px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-white">{invite.invitedName}</span>
                            <span className="text-slate-400 ml-2">
                              ({invite.invitedGender} · {invite.position}) · {invite.source === 'open-roster' ? `Roster invite fee $${invite.feeDue ?? 0}` : invite.isPaidInFullFreeJoin ? 'Fee covered' : 'Split-Pay'}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] text-amber-300">
                            {invite.status === 'Payment Pending' ? 'Payment pending' : 'Awaiting player'}
                          </span>
                        </div>
                      ))}
                  </div>
                )}

                {/* Free-Agent Recruiting Pool */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Free-Agent Recruiting Pool
                    </span>
                    <div className="flex gap-2 text-[11px]">
                      <select
                        value={recruitGenderFilter}
                        onChange={(e) => setRecruitGenderFilter(e.target.value as 'All' | 'Male' | 'Female')}
                        className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                      >
                        <option value="All">All Genders</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                      <select
                        value={recruitPosFilter}
                        onChange={(e) => setRecruitPosFilter(e.target.value as 'All' | Player['position'])}
                        className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                      >
                        <option value="All">All Pos</option>
                        {(['GK', 'DEF', 'MID', 'FWD'] as const).map((pos) => (
                          <option key={pos} value={pos}>{pos}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {db.players.filter(
                    (p) =>
                      p.isFreeAgent &&
                      p.leagueId === league.id &&
                      (recruitGenderFilter === 'All' || (p.gender || 'Male') === recruitGenderFilter) &&
                      (recruitPosFilter === 'All' || p.position === recruitPosFilter)
                  ).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No unaffiliated Free Agents in this league pool yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {db.players
                        .filter(
                          (p) =>
                            p.isFreeAgent &&
                            p.leagueId === league.id &&
                            (recruitGenderFilter === 'All' || (p.gender || 'Male') === recruitGenderFilter) &&
                            (recruitPosFilter === 'All' || p.position === recruitPosFilter)
                        )
                        .map((fa) => (
                          <div
                            key={fa.id}
                            className="flex items-center justify-between rounded-xl border border-white/10 bg-[#090D12] px-3.5 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-white">{fa.name}</span>
                              <span className="text-slate-400 ml-2">
                                {fa.gender || 'Male'} · {fa.position} · {fa.skillRating}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={openSlots === 0}
                              onClick={async () => {
                                const r = await fetch(`/api/teams/${team.id}/invite`, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    invitedPlayerId: fa.id,
                                    invitedName: fa.name,
                                    invitedGender: fa.gender || 'Male',
                                    position: fa.position,
                                  }),
                                });
                                const d = await r.json();
                                if (r.ok) {
                                  onDatabaseUpdate(d.db);
                                  setStatusFeedback(`Recruit invite sent to ${fa.name}!`);
                                } else {
                                  setStatusFeedback(d.error || 'Could not invite Free Agent');
                                }
                              }}
                              className="rounded bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                            >
                              Recruit
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TEAM STUDIO, QR POSTER & LINEUP TACTICS BOARD */}
      {subTab === 'studio' && isActingRosterCaptain && (
        <TeamStudioPanel
          team={team}
          league={league}
          roster={roster}
          captainEmail={actingPlayer.email}
          splitLink={splitLink}
          onDatabaseUpdate={onDatabaseUpdate}
        />
      )}

    </div>
  );
};
