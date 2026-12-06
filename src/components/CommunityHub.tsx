import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Car, MessageCircle, Users, UserPlus } from 'lucide-react';
import type { LeagueDatabase, Player, PlayerPosition, RideRequest, SubRequest } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { LeagueNewsBoard } from './LeagueNewsBoard.tsx';
import { TeamRegistrationInvites } from './TeamRegistrationInvites.tsx';

export type CommunitySection = 'chat' | 'messages' | 'rides' | 'subs' | 'rosters' | 'ticker';

interface CommunityHubProps {
  db: LeagueDatabase;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onBrowseLeagues: () => void;
  onOpenRegister: (leagueId: string, mode?: 'team' | 'split' | 'solo' | 'waitlist') => void;
  onOpenMarket: (tab: 'deals', leagueId: string) => void;
  initialSection?: CommunitySection;
}

const sections: { id: CommunitySection; label: string; description: string }[] = [
  { id: 'chat', label: 'League Chat & Polls', description: 'Post to your league and create polls with your own response choices.' },
  { id: 'messages', label: '1-on-1 Messages', description: 'Message players in your selected league privately.' },
  { id: 'rides', label: 'Ride Hub', description: 'Coordinate matchday rides and pickups.' },
  { id: 'subs', label: 'Sub Requests', description: 'Request match cover, apply, and review applications as a team.' },
  { id: 'rosters', label: 'Roster Invites & Open Spots', description: 'Find available roster spots and respond to team invitations.' },
  { id: 'ticker', label: 'Transfer Ticker', description: 'See completed transfers, loans, and substitute claims.' },
];

export const CommunityHub: React.FC<CommunityHubProps> = ({
  db,
  onDatabaseUpdate,
  onBrowseLeagues,
  onOpenRegister,
  onOpenMarket,
  initialSection = 'chat',
}) => {
  const auth = useAppAuth();
  const [section, setSection] = useState<CommunitySection>(initialSection);
  const [leagueId, setLeagueId] = useState(db.leagues[0]?.id || '');
  const [peerId, setPeerId] = useState('');
  const [messageText, setMessageText] = useState('');
  const [rideLandmark, setRideLandmark] = useState('');
  const [ridePhone, setRidePhone] = useState('');
  const [rideMatchId, setRideMatchId] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [subMatchId, setSubMatchId] = useState('');
  const [subPosition, setSubPosition] = useState<PlayerPosition | 'ANY'>('ANY');
  const [subFee, setSubFee] = useState('Free / Covered by Team');
  const [openingId, setOpeningId] = useState('');
  const [teamOpeningId, setTeamOpeningId] = useState('');
  const [openingName, setOpeningName] = useState('');
  const [openingEmail, setOpeningEmail] = useState('');
  const [openingSignature, setOpeningSignature] = useState('');
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [rosterPlayersNeeded, setRosterPlayersNeeded] = useState(1);
  const [rosterOpeningFee, setRosterOpeningFee] = useState('');
  const [rosterInviteName, setRosterInviteName] = useState('');
  const [rosterInviteEmail, setRosterInviteEmail] = useState('');
  const [rosterInvitePosition, setRosterInvitePosition] = useState<PlayerPosition>('MID');
  const [rosterInviteGender, setRosterInviteGender] = useState<'Male' | 'Female'>('Male');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const league = db.leagues.find((entry) => entry.id === leagueId);
  const sectionInfo = sections.find((entry) => entry.id === section);
  const leaguePlayers = useMemo(
    () => db.players.filter((player) => player.leagueId === league?.id),
    [db.players, league?.id]
  );
  const accountEmail = auth.email?.trim().toLowerCase();
  const player: Player | undefined =
    auth.isSignedIn && auth.emailVerified && accountEmail
      ? leaguePlayers.find((entry) => entry.email.trim().toLowerCase() === accountEmail)
      : undefined;
  const team = db.teams.find((entry) => entry.id === player?.teamId);
  const peerPlayers = leaguePlayers.filter((entry) => entry.id !== player?.id);
  const peer =
    peerPlayers.find((entry) => entry.id === peerId) || peerPlayers[0];
  const thread = db.directMessages
    .filter(
      (entry) =>
        player &&
        peer &&
        ((entry.fromPlayerId === player.id && entry.toPlayerId === peer.id) ||
          (entry.fromPlayerId === peer.id && entry.toPlayerId === player.id))
    )
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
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
  const subRequests = db.subRequests.filter((request) => request.leagueId === league?.id);
  const isPendingInvite = (invite: LeagueDatabase['teamInvites'][number]) =>
    invite.status === 'Pending' || invite.status === 'Payment Pending';
  const hasOpenSpots = (opening: NonNullable<LeagueDatabase['rosterOpenings']>[number]) => {
    const pending = db.teamInvites.filter(
      (invite) =>
        invite.rosterOpeningId === opening.id &&
        (invite.source === 'open-roster' || invite.source === 'open-roster-application') &&
        isPendingInvite(invite)
    ).length;
    return (
      (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + pending <
      Math.max(1, opening.playersNeeded ?? 1)
    );
  };
  const openings = (db.rosterOpenings || []).filter(
    (opening) =>
      opening.leagueId === league?.id &&
      opening.status === 'Open' &&
      hasOpenSpots(opening)
  );
  const incomingInvites = db.teamInvites.filter(
    (invite) =>
      invite.leagueId === league?.id &&
      invite.invitedEmail?.trim().toLowerCase() === player?.email.trim().toLowerCase() &&
      invite.status === 'Pending' &&
      invite.source !== 'program-registration' &&
      invite.source !== 'open-roster' &&
      invite.source !== 'open-roster-application'
  );
  const teamOpenings = (db.rosterOpenings || []).filter(
    (opening) =>
      opening.teamId === team?.id &&
      opening.status === 'Open' &&
      hasOpenSpots(opening)
  );
  const rosterApplications = db.teamInvites.filter(
    (invite) =>
      invite.leagueId === league?.id &&
      invite.teamId === team?.id &&
      invite.source === 'open-roster-application' &&
      invite.status === 'Pending'
  );
  const myRosterApplications = db.teamInvites.filter(
    (invite) =>
      invite.leagueId === league?.id &&
      invite.source === 'open-roster-application' &&
      invite.invitedEmail?.trim().toLowerCase() === accountEmail &&
      invite.status !== 'Accepted'
  );
  const leagueDeals = useMemo(
    () => db.doneDeals.filter((deal) => deal.leagueId === league?.id),
    [db.doneDeals, league?.id]
  );
  const reservedOpeningSlots = team
    ? (db.rosterOpenings || [])
        .filter((opening) => opening.teamId === team.id && opening.status === 'Open')
        .reduce(
          (total, opening) =>
            total +
            Math.max(
              0,
              Math.max(1, opening.playersNeeded ?? 1) -
                (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0))
            ),
          0
        )
    : 0;
  const pendingNonOpeningInvites = team
    ? db.teamInvites.filter(
        (invite) =>
          invite.teamId === team.id &&
          (!invite.rosterOpeningId ||
            !(db.rosterOpenings || []).some(
              (opening) =>
                opening.id === invite.rosterOpeningId &&
                opening.status === 'Open'
            )) &&
          isPendingInvite(invite)
      ).length
    : 0;
  const rosterCapacity = team
    ? Math.max(
        0,
        Math.min(team.rosterLimit || league?.rosterMaxCap || 0, league?.rosterMaxCap || 0) -
          db.players.filter((entry) => entry.teamId === team.id).length -
          reservedOpeningSlots -
          pendingNonOpeningInvites
      )
    : 0;
  const canManageTeamRoster = Boolean(team && player?.isCaptain);

  useEffect(() => {
    if (!peerPlayers.some((entry) => entry.id === peerId)) setPeerId(peerPlayers[0]?.id || '');
    if (!teamMatches.some((match) => match.id === rideMatchId)) setRideMatchId(teamMatches[0]?.id || '');
    if (!teamMatches.some((match) => match.id === subMatchId)) setSubMatchId(teamMatches[0]?.id || '');
  }, [peerPlayers, peerId, teamMatches, rideMatchId, subMatchId]);

  useEffect(() => {
    if (!teamOpenings.some((opening) => opening.id === teamOpeningId)) {
      setTeamOpeningId(teamOpenings[0]?.id || '');
    }
  }, [teamOpenings, teamOpeningId]);

  useEffect(() => {
    if (auth.email && !openingEmail) setOpeningEmail(auth.email);
  }, [auth.email, openingEmail]);

  useEffect(() => {
    if (!leagueId && db.leagues[0]) setLeagueId(db.leagues[0].id);
  }, [db.leagues, leagueId]);

  const request = async (url: string, body: object, authenticated = false) => {
    setBusy(true);
    setFeedback('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authenticated) {
        const token = await auth.getToken();
        if (!token) {
          auth.openSignIn();
          throw new Error('Sign in with the player account to continue.');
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
    if (!player || !peer || !messageText.trim()) return;
    const sent = await request('/api/clubhouse/dm', {
      fromPlayerId: player.id,
      fromName: player.name,
      toPlayerId: peer.id,
      toName: peer.name,
      text: messageText,
    }, true);
    if (sent) setMessageText('');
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

  const postSubRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    const match = teamMatches.find((entry) => entry.id === subMatchId);
    if (!player || !team || !match) {
      setFeedback('A player on a team with an upcoming match is required to post a sub request.');
      return;
    }
    await request('/api/subs', {
      leagueId: league?.id,
      matchId: match.id,
      teamId: team.id,
      requestedByPlayerId: player.id,
      positionNeeded: subPosition,
      subFee,
    }, true);
  };

  const applyForSub = async (sub: SubRequest) => {
    if (!player) {
      setFeedback('Select a player in this league before applying for a sub request.');
      return;
    }
    await request(`/api/subs/${sub.id}/apply`, { playerId: player.id }, true);
  };

  const respondToSubApplication = async (
    sub: SubRequest,
    applicantId: string,
    decision: 'accept' | 'decline'
  ) => {
    if (!player) return;
    await request(`/api/subs/${sub.id}/respond`, {
      captainPlayerId: player.id,
      applicantPlayerId: applicantId,
      decision,
    }, true);
  };

  const joinRosterOpening = async (event: React.FormEvent) => {
    event.preventDefault();
    const opening = openings.find((entry) => entry.id === openingId);
    if (!opening) {
      setFeedback('Choose an open roster spot first.');
      return;
    }
    const joined = await request(`/api/roster-openings/${opening.id}/join`, {
      name: openingName,
      email: openingEmail,
      position: opening.position,
      gender: opening.gender,
      waiverSigned: waiverAccepted,
      waiverSignatureName: openingSignature,
    }, true);
    if (joined) {
      setOpeningName('');
      setOpeningEmail('');
      setOpeningSignature('');
      setWaiverAccepted(false);
      setFeedback('Your application was sent to the team captain for approval.');
    }
  };

  const respondToRosterApplication = async (
    applicationId: string,
    decision: 'accept' | 'decline'
  ) => {
    const updated = await request(
      `/api/roster-applications/${applicationId}/respond`,
      { decision },
      true
    );
    if (updated) {
      setFeedback(decision === 'accept' ? 'Player application approved.' : 'Player application declined.');
    }
  };

  const postRosterOpening = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!team || !player || !player.isCaptain) {
      setFeedback('Only the captain of your selected team can post an open roster spot.');
      return;
    }
    const fee = Number(rosterOpeningFee || league?.entryFeeTeam || 0);
    const posted = await request(
      `/api/teams/${team.id}/roster-openings`,
      {
        playerId: player.id,
        playersNeeded: rosterPlayersNeeded,
        fee,
        position: rosterInvitePosition,
        gender: rosterInviteGender,
      },
      Boolean(team.stripeCustomerId)
    );
    if (posted) {
      setRosterPlayersNeeded(1);
      setRosterOpeningFee('');
    }
  };

  const invitePlayerToRoster = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!team || !player || !player.isCaptain || !rosterInviteName.trim() || !rosterInviteEmail.trim()) {
      setFeedback('A captain must provide the invited player’s name and email.');
      return;
    }
    const opening = teamOpenings.find((entry) => entry.id === teamOpeningId);
    if (team.stripeCustomerId && !opening) {
      setFeedback('Select an open roster spot before sending a secure invitation.');
      return;
    }
    const url = team.stripeCustomerId && opening
      ? `/api/teams/${team.id}/roster-openings/${opening.id}/invites`
      : `/api/teams/${team.id}/invite`;
    const invited = await request(
      url,
      {
        invitedName: rosterInviteName,
        invitedEmail: rosterInviteEmail,
        invitedByPlayerId: player.id,
        invitedGender: rosterInviteGender,
        position: rosterInvitePosition,
      },
      Boolean(team.stripeCustomerId)
    );
    if (invited) {
      setRosterInviteName('');
      setRosterInviteEmail('');
    }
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

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 pb-24 sm:px-6">
      <header className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">Community</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-white">Your league community</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              League conversations, custom polls, private messages, rides, sub requests, and open roster spots live here.
            </p>
          </div>
          {db.leagues.length > 0 && (
            <label className="text-xs font-semibold text-slate-300">
              Browse league community
              <select
                aria-label="Select community league"
                value={league?.id || ''}
                onChange={(event) => setLeagueId(event.target.value)}
                className="mt-1.5 block min-h-10 w-full min-w-56 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              >
                {db.leagues.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={section === item.id}
              onClick={() => setSection(item.id)}
              className={`min-h-16 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                section === item.id
                  ? 'border-emerald-400/50 bg-emerald-500/10'
                  : 'border-white/10 bg-[#090D12] hover:border-white/25'
              }`}
            >
              <span className="block text-xs font-bold text-white">{item.label}</span>
              <span className="mt-1 block text-[11px] leading-4 text-slate-400">{item.description}</span>
            </button>
          ))}
        </div>
      </header>

      {feedback && (
        <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/5 px-4 py-3 text-sm text-amber-200">
          {feedback}
        </p>
      )}

      {!league || !player ? (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-8">
          <div className="mx-auto max-w-xl text-center">
            <Users className="mx-auto h-9 w-9 text-emerald-400" />
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-emerald-400">
              {sectionInfo?.label || 'Community'}
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">
              {league ? `Register for ${league.name} to use this feature` : 'Register for a league to join the community'}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-slate-400">
              {sectionInfo?.description}
            </p>
            <button
              type="button"
              onClick={() => {
                if (league) onOpenRegister(league.id, 'team');
                else onBrowseLeagues();
              }}
              className="mt-5 min-h-11 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 cursor-pointer"
            >
              {league ? 'Register for a League' : 'Browse Leagues'}
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111821] px-4 py-3">
            <div className="text-sm font-semibold text-white">{league.name}</div>
            <span className="text-xs text-slate-400">
              {player
                ? `Signed in as ${player.name}`
                : 'Join a team in this league to post and message as yourself.'}
            </span>
          </div>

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

          {section === 'messages' && (
            <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
              <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">1-on-1 Messages</h2>
                  <p className="mt-1 text-xs text-slate-400">Private messages are limited to players in {league.name}.</p>
                </div>
                {peerPlayers.length > 0 && (
                  <select
                    aria-label="Choose message recipient"
                    value={peer?.id || ''}
                    onChange={(event) => setPeerId(event.target.value)}
                    className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                  >
                    {peerPlayers.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                  </select>
                )}
              </div>
              {player && peer ? (
                <>
                  <div className="my-4 max-h-96 min-h-40 space-y-2 overflow-y-auto">
                    {thread.length ? thread.map((entry) => (
                      <article key={entry.id} className="rounded-lg border border-white/5 bg-[#090D12] p-3">
                        <div className="flex justify-between gap-3 text-[11px] text-slate-400">
                          <span className="font-semibold text-emerald-300">{entry.fromName}</span>
                          <time>{new Date(entry.timestamp).toLocaleString()}</time>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{entry.text}</p>
                      </article>
                    )) : <p className="py-10 text-center text-sm text-slate-500">Start a conversation with {peer.name}.</p>}
                  </div>
                  <form onSubmit={sendDirectMessage} className="flex gap-2 border-t border-white/10 pt-4">
                    <input
                      required
                      maxLength={1000}
                      value={messageText}
                      onChange={(event) => setMessageText(event.target.value)}
                      placeholder={`Message ${peer.name}…`}
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                    <button disabled={busy} className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer">
                      Send
                    </button>
                  </form>
                </>
              ) : (
                <p className="py-12 text-center text-sm text-slate-400">Join {league.name} to message its players.</p>
              )}
            </section>
          )}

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
            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                <div className="mb-4 flex items-center gap-2">
                  <UserPlus className="h-5 w-5 text-emerald-400" />
                  <h2 className="font-display text-xl font-bold text-white">Request a Sub</h2>
                </div>
                {team ? (
                  <form onSubmit={postSubRequest} className="space-y-3">
                    <label className="block text-xs text-slate-300">Match
                      <select value={subMatchId} onChange={(event) => setSubMatchId(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                        {teamMatches.length ? teamMatches.map((match) => <option key={match.id} value={match.id}>{match.scheduledDate} · {match.homeTeamName} vs {match.awayTeamName}</option>) : <option value="">No upcoming team matches</option>}
                      </select>
                    </label>
                    <label className="block text-xs text-slate-300">Position needed
                      <select value={subPosition} onChange={(event) => setSubPosition(event.target.value as PlayerPosition | 'ANY')} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white">
                        {(['ANY', 'GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position} value={position}>{position}</option>)}
                      </select>
                    </label>
                    <input value={subFee} onChange={(event) => setSubFee(event.target.value)} maxLength={80} placeholder="Fee or team coverage" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
                    <button disabled={busy || !teamMatches.length} className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer">Post Sub Request</button>
                  </form>
                ) : <p className="text-sm text-slate-400">Join a team in this league to post a sub request.</p>}
              </section>
              <section className="space-y-3">
                <div className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <h2 className="font-display text-xl font-bold text-white">Sub Requests</h2>
                  <p className="mt-1 text-xs text-slate-400">Players apply first. The requesting team reviews and accepts or declines each application.</p>
                </div>
                {subRequests.length ? subRequests.map((sub) => {
                  const captainForRequest = sub.teamId === team?.id && player?.id === db.teams.find((entry) => entry.id === sub.teamId)?.captainId;
                  const application = (sub.applications || []).find((entry) => entry.playerId === player?.id);
                  return (
                    <article key={sub.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold text-white">{sub.teamName} needs {sub.positionNeeded}</h3>
                          <p className="mt-1 text-xs text-slate-300">{sub.matchDate} · {sub.matchTime} · {sub.fieldLocation}</p>
                          <p className="text-xs text-slate-400">{sub.subFee} · {sub.status}{(sub.applications || []).length ? ` · ${(sub.applications || []).length} applicant(s)` : ''}</p>
                        </div>
                        {sub.status === 'Open' && player && player.teamId !== sub.teamId && !application && (
                          <button type="button" disabled={busy} onClick={() => void applyForSub(sub)} className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer">Apply</button>
                        )}
                        {application && <span className="text-xs font-semibold text-amber-300">Your application: {application.status}</span>}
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
                }) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No sub requests yet.</p>}
              </section>
            </div>
          )}

          {section === 'rosters' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="space-y-3">
                <div className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <div className="flex items-center gap-2">
                    <Users className="h-5 w-5 text-emerald-400" />
                    <h2 className="font-display text-xl font-bold text-white">Open Roster Spots</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">Browse recruitment openings posted by teams in {league.name}.</p>
                </div>
                {openings.length ? openings.map((opening) => (
                  <button key={opening.id} type="button" onClick={() => setOpeningId(opening.id)} className={`w-full rounded-xl border p-4 text-left cursor-pointer ${openingId === opening.id ? 'border-emerald-400/40 bg-emerald-500/5' : 'border-white/10 bg-[#111821]'}`}>
                    <span className="block font-semibold text-white">{opening.teamName} · {opening.position}</span>
                    <span className="mt-1 block text-xs text-slate-400">{opening.gender} · {opening.playersJoined || 0}/{opening.playersNeeded || 1} spots filled · Fee ${opening.fee}</span>
                  </button>
                )) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No open roster spots in this league.</p>}
                {myRosterApplications.map((application) => (
                  <p
                    key={application.id}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      application.status === 'Pending'
                        ? 'border-amber-400/25 bg-amber-400/5 text-amber-200'
                        : 'border-rose-400/25 bg-rose-400/5 text-rose-200'
                    }`}
                  >
                    Your request to join {application.teamName}: {application.status === 'Pending' ? 'waiting for captain approval' : 'declined'}.
                  </p>
                ))}
                {openingId && (
                  <form onSubmit={joinRosterOpening} className="space-y-2 rounded-xl border border-white/10 bg-[#111821] p-4">
                    <h3 className="text-sm font-bold text-white">Apply for an open spot</h3>
                    <p className="text-xs text-slate-400">
                      The team captain must approve your request before you join.
                    </p>
                    {openings.find((opening) => opening.id === openingId)?.fee ? (
                      <p className="text-xs text-amber-200">
                        This spot requires payment. Ask the team for a secure invitation to complete registration and payment.
                      </p>
                    ) : null}
                    <input required value={openingName} onChange={(event) => setOpeningName(event.target.value)} placeholder="Full name" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
                    <input required type="email" value={openingEmail} onChange={(event) => setOpeningEmail(event.target.value)} placeholder="Email" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
                    <input required value={openingSignature} onChange={(event) => setOpeningSignature(event.target.value)} placeholder="Type your name to sign the waiver" className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white" />
                    <label className="flex gap-2 text-xs text-slate-300">
                      <input type="checkbox" checked={waiverAccepted} onChange={(event) => setWaiverAccepted(event.target.checked)} />
                      I agree to the player waiver and this team’s roster requirements.
                    </label>
                    <button
                      disabled={busy || !waiverAccepted || !auth.isSignedIn || !auth.emailVerified || Boolean(openings.find((opening) => opening.id === openingId)?.fee)}
                      className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                    >
                      {openings.find((opening) => opening.id === openingId)?.fee
                        ? 'Secure invitation required'
                        : auth.isSignedIn && auth.emailVerified
                          ? 'Request Captain Approval'
                          : 'Sign in to Apply'}
                    </button>
                  </form>
                )}
              </section>
              <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                {canManageTeamRoster && team && player && (
                  <div className="mb-5 space-y-4 rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">Manage {team.name} roster opportunities</h3>
                      <p className="mt-1 text-xs text-slate-400">Post open spots and invite players directly from Community.</p>
                    </div>
                    <form onSubmit={postRosterOpening} className="space-y-2 border-b border-white/10 pb-4">
                      <label className="block text-xs text-slate-300">
                        Players needed (up to {rosterCapacity} available)
                        <input
                          required
                          type="number"
                          min={1}
                          max={rosterCapacity}
                          value={rosterPlayersNeeded}
                          onChange={(event) => setRosterPlayersNeeded(Number(event.target.value))}
                          className="mt-1 block min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                        />
                      </label>
                      <label className="block text-xs text-slate-300">
                        Fee per player
                        <input
                          type="number"
                          min={0}
                          max={league.entryFeeTeam}
                          step="0.01"
                          value={rosterOpeningFee || league.entryFeeTeam}
                          onChange={(event) => setRosterOpeningFee(event.target.value)}
                          className="mt-1 block min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={busy || rosterCapacity === 0 || !player.isCaptain}
                        className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                      >
                        Post Open Spot
                      </button>
                    </form>
                    <form onSubmit={invitePlayerToRoster} className="space-y-2">
                      <h4 className="text-sm font-semibold text-white">Invite a player</h4>
                      {team.stripeCustomerId && (
                        <select
                          required
                          value={teamOpeningId}
                          onChange={(event) => setTeamOpeningId(event.target.value)}
                          className="min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                        >
                          <option value="">Select an open roster spot</option>
                          {teamOpenings.map((opening) => (
                            <option key={opening.id} value={opening.id}>{opening.position} · {opening.gender} · ${opening.fee}</option>
                          ))}
                        </select>
                      )}
                      <input
                        required
                        value={rosterInviteName}
                        onChange={(event) => setRosterInviteName(event.target.value)}
                        placeholder="Player name"
                        className="min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                      />
                      <input
                        required
                        type="email"
                        value={rosterInviteEmail}
                        onChange={(event) => setRosterInviteEmail(event.target.value)}
                        placeholder="Player email"
                        className="min-h-9 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={rosterInvitePosition}
                          onChange={(event) => setRosterInvitePosition(event.target.value as PlayerPosition)}
                          className="min-h-9 rounded-lg border border-white/15 bg-[#090D12] px-2 text-xs text-white"
                        >
                          {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position} value={position}>{position}</option>)}
                        </select>
                        <select
                          value={rosterInviteGender}
                          onChange={(event) => setRosterInviteGender(event.target.value as 'Male' | 'Female')}
                          className="min-h-9 rounded-lg border border-white/15 bg-[#090D12] px-2 text-xs text-white"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={busy || !player.isCaptain || (Boolean(team.stripeCustomerId) && !teamOpeningId)}
                        className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
                      >
                        Send Team Invitation
                      </button>
                    </form>
                  </div>
                )}
                {canManageTeamRoster && rosterApplications.length > 0 && (
                  <section className="mb-5 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
                    <h3 className="font-display text-lg font-bold text-white">Player requests to join {team?.name}</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Applicants have agreed to join; approve or decline each request for your team.
                    </p>
                    <div className="mt-3 space-y-3">
                      {rosterApplications.map((application) => (
                        <article key={application.id} className="rounded-lg border border-white/10 bg-[#090D12] p-3">
                          <p className="font-semibold text-white">{application.invitedName}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {application.position} · {application.invitedGender} · {application.invitedEmail}
                          </p>
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void respondToRosterApplication(application.id, 'accept')}
                              className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                            >
                              Approve &amp; Add Player
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void respondToRosterApplication(application.id, 'decline')}
                              className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-300 disabled:opacity-50 cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )}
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
                )) : <p className="text-sm text-slate-400">No pending team invitations for the selected league.</p>}
                <div className="mt-4 border-t border-white/10 pt-4">
                  <TeamRegistrationInvites onDatabaseUpdate={onDatabaseUpdate} />
                </div>
              </section>
            </div>
          )}

          {!leaguePlayers.length && section !== 'rosters' && section !== 'ticker' && (
            <p className="rounded-xl border border-white/10 bg-[#111821] p-4 text-sm text-slate-400">
              {section === 'chat' ? 'Join this league to post league-wide messages and polls.' : 'Join this league to take part. Community sections remain available while you browse.'}
            </p>
          )}
        </>
      )}
    </div>
  );
};
