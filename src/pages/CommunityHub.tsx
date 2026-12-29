import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Bell, Car, MessageCircle, Star, Users } from 'lucide-react';
import type {
  LeagueDatabase,
  LeagueDivision,
  Player,
  PublicRosterOpening,
  RideRequest,
  SubBoardEntry,
  SubRequest,
} from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';
import { LeagueNewsBoard } from '../components/LeagueNewsBoard.tsx';
import { TeamRegistrationInvites } from '../components/TeamRegistrationInvites.tsx';
import { getPrivateAccessHeaders } from '../utils/privateLeagueAccess.ts';
import { SupportDeskPanel } from '../components/SupportDeskPanel.tsx';

export type CommunitySection = 'my-leagues' | 'scout' | 'rosters' | 'subs' | 'chat' | 'messages' | 'rides' | 'ticker';

const playerWideSectionIds = new Set<CommunitySection>(['my-leagues', 'scout', 'rosters']);

interface CommunityHubProps {
  db: LeagueDatabase;
  selectedLeagueId: string;
  onSelectLeague: (leagueId: string) => void;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onBrowseLeagues: () => void;
  onOpenLeague: (leagueId: string) => void;
  onOpenMarket: (
    tab: 'board' | 'requests' | 'subs' | 'deals' | 'roster',
    leagueId?: string,
    playerId?: string
  ) => void;
  onBackToDashboard: () => void;
  initialSection?: CommunitySection;
  lockToActiveLeague?: boolean;
  playerWideOnly?: boolean;
}

const sections: { id: CommunitySection; label: string; description: string }[] = [
  { id: 'my-leagues', label: 'My Leagues', description: 'Open leagues where you play or host.' },
  { id: 'scout', label: 'Scout Your League', description: 'Follow public leagues and get alerts when they post updates.' },
  { id: 'rosters', label: 'Open Roster Spots', description: 'Find available permanent roster spots and respond to team invitations.' },
  { id: 'subs', label: 'Sub Requests', description: 'Browse in-league and open-network matchday substitute requests.' },
  { id: 'chat', label: 'Community Chat & Polls', description: 'Post, vote, react, and reply without registering for a league.' },
  { id: 'messages', label: '1-on-1 Messages', description: 'Message registered players across the public directory.' },
  { id: 'rides', label: 'Ride Hub', description: 'Coordinate matchday rides and pickups.' },
  { id: 'ticker', label: 'Transfer Ticker', description: 'See completed transfers, loans, and substitute claims.' },
];

interface MatchdayPassView {
  matchId: string;
  leagueName: string;
  scheduledDate: string;
  scheduledTime: string;
  fieldNumber: string;
  venueName: string;
  venueAddress: string;
  mapsUrl: string;
  teamName: string;
  kitColor: string;
  opponentName: string;
  opponentKitColor: string;
  lobbyMessages: Array<{ senderName: string; teamName: string; text: string; timestamp: string }>;
}

function parseMatchTime(value: string): number | undefined {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return undefined;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (hour > 23 || minute > 59 || (meridiem && hour > 12)) return undefined;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (meridiem === 'PM' && hour !== 12) hour += 12;
  return hour * 60 + minute;
}

export const CommunityHub: React.FC<CommunityHubProps> = ({
  db,
  selectedLeagueId,
  onSelectLeague,
  onDatabaseUpdate,
  onBrowseLeagues,
  onOpenLeague,
  onOpenMarket,
  onBackToDashboard,
  initialSection = 'chat',
  lockToActiveLeague = false,
  playerWideOnly = false,
}) => {
  const auth = useAppAuth();
  const [section, setSection] = useState<CommunitySection>(initialSection);
  const [leagueId, setLeagueId] = useState(selectedLeagueId || '');
  const [peerId, setPeerId] = useState('');
  const [messageText, setMessageText] = useState('');
  const [replyToDirectMessageId, setReplyToDirectMessageId] = useState('');
  const [rideLandmark, setRideLandmark] = useState('');
  const [ridePhone, setRidePhone] = useState('');
  const [rideMatchId, setRideMatchId] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [subDateFilter, setSubDateFilter] = useState<'all' | 'tonight' | 'week' | 'custom'>('all');
  const [subDate, setSubDate] = useState('');
  const [subStartTimeFilter, setSubStartTimeFilter] = useState('');
  const [subCityFilter, setSubCityFilter] = useState('');
  const [subVenueFilter, setSubVenueFilter] = useState('');
  const [subDivisionFilter, setSubDivisionFilter] = useState<LeagueDivision | ''>('');
  const [subPositionFilter, setSubPositionFilter] = useState<SubRequest['positionNeeded'] | ''>('');
  const [subFeeFilter, setSubFeeFilter] = useState<'free' | 'paid' | ''>('');
  const [openNetworkRequests, setOpenNetworkRequests] = useState<SubBoardEntry[]>([]);
  const setSubBoardError = (message: string) => notifyToastFromMessage(message);
  const [matchdayPass, setMatchdayPass] = useState<MatchdayPassView | null>(null);
  const [publicOpenings, setPublicOpenings] = useState<PublicRosterOpening[]>([]);
  const [openingsError, setOpeningsErrorState] = useState('');
  const setOpeningsError = (message: string) => {
    setOpeningsErrorState(message);
    if (message) notifyToastFromMessage(message);
  };
  const [selectedOpeningId, setSelectedOpeningId] = useState('');
  const [applicationName, setApplicationName] = useState('');
  const [applicationDateOfBirth, setApplicationDateOfBirth] = useState('');
  const [applicationWaiverSigned, setApplicationWaiverSigned] = useState(false);
  const [applicationSignature, setApplicationSignature] = useState('');
  const setFeedback = (message: string) => notifyToastFromMessage(message);
  const [busy, setBusy] = useState(false);
  const [hostMessageLeagueId, setHostMessageLeagueId] = useState('');

  useEffect(() => {
    if (playerWideOnly) {
      setSection(
        playerWideSectionIds.has(initialSection) || initialSection === 'subs'
          ? initialSection
          : 'my-leagues'
      );
    } else {
      setSection((current) =>
        playerWideSectionIds.has(current)
          ? playerWideSectionIds.has(initialSection)
            ? 'chat'
            : initialSection
          : current
      );
    }
  }, [initialSection, playerWideOnly]);

  const league = db.leagues.find((entry) => entry.id === leagueId);
  const hasLiveEvent = db.leagues.some((entry) => entry.status === 'LIVE');
  const visibleSections = sections.filter((entry) =>
    playerWideOnly
      ? playerWideSectionIds.has(entry.id) || entry.id === 'subs'
      : !playerWideSectionIds.has(entry.id)
  );
  const sectionInfo = visibleSections.find((entry) => entry.id === section);
  const accountPlayers = db.players.filter(
    (entry) =>
      auth.email &&
      (entry.email.trim().toLowerCase() === auth.email.trim().toLowerCase() ||
        entry.onCallPartner?.partnerEmail.trim().toLowerCase() ===
          auth.email.trim().toLowerCase()) &&
      !entry.registrationCancelledAt
  );
  const publicLeagueIds = new Set(
    db.leagues
      .filter((entry) => entry.status !== 'DRAFT' && entry.visibility !== 'private')
      .map((entry) => entry.id)
  );
  const leaguePlayers = useMemo(
    () => db.players.filter((player) => player.leagueId === league?.id),
    [db.players, league?.id]
  );
  const accountEmail = auth.email?.trim().toLowerCase();
  const player: Player | undefined =
    auth.isSignedIn && auth.emailVerified && accountEmail
      ? leaguePlayers.find((entry) => entry.email.trim().toLowerCase() === accountEmail)
        || leaguePlayers.find(
          (entry) =>
            entry.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail
        )
      : undefined;
  const messagePlayer =
    auth.isSignedIn && auth.emailVerified
      ? accountPlayers.find((entry) => publicLeagueIds.has(entry.leagueId))
      : undefined;
  const team = db.teams.find((entry) => entry.id === player?.teamId);
  const peerPlayers = db.players.filter(
    (entry) =>
      publicLeagueIds.has(entry.leagueId) &&
      entry.email.trim().toLowerCase() !== accountEmail &&
      !entry.registrationCancelledAt
  );
  const peer =
    peerPlayers.find((entry) => entry.id === peerId) || peerPlayers[0];
  const thread = db.directMessages
    .filter(
      (entry) =>
        messagePlayer &&
        peer &&
        ((entry.fromPlayerId === messagePlayer.id && entry.toPlayerId === peer.id) ||
          (entry.fromPlayerId === peer.id && entry.toPlayerId === messagePlayer.id))
    )
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const replyToDirectMessage = thread.find((entry) => entry.id === replyToDirectMessageId);
  const upcomingMatches = db.matches
    .filter(
      (match) =>
        match.leagueId === league?.id &&
        match.status === 'Scheduled' &&
        (match.stage === 'Regular' || match.stage === 'Group')
    )
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  const teamMatches = upcomingMatches.filter(
    (match) => match.homeTeamId === team?.id || match.awayTeamId === team?.id
  );
  const rides = db.rides.filter((ride) => ride.leagueId === league?.id);
  const accountOwnedPlayer = accountPlayers[0];
  const myLeagueIds = new Set(accountPlayers.map((entry) => entry.leagueId));
  const accountPlayerIds = new Set(accountPlayers.map((entry) => entry.id));
  const captainTeamLeagueIds = db.teams
    .filter(
      (entry) =>
        entry.captainAccountId === auth.userId ||
        accountPlayerIds.has(entry.captainId)
    )
    .map((entry) => entry.leagueId);
  const hostedLeagueIds = new Set(
    db.leagues
      .filter((entry) => entry.ownerUserId === auth.userId)
      .map((entry) => entry.id)
  );
  const subLeagueIds = new Set([
    ...myLeagueIds,
    ...captainTeamLeagueIds,
    ...db.leagues
      .filter((entry) => entry.ownerUserId === auth.userId)
      .map((entry) => entry.id),
  ]);
  const communityFollows = (db.communityFollows || []).filter(
    (follow) => follow.userId === auth.userId
  );
  const followedLeagueIds = new Set(communityFollows.map((follow) => follow.leagueId));
  const scoutLeagues = db.leagues.filter(
    (entry) =>
      entry.status !== 'DRAFT' &&
      entry.visibility !== 'private' &&
      !entry.unpublishedAt
  );
  const myLeagues = db.leagues.filter(
    (entry) =>
      (myLeagueIds.has(entry.id) ||
        captainTeamLeagueIds.includes(entry.id) ||
        hostedLeagueIds.has(entry.id)) &&
      (!lockToActiveLeague || entry.id === selectedLeagueId)
  );
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const weekEnd = new Date(today);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const weekEndIso = `${weekEnd.getFullYear()}-${String(weekEnd.getMonth() + 1).padStart(2, '0')}-${String(weekEnd.getDate()).padStart(2, '0')}`;
  const subRequestById = new Map<string, SubBoardEntry>();
  for (const request of db.subRequests.filter((entry) => subLeagueIds.has(entry.leagueId))) {
    const requestLeague = db.leagues.find((entry) => entry.id === request.leagueId);
    subRequestById.set(request.id, { ...request, leagueName: requestLeague?.name || '' });
  }
  if (!playerWideOnly) {
    for (const request of openNetworkRequests) {
      if (!subRequestById.has(request.id)) subRequestById.set(request.id, request);
    }
  }
  const allSubRequests = Array.from(subRequestById.values());
  const captainClaimedSubs = allSubRequests.filter((request) => {
    const requestLeague = db.leagues.find((entry) => entry.id === request.leagueId);
    return (
      request.status === 'Claimed' &&
      !request.filledAt &&
      (request.isCaptain ||
        db.teams.find((teamEntry) => teamEntry.id === request.teamId)?.captainAccountId === auth.userId ||
        requestLeague?.ownerUserId === auth.userId)
    );
  });
  const subRequests = allSubRequests.filter((request) => {
    const hasMatchdayPass = Boolean(request.matchdayPassAvailable);
    if (
      (request.filledAt && !hasMatchdayPass) ||
      (request.status !== 'Open' && !hasMatchdayPass) ||
      (request.matchDate < todayIso && !hasMatchdayPass)
    ) return false;
    const requestLeague = db.leagues.find((entry) => entry.id === request.leagueId);
    const requestCity = request.city || requestLeague?.city || '';
    const requestVenue = request.venue || requestLeague?.locationName || '';
    const requestLeagueDivision = request.division || requestLeague?.division;
    if (subDateFilter === 'tonight' && request.matchDate !== todayIso) return false;
    if (subDateFilter === 'custom' && (!subDate || request.matchDate !== subDate)) return false;
    if (subDateFilter === 'week' && request.matchDate > weekEndIso) return false;
    if (subStartTimeFilter && request.matchTime) {
      const requestMinutes = parseMatchTime(request.matchTime);
      const selectedMinutes = parseMatchTime(subStartTimeFilter);
      if (requestMinutes !== undefined && selectedMinutes !== undefined && requestMinutes < selectedMinutes) return false;
    }
    if (subCityFilter && requestCity.toLowerCase() !== subCityFilter.toLowerCase()) return false;
    if (subVenueFilter && requestVenue.toLowerCase() !== subVenueFilter.toLowerCase()) return false;
    if (subDivisionFilter && requestLeagueDivision !== subDivisionFilter) return false;
    if (subPositionFilter && request.positionNeeded !== subPositionFilter && request.positionNeeded !== 'ANY') return false;
    if (subFeeFilter === 'free' && !request.subFee.toLowerCase().includes('free')) return false;
    if (subFeeFilter === 'paid' && !request.subFee.toLowerCase().includes('$10')) return false;
    return true;
  });
  const accountSubPlayer = accountPlayers.find((entry) => entry.availableToSub === true);
  const subFilterOptions = allSubRequests.filter(
    (request) => request.status === 'Open' && request.matchDate >= todayIso
  );
  const subCities = Array.from(new Set(subFilterOptions.map((request) =>
    request.city || db.leagues.find((entry) => entry.id === request.leagueId)?.city || ''
  ).filter(Boolean))).sort();
  const subVenues = Array.from(new Set(subFilterOptions.map((request) =>
    request.venue || db.leagues.find((entry) => entry.id === request.leagueId)?.locationName || ''
  ).filter(Boolean))).sort();
  const selectedPublicOpening = publicOpenings.find((entry) => entry.opening.id === selectedOpeningId);
  const incomingInvites = db.teamInvites.filter(
    (invite) =>
      Boolean(accountEmail) &&
      invite.invitedEmail?.trim().toLowerCase() === accountEmail &&
      invite.status === 'Pending' &&
      invite.source !== 'program-registration' &&
      invite.source !== 'open-roster' &&
      invite.source !== 'open-roster-application'
  );
  const leagueDeals = useMemo(
    () => db.doneDeals.filter((deal) => deal.leagueId === league?.id),
    [db.doneDeals, league?.id]
  );

  useEffect(() => {
    if (!peerPlayers.some((entry) => entry.id === peerId)) setPeerId(peerPlayers[0]?.id || '');
    if (!teamMatches.some((match) => match.id === rideMatchId)) setRideMatchId(teamMatches[0]?.id || '');
  }, [peerPlayers, peerId, teamMatches, rideMatchId]);

  useEffect(() => {
    if (selectedLeagueId) setLeagueId(selectedLeagueId);
  }, [selectedLeagueId]);

  useEffect(() => {
    if (!leagueId || db.leagues.some((entry) => entry.id === leagueId)) return;
    setLeagueId(
      selectedLeagueId && db.leagues.some((entry) => entry.id === selectedLeagueId)
        ? selectedLeagueId
        : ''
    );
  }, [db.leagues, leagueId, selectedLeagueId]);

  useEffect(() => {
    if (!playerWideOnly) return;
    let active = true;
    const loadOpenings = async () => {
      try {
        const headers = getPrivateAccessHeaders() || {};
        const token = await auth.getToken();
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch('/api/open-roster-board', {
          headers,
        });
        const result = (await response.json()) as {
          openings?: PublicRosterOpening[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || 'Could not load open replacement spots.');
        if (active) {
          setPublicOpenings(result.openings || []);
          setOpeningsError('');
        }
      } catch (error) {
        if (active) {
          setOpeningsError(
            error instanceof Error ? error.message : 'Could not load open replacement spots.'
          );
        }
      }
    };
    void loadOpenings();
    return () => {
      active = false;
    };
  }, [auth.email, auth.isSignedIn, db.rosterOpenings, db.teamInvites, db.leagues, playerWideOnly]);

  useEffect(() => {
    if (section !== 'subs') return;
    let active = true;
    const loadSubBoard = async () => {
      try {
        const headers: Record<string, string> = {};
        const token = auth.isSignedIn ? await auth.getToken() : null;
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch('/api/sub-board', { headers });
        const result = (await response.json()) as {
          requests?: SubBoardEntry[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || 'Could not load open-network sub requests.');
        if (active) {
          setOpenNetworkRequests(result.requests || []);
          setSubBoardError('');
        }
      } catch (error) {
        if (active) setSubBoardError(
          error instanceof Error ? error.message : 'Could not load open-network sub requests.'
        );
      }
    };
    void loadSubBoard();
    const timer = window.setInterval(() => void loadSubBoard(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [auth.email, auth.isSignedIn, db.subRequests, section]);

  const request = async (url: string, body: object, authenticated = false) => {
    setBusy(true);
    setFeedback('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authenticated) {
        const token = await auth.getToken();
        if (!token) {
          auth.openSignIn();
          throw new Error('Sign in to continue.');
        }
        headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as LeagueDatabase & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not complete this community action.');
      onDatabaseUpdate((data as { db?: LeagueDatabase }).db || data);
      return true;
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not complete this community action.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendDirectMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!messagePlayer || !peer || !messageText.trim()) return;
    const sent = await request('/api/clubhouse/dm', {
      fromPlayerId: messagePlayer.id,
      fromName: messagePlayer.name,
      toPlayerId: peer.id,
      toName: peer.name,
      text: messageText,
      replyToMessageId: replyToDirectMessage?.id,
    }, true);
    if (sent) {
      setMessageText('');
      setReplyToDirectMessageId('');
    }
  };

  const postRide = async (event: React.FormEvent) => {
    event.preventDefault();
    const match = teamMatches.find((entry) => entry.id === rideMatchId);
    if (!player || !match) {
      setFeedback('Join a team with an upcoming match before posting a ride request.');
      return;
    }
    const posted = await request('/api/rides', {
      leagueId: league?.id,
      riderPlayerId: player.id,
      riderPhone: ridePhone,
      landmarkType: 'Subway / GO Station' satisfies RideRequest['landmarkType'],
      landmarkName: rideLandmark,
      matchDate: match.scheduledDate,
      matchTime: match.scheduledTime,
    });
    if (posted) {
      setRideLandmark('');
      setRidePhone('');
    }
  };

  const acceptRide = async (ride: RideRequest) => {
    if (!player) return;
    await request(`/api/rides/${ride.id}/accept`, {
      driverPlayerId: player.id,
      driverPhone,
      seatsAvailable: 2,
      costOption: 'Free Lift',
    });
  };

  const claimSub = async (sub: SubRequest) => {
    if (!auth.isSignedIn || !auth.emailVerified) {
      auth.openSignIn();
      setFeedback('Sign in to accept a sub request.');
      return;
    }
    const registeredPlayer = accountPlayers.find(
      (entry) =>
        entry.availableToSub === true &&
        (entry.leagueId === sub.leagueId || sub.visibility === 'open-network')
    );
    if (!registeredPlayer) {
      setFeedback('Turn on Available to Sub in your profile before accepting a request.');
      return;
    }
    const isCrossLeaguePlayer = registeredPlayer.leagueId !== sub.leagueId;
    if (isCrossLeaguePlayer && sub.visibility !== 'open-network') {
      setFeedback('This request is limited to players registered in its league.');
      return;
    }
    if (isCrossLeaguePlayer) {
      const applied = await request(
        `/api/subs/${sub.id}/apply`,
        { playerId: registeredPlayer.id },
        true
      );
      if (applied) setFeedback('Application sent. The captain must approve you before match details are shared.');
      return;
    }
    await request(
      `/api/subs/${sub.id}/claim`,
      { playerId: registeredPlayer.id },
      true
    );
  };

  const markSubFilled = async (sub: SubRequest) => {
    const filled = await request(`/api/subs/${sub.id}/mark-filled`, {}, true);
    if (filled) setFeedback('Sub request marked Filled.');
  };

  const viewMatchdayPass = async (sub: SubRequest) => {
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Sign in again to view your matchday pass.');
      const response = await fetch(`/api/subs/${sub.id}/matchday-pass`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = (await response.json()) as { pass?: MatchdayPassView; error?: string };
      if (!response.ok || !result.pass) {
        throw new Error(result.error || 'Could not load this matchday pass.');
      }
      setMatchdayPass(result.pass);
      setFeedback('');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not load this matchday pass.');
    }
  };

  const startRosterApplication = (opening: PublicRosterOpening) => {
    if (!auth.isSignedIn || !auth.emailVerified) {
      auth.openSignIn();
      setFeedback('Sign in before applying for an open roster spot.');
      return;
    }
    const profile = db.players.find(
      (entry) => entry.email.trim().toLowerCase() === auth.email?.trim().toLowerCase()
    );
    setApplicationName(profile?.name || auth.email?.split('@')[0] || '');
    setApplicationDateOfBirth(profile?.dateOfBirth || '');
    setApplicationSignature(profile?.name || '');
    setSelectedOpeningId(opening.opening.id);
  };

  const submitRosterApplication = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPublicOpening) return;
    const applied = await request(
      `/api/roster-openings/${selectedPublicOpening.opening.id}/join`,
      {
        name: applicationName.trim(),
        email: auth.email,
        dateOfBirth: applicationDateOfBirth,
        position: selectedPublicOpening.opening.position,
        gender: selectedPublicOpening.opening.gender,
        waiverSigned: applicationWaiverSigned,
        waiverSignatureName: applicationSignature.trim(),
      },
      true
    );
    if (applied) {
      setSelectedOpeningId('');
      setApplicationWaiverSigned(false);
      setApplicationSignature('');
      setFeedback('Application sent to the team captain for review.');
    }
  };

  const rosterSpotsSection = (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="space-y-3">
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-400" />
            <h2 className="font-display text-xl font-bold text-white">Open Roster Spots</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Apply to a public replacement spot from any league. Private leagues appear only when their host allows public applications or you have invite access.
          </p>
        </div>
        {publicOpenings.length ? publicOpenings.map(({ opening, league: openingLeague }) => (
          <article key={opening.id} className="w-full rounded-xl border border-white/10 bg-[#111821] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="block font-semibold text-white">{opening.teamName} · {opening.position}</span>
                <span className="mt-1 block text-xs text-emerald-200">{openingLeague.name} · {openingLeague.city} · {openingLeague.division}</span>
                <span className="mt-1 block text-xs text-slate-400">
                  {opening.gender} · {Math.max(0, (opening.playersNeeded ?? 1) - (opening.playersJoined ?? 0))} opening(s) · {opening.gamesRemaining} games remain
                </span>
                <span className="mt-1 block text-xs text-slate-300">
                  {opening.feeHandling === 'free' || opening.fee === 0
                    ? 'Free replacement — previous player covered the team fee'
                    : `Replacement takes over $${opening.fee.toFixed(2)} remaining balance`}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => startRosterApplication({ opening, league: openingLeague })}
                className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50"
              >
                Apply for spot
              </button>
            </div>
          </article>
        )) : (
          <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">
            {openingsError || 'No open roster spots are available right now.'}
          </p>
        )}
        {selectedPublicOpening && (
          <form onSubmit={submitRosterApplication} className="space-y-3 rounded-xl border border-emerald-400/20 bg-[#111821] p-4">
            <h3 className="font-semibold text-white">Apply to {selectedPublicOpening.opening.teamName}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-300">Full name
                <input required maxLength={80} value={applicationName} onChange={(event) => setApplicationName(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
              </label>
              <label className="text-xs text-slate-300">Date of birth
                <input required type="date" value={applicationDateOfBirth} onChange={(event) => setApplicationDateOfBirth(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
              </label>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={applicationWaiverSigned} onChange={(event) => setApplicationWaiverSigned(event.target.checked)} className="mt-0.5" />
              <span>I have read and agree to the league waiver and eligibility requirements.</span>
            </label>
            <label className="block text-xs text-slate-300">Electronic signature
              <input required maxLength={120} value={applicationSignature} onChange={(event) => setApplicationSignature(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || !applicationWaiverSigned} className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">Send application</button>
              <button type="button" onClick={() => setSelectedOpeningId('')} className="rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-slate-300">Cancel</button>
            </div>
          </form>
        )}
        <a href="/teams" className="inline-flex min-h-10 items-center rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:text-white">
          Manage team recruitment in Clubhouse
        </a>
      </section>
      <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
        <div className="mb-3 flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-emerald-400" />
          <h2 className="font-display text-xl font-bold text-white">Team Invitations</h2>
        </div>
        {incomingInvites.length ? incomingInvites.map((invite) => (
          <article key={invite.id} className="mb-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
            <p className="font-semibold text-white">{invite.teamName}</p>
            <p className="mt-1 text-xs text-slate-400">{invite.leagueName} · {invite.position} · {invite.feeDue ? `$${invite.feeDue} due` : 'No fee due'}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => void respondToInvite(invite.id, 'accept')} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer">Accept</button>
              <button type="button" disabled={busy} onClick={() => void respondToInvite(invite.id, 'decline')} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 disabled:opacity-50 cursor-pointer">Decline</button>
            </div>
          </article>
        )) : <p className="text-sm text-slate-400">No pending team invitations.</p>}
        <div className="mt-4 border-t border-white/10 pt-4">
          <TeamRegistrationInvites
            onDatabaseUpdate={onDatabaseUpdate}
            rulesSummary={db.brand.rulesSummary}
            waiverDocumentUrl={db.brand.waiverDocumentUrl}
            waiverDocumentName={db.brand.waiverDocumentName}
          />
        </div>
      </section>
    </div>
  );

  const respondToSubApplication = async (
    sub: SubRequest,
    applicantId: string,
    decision: 'accept' | 'decline'
  ) => {
    const captainId = db.teams.find((entry) => entry.id === sub.teamId)?.captainId;
    const captainPlayer = accountPlayers.find((entry) => entry.id === captainId);
    if (!captainPlayer) return;
    await request(`/api/subs/${sub.id}/respond`, {
      captainPlayerId: captainPlayer.id,
      applicantPlayerId: applicantId,
      decision,
    }, true);
  };

  const respondToInvite = async (inviteId: string, decision: 'accept' | 'decline') => {
    const responseDecision = decision === 'accept' ? 'Accepted' : 'Declined';
    const result = await request(
      `/api/invites/${inviteId}/respond`,
      { decision: responseDecision },
      true
    );
    if (result) setFeedback(decision === 'accept' ? 'Team invitation accepted.' : 'Team invitation declined.');
  };

  const directMessagesSection = (
    <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-white">1-on-1 Messages</h2>
          <p className="mt-1 text-xs text-slate-400">
            Send a private message to any player listed in a public league or event.
          </p>
        </div>
        {peerPlayers.length > 0 && (
          <select
            aria-label="Choose message recipient"
            value={peer?.id || ''}
            onChange={(event) => {
              setPeerId(event.target.value);
              setReplyToDirectMessageId('');
            }}
            className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
          >
            {peerPlayers.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} — {db.leagues.find((entryLeague) => entryLeague.id === entry.leagueId)?.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {messagePlayer && peer ? (
        <>
          <div className="my-4 max-h-96 min-h-40 space-y-2 overflow-y-auto">
            {thread.length ? thread.map((entry) => (
              <article key={entry.id} className="rounded-lg border border-white/5 bg-[#090D12] p-3">
                <div className="flex justify-between gap-3 text-[11px] text-slate-400">
                  <span className="font-semibold text-emerald-300">{entry.fromName}</span>
                  <time>{new Date(entry.timestamp).toLocaleString()}</time>
                </div>
                {entry.replyToMessageId && (() => {
                  const repliedTo = thread.find((message) => message.id === entry.replyToMessageId);
                  return repliedTo ? (
                    <div className="mt-2 border-l-2 border-emerald-400/40 pl-2 text-xs text-slate-400">
                      <span className="font-semibold text-emerald-300">{repliedTo.fromName}: </span>
                      {repliedTo.text.slice(0, 140)}
                    </div>
                  ) : null;
                })()}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{entry.text}</p>
                <button
                  type="button"
                  onClick={() => setReplyToDirectMessageId(entry.id)}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-emerald-400/40 hover:text-white"
                >
                  <MessageCircle className="h-3 w-3" />
                  Reply
                </button>
              </article>
            )) : <p className="py-10 text-center text-sm text-slate-500">Start a conversation with {peer.name}.</p>}
          </div>
          {replyToDirectMessage && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border-l-2 border-emerald-400/50 bg-[#090D12] px-3 py-2 text-xs text-slate-400">
              <span>
                Replying to <strong className="text-emerald-300">{replyToDirectMessage.fromName}</strong>:{' '}
                {replyToDirectMessage.text.slice(0, 140)}
              </span>
              <button
                type="button"
                onClick={() => setReplyToDirectMessageId('')}
                className="shrink-0 rounded px-2 py-1 text-slate-300 hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
          <form onSubmit={sendDirectMessage} className="flex gap-2 border-t border-white/10 pt-4">
            <input
              required
              maxLength={1000}
              value={messageText}
              onChange={(event) => setMessageText(event.target.value)}
              placeholder={replyToDirectMessage ? 'Write your reply…' : `Message ${peer.name}…`}
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
            />
            <button disabled={busy} className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer">
              {replyToDirectMessage ? 'Reply' : 'Send'}
            </button>
          </form>
        </>
      ) : (
        <p className="py-12 text-center text-sm text-slate-400">
          Join a public league to message players across the public directory.
        </p>
      )}
    </section>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 pb-24 sm:px-6">
      <header className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
        {playerWideOnly && (
          <button
            type="button"
            onClick={section === 'my-leagues' ? onBrowseLeagues : onBackToDashboard}
            className="mb-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/5"
          >
            <ArrowLeft className="h-4 w-4" /> {section === 'my-leagues' ? 'Back to Leagues' : 'Back to Dashboard'}
          </button>
        )}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
              {playerWideOnly ? 'Player workspace' : 'Community'}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold text-white">
              {playerWideOnly
                ? section === 'my-leagues'
                  ? 'My Leagues'
                  : sectionInfo?.label || 'Player Tools'
                : league
                  ? 'Your league community'
                  : 'Ball Out Multi-Sport Community'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              {playerWideOnly
                ? section === 'my-leagues'
                  ? 'Open a league hub for your schedule, standings, and matchday details.'
                  : sectionInfo?.description || 'Player tools for your leagues.'
                : 'Soccer, Basketball, and Volleyball share the Players Community; each league keeps its own separate conversation, alongside polls, private messages, rides, and sub requests.'}
            </p>
          </div>
          {!playerWideOnly && lockToActiveLeague ? (
            <div className="flex flex-wrap gap-2">
              {selectedLeagueId && (
                <button
                  type="button"
                  aria-pressed={leagueId === selectedLeagueId}
                  onClick={() => setLeagueId(selectedLeagueId)}
                  className={`min-h-10 rounded-lg px-3 py-2 text-xs font-semibold ${
                    leagueId === selectedLeagueId
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  Active league
                </button>
              )}
              <button
                type="button"
                aria-pressed={!leagueId}
                onClick={() => setLeagueId('')}
                className={`min-h-10 rounded-lg px-3 py-2 text-xs font-semibold ${
                  !leagueId
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-white/15 text-slate-300 hover:text-white'
                }`}
              >
                Players Community
              </button>
            </div>
          ) : !playerWideOnly && db.leagues.length > 0 ? (
            <label className="text-xs font-semibold text-slate-300">
              Browse league community
              <select
                aria-label="Select community league"
                value={league?.id || ''}
                onChange={(event) => {
                  const nextLeagueId = event.target.value;
                  setLeagueId(nextLeagueId);
                  if (nextLeagueId) onSelectLeague(nextLeagueId);
                }}
                className="mt-1.5 block min-h-10 w-full min-w-56 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              >
                <option value="">All Community</option>
                {db.leagues.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {!playerWideOnly && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleSections.map((item) => {
              const label =
                item.id === 'chat' && !hasLiveEvent ? 'Community Chat' : item.label;
              const description =
                item.id === 'chat' && !hasLiveEvent
                  ? 'Share posts and replies. Polls are available while an event is live.'
                  : item.description;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`${label}. ${description}`}
                  aria-pressed={section === item.id}
                  onClick={() => setSection(item.id)}
                  className={`flex min-h-16 items-center rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    section === item.id
                      ? 'border-emerald-400/50 bg-emerald-500/10'
                      : 'border-white/10 bg-[#090D12] hover:border-white/25'
                  }`}
                >
                  <span className="text-xs font-bold text-white">{label}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {playerWideOnly && section === 'my-leagues' && (
        <section className="space-y-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white">My Leagues</h2>
            <p className="mt-1 text-sm text-slate-400">Open a league hub for your schedule, standings, and matchday details.</p>
          </div>
          {myLeagues.length ? myLeagues.map((myLeague) => {
            const memberships = accountPlayers.filter((entry) => entry.leagueId === myLeague.id);
            const isHost = hostedLeagueIds.has(myLeague.id);
            const isPlayer =
              memberships.length > 0 || captainTeamLeagueIds.includes(myLeague.id);
            const teamNames = Array.from(new Set(
              memberships
                .map((membership) => db.teams.find((entry) => entry.id === membership.teamId)?.name)
                .filter((name): name is string => Boolean(name))
            ));
            return (
              <div key={myLeague.id} className="space-y-3">
                <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111821] p-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-white">
                        <button
                          type="button"
                          onClick={() => onOpenLeague(myLeague.id)}
                          className="text-left hover:text-emerald-200"
                        >
                          {myLeague.name}
                        </button>
                      </h3>
                      {isHost && (
                        <span className="rounded-full border border-emerald-300/25 bg-emerald-300/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-200">
                          Host
                        </span>
                      )}
                      {isPlayer && (
                        <span className="rounded-full border border-sky-300/25 bg-sky-300/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-200">
                          Player
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {[myLeague.city, teamNames.join(', ') || (isHost ? 'Hosted by you' : 'Player membership')].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {memberships.length > 0 && !isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          setHostMessageLeagueId((current) =>
                            current === myLeague.id ? '' : myLeague.id
                          )
                        }
                        aria-expanded={hostMessageLeagueId === myLeague.id}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                      >
                        <MessageCircle className="h-4 w-4" /> Message host
                      </button>
                    )}
                    <button type="button" onClick={() => onOpenLeague(myLeague.id)} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950">
                      Open league hub
                    </button>
                  </div>
                </article>
                {hostMessageLeagueId === myLeague.id && memberships.length > 0 && !isHost && (
                  <SupportDeskPanel
                    db={db}
                    mode="player"
                    initialLeagueId={myLeague.id}
                    onDatabaseUpdate={onDatabaseUpdate}
                  />
                )}
              </div>
            );
          }) : (
            <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">
              {!auth.isSignedIn
                ? 'Sign in to see the leagues you play in or host.'
                : auth.isHostAdmin
                  ? 'No leagues are connected to your host account yet. You can still browse public leagues and events.'
                  : 'You are not registered in a league yet.'}{' '}
              {!auth.isSignedIn && (
                <button type="button" onClick={auth.openSignIn} className="font-semibold text-emerald-300 underline">
                  Sign in
                </button>
              )}{' '}
              <button type="button" onClick={onBrowseLeagues} className="font-semibold text-emerald-300 underline">Browse leagues and events.</button>
            </p>
          )}
        </section>
      )}

      {playerWideOnly && section === 'scout' && (
        <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div className="flex items-start gap-3">
            <Bell className="mt-1 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <h2 className="font-display text-xl font-bold text-white">Scout Your League</h2>
              <p className="mt-1 text-sm text-slate-400">
                Follow public leagues to get an in-app alert when they publish a new community update. Alerts are checked every 15 seconds while you are signed in.
              </p>
            </div>
          </div>
          {!auth.isSignedIn || !auth.emailVerified ? (
            <button type="button" onClick={auth.openSignIn} className="rounded-lg border border-emerald-400/30 px-4 py-2 text-xs font-semibold text-emerald-200">
              Sign in to follow leagues
            </button>
          ) : scoutLeagues.length === 0 ? (
            <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm text-slate-400">No public leagues are available to follow yet.</p>
          ) : (
            <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#090D12]">
              {scoutLeagues.map((scoutLeague) => {
                const isFollowed = followedLeagueIds.has(scoutLeague.id);
                return (
                  <article key={scoutLeague.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <h3 className="font-semibold text-white">{scoutLeague.name}</h3>
                      <p className="mt-1 text-xs text-slate-400">
                        {scoutLeague.sport || 'soccer'} · {scoutLeague.city} · {scoutLeague.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void request('/api/community/follows', {
                        action: isFollowed ? 'unfollow' : 'follow',
                        leagueId: scoutLeague.id,
                      }, true)}
                      className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50 ${
                        isFollowed
                          ? 'border border-white/15 text-slate-300'
                          : 'bg-emerald-500 text-slate-950'
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" />
                      {isFollowed ? 'Following' : 'Follow league'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {!league && playerWideOnly && section === 'subs' ? (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-6 text-center">
          <h2 className="font-display text-xl font-bold text-white">My League Sub Requests</h2>
          <p className="mt-2 text-sm text-slate-400">
            Join or open one of your leagues to view its substitute requests here.
          </p>
        </section>
      ) : playerWideSectionIds.has(section) ? null : !league && section === 'chat' ? (
        <LeagueNewsBoard
          db={db}
          leagueId=""
          isGlobalBoard
          activePlayerId=""
          onDatabaseUpdate={onDatabaseUpdate}
        />
      ) : !league && section === 'messages' ? (
        directMessagesSection
      ) : !league ? (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-8">
          <div className="mx-auto max-w-xl text-center">
            <Users className="mx-auto h-9 w-9 text-emerald-400" />
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-emerald-400">
              {sectionInfo?.label || 'Community'}
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">Browse the community</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-slate-400">
              {db.leagues.length > 0
                ? lockToActiveLeague
                  ? 'Choose Active league for in-league spaces or Players Community for the site-wide community.'
                  : 'Select a league above to browse its community features.'
                : 'Team-specific features will return when leagues and teams are available. Community posts remain here; polls are available while an event is live.'}
            </p>
            <button
              type="button"
              onClick={onBrowseLeagues}
              className="mt-5 min-h-11 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 cursor-pointer"
            >
              Browse Leagues
            </button>
          </div>
        </section>
      ) : (
        <>
          {!playerWideOnly && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111821] px-4 py-3">
              <div className="text-sm font-semibold text-white">{league.name}</div>
              <span className="text-xs text-slate-400">
                {player
                  ? `Signed in as ${player.name}`
                  : auth.isSignedIn && auth.emailVerified
                    ? 'Community participation is open. No team registration required.'
                    : 'Community is open to browse. Sign in to join the conversation.'}
              </span>
            </div>
          )}

          {section === 'chat' && (
            <LeagueNewsBoard
              db={db}
              leagueId={league.id}
              activePlayerId={player?.id || ''}
              onDatabaseUpdate={onDatabaseUpdate}
            />
          )}

          {section === 'ticker' && (
            <section className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="h-5 w-5 text-emerald-400" />
                  <h2 className="font-display text-xl font-bold text-white">
                    Approved Transfers, 4-Game Loans &amp; Sub Claims
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenMarket('deals', league.id)}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  Go to Market Deals →
                </button>
              </div>
              {leagueDeals.length === 0 ? (
                <p className="text-sm text-slate-400">No completed deals yet in this league.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {leagueDeals.map((deal) => (
                    <article key={deal.id} className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                      <div>
                        <div className="text-sm font-semibold text-white">{deal.summary}</div>
                        <div className="mt-0.5 text-xs text-slate-400">{deal.details}</div>
                      </div>
                      <time className="shrink-0 text-xs font-mono-num text-slate-500">
                        {new Date(deal.timestamp).toLocaleDateString()}
                      </time>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {section === 'messages' && directMessagesSection}

          {section === 'rides' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                <div className="mb-4 flex items-center gap-2">
                  <Car className="h-5 w-5 text-emerald-400" />
                  <h2 className="font-display text-xl font-bold text-white">Post a Ride Request</h2>
                </div>
                <form onSubmit={postRide} className="space-y-3">
                  <label className="block text-xs text-slate-300">Upcoming team match
                    <select value={rideMatchId} onChange={(event) => setRideMatchId(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      {teamMatches.length ? teamMatches.map((match) => <option key={match.id} value={match.id}>{match.scheduledDate} · {match.homeTeamName} vs {match.awayTeamName}</option>) : <option value="">No upcoming match</option>}
                    </select>
                  </label>
                  <input required value={rideLandmark} onChange={(event) => setRideLandmark(event.target.value)} placeholder="Public pickup landmark" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
                  <input required value={ridePhone} onChange={(event) => setRidePhone(event.target.value)} placeholder="Contact phone" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
                  <button disabled={busy || !player || !teamMatches.length} className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer">Post Ride</button>
                </form>
              </section>
              <section className="space-y-3">
                <div className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <h2 className="font-display text-xl font-bold text-white">Available Rides</h2>
                  <p className="mt-1 text-xs text-slate-400">Rides posted in {league.name}.</p>
                  <input value={driverPhone} onChange={(event) => setDriverPhone(event.target.value)} placeholder="Your phone to accept a ride" className="mt-3 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white" />
                </div>
                {rides.length ? rides.map((ride) => (
                  <article key={ride.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-white">{ride.riderName} · {ride.riderTeamName}</h3>
                        <p className="mt-1 text-xs text-slate-300">{ride.matchDate} {ride.matchTime} · {ride.venueName}</p>
                        <p className="text-xs text-slate-400">{ride.landmarkType}: {ride.landmarkName}</p>
                      </div>
                      <span className="text-xs font-semibold text-emerald-300">{ride.status}</span>
                    </div>
                    {ride.status === 'Open' && player?.id !== ride.riderPlayerId && (
                      <button type="button" disabled={busy || !driverPhone.trim() || !player} onClick={() => void acceptRide(ride)} className="mt-3 rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer">Accept Ride</button>
                    )}
                  </article>
                )) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No rides have been posted yet.</p>}
              </section>
            </div>
          )}

          {section === 'subs' && (
            <div className="space-y-3">
              <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                <h2 className="font-display text-xl font-bold text-white">Sub Requests</h2>
                <p className="mt-1 text-xs text-slate-400">
                  {playerWideOnly
                    ? 'Requests are shown only for leagues where you play, captain, or host.'
                    : 'League-only openings stay inside their league. Open Network requests reveal exact match details only after captain approval.'}
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="text-xs font-semibold text-slate-300">
                    Date
                    <select
                      value={subDateFilter}
                      onChange={(event) => setSubDateFilter(event.target.value as typeof subDateFilter)}
                      className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                    >
                      <option value="all">All upcoming</option>
                      <option value="tonight">Tonight</option>
                      <option value="week">Next 7 days</option>
                      <option value="custom">Choose date</option>
                    </select>
                  </label>
                  {subDateFilter === 'custom' && (
                    <label className="text-xs font-semibold text-slate-300">
                      Match date
                      <input type="date" value={subDate} onChange={(event) => setSubDate(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white" />
                    </label>
                  )}
                  <label className="text-xs font-semibold text-slate-300">
                    Start time or later
                    <input type="time" value={subStartTimeFilter} onChange={(event) => setSubStartTimeFilter(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white" />
                  </label>
                  <label className="text-xs font-semibold text-slate-300">
                    City
                    <select value={subCityFilter} onChange={(event) => setSubCityFilter(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">All cities</option>
                      {subCities.map((city) => <option key={city}>{city}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">
                    Venue
                    <select value={subVenueFilter} onChange={(event) => setSubVenueFilter(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">All venues</option>
                      {subVenues.map((venueName) => <option key={venueName}>{venueName}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">
                    Division
                    <select value={subDivisionFilter} onChange={(event) => setSubDivisionFilter(event.target.value as LeagueDivision | '')} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">All divisions</option>
                      {(['Male', 'Female', 'Co-Ed', 'Any'] as const).map((division) => <option key={division}>{division}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">
                    Position
                    <select value={subPositionFilter} onChange={(event) => setSubPositionFilter(event.target.value as SubRequest['positionNeeded'] | '')} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">Any position</option>
                      {(['GK', 'DEF', 'MID', 'FWD', 'ANY'] as const).map((position) => <option key={position}>{position}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-300">
                    Sub fee
                    <select value={subFeeFilter} onChange={(event) => setSubFeeFilter(event.target.value as typeof subFeeFilter)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">All fees</option>
                      <option value="free">Free to Sub</option>
                      <option value="paid">$10 Drop-In Sub Fee</option>
                    </select>
                  </label>
                </div>
                {auth.isSignedIn && !accountSubPlayer && (
                  <p className="mt-3 text-xs text-slate-400">Enable Available to Sub on a registered player profile to apply or accept a request.</p>
                )}
              </section>
              {matchdayPass && (
                <section className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-300">Temporary 1-Game Matchday Pass</p>
                      <h3 className="mt-1 font-display text-xl font-bold text-white">{matchdayPass.teamName} vs {matchdayPass.opponentName}</h3>
                      <p className="mt-1 text-sm text-slate-200">{matchdayPass.scheduledDate} · {matchdayPass.scheduledTime} · Field {matchdayPass.fieldNumber}</p>
                      <p className="text-sm text-slate-300">{matchdayPass.venueName}{matchdayPass.venueAddress ? ` · ${matchdayPass.venueAddress}` : ''}</p>
                      <p className="mt-2 text-xs text-slate-300">Your kit: <span className="font-semibold" style={{ color: matchdayPass.kitColor }}>{matchdayPass.kitColor}</span> · Opponent kit: <span className="font-semibold" style={{ color: matchdayPass.opponentKitColor }}>{matchdayPass.opponentKitColor || 'Not set'}</span></p>
                      {matchdayPass.mapsUrl && <a className="mt-2 inline-block text-xs font-semibold text-emerald-200 underline" href={matchdayPass.mapsUrl} target="_blank" rel="noreferrer">Open venue map</a>}
                    </div>
                    <button type="button" onClick={() => setMatchdayPass(null)} className="min-h-9 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200">Close pass</button>
                  </div>
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <h4 className="text-xs font-semibold text-slate-200">Opponent match lobby (view only)</h4>
                    {matchdayPass.lobbyMessages.length ? (
                      <ul className="mt-2 space-y-2">
                        {matchdayPass.lobbyMessages.map((message, index) => (
                          <li key={`${message.timestamp}-${index}`} className="text-xs text-slate-300">
                            <strong className="text-white">{message.senderName} · {message.teamName}:</strong> {message.text}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-2 text-xs text-slate-500">No match-lobby messages yet.</p>}
                  </div>
                </section>
              )}
              {captainClaimedSubs.length > 0 && (
                <section className="space-y-3 rounded-2xl border border-amber-400/20 bg-amber-400/5 p-5">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">Confirm filled sub requests</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Mark the opening filled after confirming with the substitute so it is clearly closed to your team.
                    </p>
                  </div>
                  {captainClaimedSubs.map((sub) => (
                    <article key={sub.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090D12] p-3">
                      <div>
                        <p className="text-sm font-semibold text-white">{sub.teamName} · {sub.claimedByName || 'Substitute confirmed'}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          {db.leagues.find((entry) => entry.id === sub.leagueId)?.name || sub.leagueName} · {sub.matchDate} · {sub.matchTime}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markSubFilled(sub)}
                        className="min-h-9 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                      >
                        Mark Filled
                      </button>
                    </article>
                  ))}
                </section>
              )}
              {subRequests.length ? subRequests.map((sub) => {
                const captainForRequest = sub.isCaptain ||
                  (sub.teamId === team?.id && player?.id === db.teams.find((entry) => entry.id === sub.teamId)?.captainId);
                const application = (sub.applications || []).find((entry) =>
                  accountPlayers.some((accountPlayer) => accountPlayer.id === entry.playerId)
                );
                const applicationStatus = sub.myApplicationStatus || application?.status;
                const match = db.matches.find((entry) => entry.id === sub.matchId);
                const requestLeague = db.leagues.find((entry) => entry.id === sub.leagueId);
                const subPlayer = accountPlayers.find((entry) => entry.leagueId === sub.leagueId) ||
                  accountPlayers.find((entry) => entry.availableToSub === true);
                const alreadyScheduledForThisMatch = Boolean(
                  auth.email &&
                  match &&
                  db.players.some(
                    (entry) =>
                      entry.email.trim().toLowerCase() === auth.email?.trim().toLowerCase() &&
                      (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
                  )
                );
                const alreadyClaimedAnotherSub = Boolean(
                  subPlayer &&
                  allSubRequests.some(
                    (entry) =>
                      entry.id !== sub.id &&
                      entry.matchId === sub.matchId &&
                      (entry.status === 'Claimed' || entry.status === 'Filled') &&
                      (entry.claimedByPlayerId === subPlayer.id || entry.matchdayPassAvailable)
                  )
                );
                const acceptingPosition = subPlayer?.position;
                const positionMatches =
                  sub.positionNeeded === 'ANY' || acceptingPosition === sub.positionNeeded;
                const crossLeaguePlayer = Boolean(subPlayer && subPlayer.leagueId !== sub.leagueId);
                const canAccept =
                  auth.isSignedIn &&
                  auth.emailVerified &&
                  Boolean(subPlayer) &&
                  subPlayer?.availableToSub === true &&
                  subPlayer?.teamId !== sub.teamId &&
                  (!subPlayer?.suspendedNextMatch) &&
                  positionMatches &&
                  (!crossLeaguePlayer || sub.visibility === 'open-network') &&
                  !alreadyScheduledForThisMatch &&
                  !alreadyClaimedAnotherSub;
                return (
                  <article key={sub.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-white">{sub.teamName} needs {sub.positionNeeded}</h3>
                        <p className="mt-1 text-xs text-emerald-200">{requestLeague?.name || sub.leagueName} · {sub.city || requestLeague?.city} · {sub.division || requestLeague?.division}</p>
                        <p className="mt-1 text-xs text-slate-300">{sub.matchDate} · {sub.matchTime} · {sub.venue || (sub.fieldLocation || 'Venue shared after approval')}</p>
                        <p className="text-xs text-slate-400">
                          {sub.skillLevel} · {sub.subFee} · {sub.filledAt ? 'Filled' : sub.status}
                          {(sub.status === 'Claimed' || sub.status === 'Filled') && sub.claimedByName ? ` by ${sub.claimedByName}` : ''}
                          {(sub.applications || []).length ? ` · ${(sub.applications || []).length} applicant(s)` : ''}
                        </p>
                      </div>
                      {sub.status === 'Open' && canAccept && !applicationStatus && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void claimSub(sub)}
                          className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
                        >
                          {crossLeaguePlayer ? 'I Can Sub' : 'Accept Sub Request'}
                        </button>
                      )}
                      {sub.status === 'Open' && auth.isSignedIn && auth.emailVerified && !accountSubPlayer && (
                        <span className="text-xs text-slate-400">Enable Available to Sub in your profile to accept.</span>
                      )}
                      {sub.status === 'Open' && applicationStatus === 'Pending' && (
                        <span className="text-xs font-semibold text-amber-300">Waiting for captain approval</span>
                      )}
                      {sub.matchdayPassAvailable && (
                        <button type="button" onClick={() => void viewMatchdayPass(sub)} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950">
                          View matchday pass
                        </button>
                      )}
                      {sub.status === 'Open' && subPlayer && !positionMatches && (
                        <span className="text-xs text-slate-400">Your profile position does not match {sub.positionNeeded}.</span>
                      )}
                      {sub.status === 'Open' && !auth.isSignedIn && (
                        <button
                          type="button"
                          onClick={() => {
                            auth.openSignIn();
                            setFeedback('Sign in to accept a sub request.');
                          }}
                          className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 cursor-pointer"
                        >
                          Sign in to Accept
                        </button>
                      )}
                      {sub.status === 'Open' && auth.isSignedIn && !auth.emailVerified && (
                        <span className="text-xs text-slate-400">Verify your email to accept.</span>
                      )}
                      {applicationStatus && applicationStatus !== 'Pending' && !sub.matchdayPassAvailable && (
                        <span className="text-xs font-semibold text-slate-300">Your application: {applicationStatus}</span>
                      )}
                    </div>
                    {captainForRequest && (sub.applications || []).filter((entry) => entry.status === 'Pending').length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                        {(sub.applications || []).filter((entry) => entry.status === 'Pending').map((entry) => (
                          <div key={entry.playerId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-slate-200">{entry.playerName} applied</span>
                            <span className="flex gap-2">
                              <button type="button" disabled={busy} onClick={() => void respondToSubApplication(sub, entry.playerId, 'accept')} className="rounded bg-emerald-500 px-2.5 py-1.5 font-bold text-slate-950 disabled:opacity-50 cursor-pointer">Accept</button>
                              <button type="button" disabled={busy} onClick={() => void respondToSubApplication(sub, entry.playerId, 'decline')} className="rounded border border-white/15 px-2.5 py-1.5 text-slate-300 disabled:opacity-50 cursor-pointer">Decline</button>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              }) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No upcoming requests match these filters.</p>}
            </div>
          )}

        </>
      )}
      {playerWideOnly && section === 'rosters' && rosterSpotsSection}
    </div>
  );
};
