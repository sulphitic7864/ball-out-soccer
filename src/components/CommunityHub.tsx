import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Car, MessageCircle, Users } from 'lucide-react';
import type { LeagueDatabase, Player, RideRequest, SubRequest } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { LeagueNewsBoard } from './LeagueNewsBoard.tsx';
import { TeamRegistrationInvites } from './TeamRegistrationInvites.tsx';

export type CommunitySection = 'chat' | 'messages' | 'rides' | 'subs' | 'rosters' | 'ticker';

interface CommunityHubProps {
  db: LeagueDatabase;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onBrowseLeagues: () => void;
  onOpenMarket: (tab: 'deals', leagueId: string) => void;
  initialSection?: CommunitySection;
}

const sections: { id: CommunitySection; label: string; description: string }[] = [
  { id: 'chat', label: 'Community Chat & Polls', description: 'Post, vote, react, and reply without registering for a league.' },
  { id: 'messages', label: '1-on-1 Messages', description: 'Send unlimited private messages and reply to any message in your selected league.' },
  { id: 'rides', label: 'Ride Hub', description: 'Coordinate matchday rides and pickups.' },
  { id: 'subs', label: 'Sub Requests', description: 'Browse team requests and accept as a player or guest.' },
  { id: 'rosters', label: 'Roster Invites & Open Spots', description: 'Find available roster spots and respond to team invitations.' },
  { id: 'ticker', label: 'Transfer Ticker', description: 'See completed transfers, loans, and substitute claims.' },
];

export const CommunityHub: React.FC<CommunityHubProps> = ({
  db,
  onDatabaseUpdate,
  onBrowseLeagues,
  onOpenMarket,
  initialSection = 'chat',
}) => {
  const auth = useAppAuth();
  const [section, setSection] = useState<CommunitySection>(initialSection);
  const [leagueId, setLeagueId] = useState(db.leagues[0]?.id || '');
  const [peerId, setPeerId] = useState('');
  const [messageText, setMessageText] = useState('');
  const [replyToDirectMessageId, setReplyToDirectMessageId] = useState('');
  const [rideLandmark, setRideLandmark] = useState('');
  const [ridePhone, setRidePhone] = useState('');
  const [rideMatchId, setRideMatchId] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPosition, setGuestPosition] = useState<Player['position']>('MID');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const league = db.leagues.find((entry) => entry.id === leagueId);
  const hasLiveEvent = db.leagues.some((entry) => entry.status === 'LIVE');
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
  const leagueDeals = useMemo(
    () => db.doneDeals.filter((deal) => deal.leagueId === league?.id),
    [db.doneDeals, league?.id]
  );

  useEffect(() => {
    if (!peerPlayers.some((entry) => entry.id === peerId)) setPeerId(peerPlayers[0]?.id || '');
    if (!teamMatches.some((match) => match.id === rideMatchId)) setRideMatchId(teamMatches[0]?.id || '');
  }, [peerPlayers, peerId, teamMatches, rideMatchId]);

  useEffect(() => {
    if (db.leagues.some((entry) => entry.id === leagueId)) return;
    setLeagueId(db.leagues[0]?.id || '');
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
          throw new Error('Sign in with a verified email account to continue.');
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
      setFeedback('Sign in with a verified email account to accept a sub request.');
      return;
    }
    if (player && player.availableToSub !== true) {
      setFeedback('Turn on Available to Sub in your profile before accepting a request.');
      return;
    }
    if (!player && !guestName.trim()) {
      setFeedback('Enter your name and position to accept this sub request.');
      return;
    }
    await request(
      `/api/subs/${sub.id}/claim`,
      player ? { playerId: player.id } : { guestName: guestName.trim(), guestPosition },
      true
    );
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
            <h1 className="mt-1 font-display text-3xl font-bold text-white">
              {db.leagues.length ? 'Your league community' : 'Ball Out Soccer Community'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              League conversations, {hasLiveEvent ? 'custom polls,' : 'polls while events are live,'} private messages, rides, sub requests, and open roster spots live here.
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
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((item) => {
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
      </header>

      {feedback && (
        <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/5 px-4 py-3 text-sm text-amber-200">
          {feedback}
        </p>
      )}

      {!league && section === 'chat' ? (
        <LeagueNewsBoard
          db={db}
          leagueId=""
          isGlobalBoard
          activePlayerId=""
          onDatabaseUpdate={onDatabaseUpdate}
        />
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
                ? 'Select a league above to browse its community features.'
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
                  <p className="mt-1 text-xs text-slate-400">
                    Private messages are limited to players in {league.name}; there is no message or reply count limit.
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
            <div className="space-y-3">
              <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                <h2 className="font-display text-xl font-bold text-white">Sub Requests</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Paid team players post requests from Clubhouse. Sign in and accept here as a league player or guest.
                </p>
                {!player && auth.isSignedIn && auth.emailVerified && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                    <label className="text-xs font-semibold text-slate-300">
                      Your name
                      <input
                        required
                        value={guestName}
                        onChange={(event) => setGuestName(event.target.value)}
                        maxLength={80}
                        className="mt-1.5 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-300">
                      Position
                      <select
                        value={guestPosition}
                        onChange={(event) => setGuestPosition(event.target.value as Player['position'])}
                        className="mt-1.5 block min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                          <option key={position} value={position}>{position}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </section>
              {subRequests.length ? subRequests.map((sub) => {
                const captainForRequest = sub.teamId === team?.id && player?.id === db.teams.find((entry) => entry.id === sub.teamId)?.captainId;
                const application = (sub.applications || []).find((entry) => entry.playerId === player?.id);
                const match = db.matches.find((entry) => entry.id === sub.matchId);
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
                  player &&
                  db.subRequests.some(
                    (entry) =>
                      entry.id !== sub.id &&
                      entry.matchId === sub.matchId &&
                      entry.status === 'Claimed' &&
                      entry.claimedByPlayerId === player.id
                  )
                );
                const acceptingPosition = player?.position || guestPosition;
                const positionMatches =
                  sub.positionNeeded === 'ANY' || acceptingPosition === sub.positionNeeded;
                const canAccept =
                  auth.isSignedIn &&
                  auth.emailVerified &&
                  (!player || player.teamId !== sub.teamId) &&
                  (!player || player.availableToSub === true) &&
                  (!player?.suspendedNextMatch) &&
                  positionMatches &&
                  (Boolean(player) || Boolean(guestName.trim())) &&
                  !alreadyScheduledForThisMatch &&
                  !alreadyClaimedAnotherSub;
                return (
                  <article key={sub.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-white">{sub.teamName} needs {sub.positionNeeded}</h3>
                        <p className="mt-1 text-xs text-slate-300">{sub.matchDate} · {sub.matchTime} · {sub.fieldLocation}</p>
                        <p className="text-xs text-slate-400">
                          {sub.skillLevel} · {sub.subFee} · {sub.status}
                          {sub.status === 'Claimed' && sub.claimedByName ? ` by ${sub.claimedByName}` : ''}
                          {(sub.applications || []).length ? ` · ${(sub.applications || []).length} applicant(s)` : ''}
                        </p>
                      </div>
                      {sub.status === 'Open' && canAccept && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void claimSub(sub)}
                          className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
                        >
                          Accept Sub Request
                        </button>
                      )}
                      {sub.status === 'Open' && player && player.availableToSub !== true && (
                        <span className="text-xs text-slate-400">Enable Available to Sub in your profile to accept.</span>
                      )}
                      {sub.status === 'Open' && !player && auth.isSignedIn && auth.emailVerified && !positionMatches && (
                        <span className="text-xs text-slate-400">Select {sub.positionNeeded} above to accept.</span>
                      )}
                      {sub.status === 'Open' && !auth.isSignedIn && (
                        <button
                          type="button"
                          onClick={() => {
                            auth.openSignIn();
                            setFeedback('Sign in with a verified email account to accept a sub request.');
                          }}
                          className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs font-semibold text-emerald-300 cursor-pointer"
                        >
                          Sign in to Accept
                        </button>
                      )}
                      {sub.status === 'Open' && auth.isSignedIn && !auth.emailVerified && (
                        <span className="text-xs text-slate-400">Verify your email to accept.</span>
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
              }              ) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No sub requests yet.</p>}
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
                  <p className="mt-1 text-xs text-slate-400">Browse available openings. Team recruitment and invitations are managed in the Clubhouse.</p>
                </div>
                {openings.length ? openings.map((opening) => (
                  <article key={opening.id} className="w-full rounded-xl border border-white/10 bg-[#111821] p-4">
                    <span className="block font-semibold text-white">{opening.teamName} · {opening.position}</span>
                    <span className="mt-1 block text-xs text-slate-400">{opening.gender} · {opening.playersJoined || 0}/{opening.playersNeeded || 1} spots filled · Fee ${opening.fee}</span>
                  </article>
                )) : <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-center text-sm text-slate-400">No open roster spots in this league.</p>}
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
                )) : <p className="text-sm text-slate-400">No pending team invitations for the selected league.</p>}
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
          )}

        </>
      )}
    </div>
  );
};
