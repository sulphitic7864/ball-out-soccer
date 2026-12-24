import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Car,
  Clock3,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  LockKeyhole,
  MessageCircle,
  MessageSquare,
  Newspaper,
  Search,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';

const audienceProfiles = {
  'league-organizers': {
    label: 'League Organizers',
    description:
      'Run a season from one workspace: manage team and player registrations, schedules, standings, and league operations.',
    features: ['Team registrations', 'Schedules & standings', 'League operations'],
    action: 'host',
    actionLabel: 'Start hosting',
  },
  'tournament-directors': {
    label: 'Tournament Directors',
    description:
      'Set up a tournament, organize brackets and match schedules, manage registrations, and follow results.',
    features: ['Tournament setup', 'Brackets & fixtures', 'Registration tracking'],
    action: 'host',
    actionLabel: 'Set up a tournament',
  },
  'pickup-hosts': {
    label: 'Pickup Hosts',
    description:
      'Create casual runs with player sign-ups and participation caps, without needing a full-season league.',
    features: ['Quick event setup', 'Player sign-ups', 'Participation caps'],
    action: 'host',
    actionLabel: 'Host a pickup run',
  },
  'schools-facilities': {
    label: 'Schools / Facilities',
    description:
      'Set up your school, district, business, or facility profile once, then host leagues, tournaments, or pickup events.',
    features: ['Organization profile', 'Unique host code', 'Multiple event formats'],
    action: 'host',
    actionLabel: 'Set up your organization',
  },
  players: {
    label: 'Players',
    description:
      'Find games by sport and format, join public events or access private listings with an invite, and stay connected with your teams.',
    features: ['Sport & format filters', 'Public & private listings', 'League communities'],
    action: 'browse',
    actionLabel: 'Browse leagues & events',
  },
} as const;

type AudienceId = keyof typeof audienceProfiles;

const audienceOptions: { id: AudienceId; label: string }[] = [
  { id: 'league-organizers', label: 'League Organizers' },
  { id: 'tournament-directors', label: 'Tournament Directors' },
  { id: 'pickup-hosts', label: 'Pickup Hosts' },
  { id: 'schools-facilities', label: 'Schools / Facilities' },
  { id: 'players', label: 'Players' },
];

interface WhatAreWePageProps {
  onBrowseLeagues: () => void;
  onHostSignUp: () => void;
  onStartOnCall: () => void;
}

const WhoIsThisFor: React.FC<Pick<WhatAreWePageProps, 'onBrowseLeagues' | 'onHostSignUp'>> = ({
  onBrowseLeagues,
  onHostSignUp,
}) => {
  const [selectedAudience, setSelectedAudience] = useState<AudienceId>('league-organizers');
  const activeAudience = audienceProfiles[selectedAudience];

  return (
    <section
      className="mt-16 rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-8"
      aria-labelledby="audience-selector-title"
    >
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
          Find your fit
        </p>
        <h2 id="audience-selector-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Who Is This For?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Choose your role to see how Ball Out supports your next season or game.
        </p>
      </header>
      <div className="mt-6 flex flex-wrap justify-center gap-2" role="group" aria-label="Select your role">
        {audienceOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={selectedAudience === option.id}
            onClick={() => setSelectedAudience(option.id)}
            className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              selectedAudience === option.id
                ? 'border-emerald-300 bg-emerald-300 text-slate-950'
                : 'border-white/15 bg-[#090D12] text-slate-300 hover:border-white/30 hover:text-white'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <article className="mx-auto mt-5 max-w-4xl rounded-xl border border-emerald-300/20 bg-[#090D12]/70 p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
              Made for
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-white">{activeAudience.label}</h3>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
              {activeAudience.description}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {activeAudience.features.map((feature) => (
                <li
                  key={feature}
                  className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300"
                >
                  {feature}
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={activeAudience.action === 'browse' ? onBrowseLeagues : onHostSignUp}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 sm:self-auto"
          >
            {activeAudience.actionLabel}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </article>
    </section>
  );
};

export const WhatAreWePage: React.FC<WhatAreWePageProps> = ({
  onBrowseLeagues,
  onHostSignUp,
  onStartOnCall,
}) => (
  <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 lg:py-20">
    <section className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="space-y-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Ball Out Soccer</p>
        <h1 className="font-display text-4xl font-extrabold leading-tight text-white sm:text-6xl">
          Your league. Your home field. Your community.
        </h1>
        <p className="max-w-2xl text-lg leading-relaxed text-slate-300">
          A two-sided sports platform for organizers and players. Host Soccer, Basketball, and
          Volleyball leagues, tournaments, and pickup runs—open to everyone or protected by an
          invite code—with registrations, rosters, schedules, standings, and community tools together.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onBrowseLeagues}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
          >
            Explore leagues & events <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onHostSignUp}
            className="min-h-11 rounded-lg border border-white/15 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/5"
          >
            Host a competition
          </button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <Trophy className="mb-4 h-6 w-6 text-amber-300" />
          <h2 className="font-display text-xl font-bold text-white">Run your way</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Set up teams, players, fixtures, capacity, and season details in one organizer workspace.
          </p>
        </article>
        <article className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:mt-10">
          <ShieldCheck className="mb-4 h-6 w-6 text-emerald-300" />
          <h2 className="font-display text-xl font-bold text-white">Public or private</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            List publicly for open discovery, or keep a closed group private behind an invite code.
          </p>
        </article>
      </div>
    </section>
    <WhoIsThisFor onBrowseLeagues={onBrowseLeagues} onHostSignUp={onHostSignUp} />
    <section
      className="mt-16 border-t border-white/10 pt-10"
      aria-labelledby="hosting-steps-title"
    >
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
          For organizers
        </p>
        <h2 id="hosting-steps-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          How Hosting Works in 3 Steps
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Set up your host profile once, activate a plan, then create your first event.
        </p>
      </header>
      <ol className="mt-6 grid gap-3 md:grid-cols-3">
        <li className="rounded-xl border border-white/10 bg-[#111821] p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-200">
              Step 1
            </span>
            <Users className="h-5 w-5 text-emerald-300" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Set up your host profile once</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Add your organizer details and claim a unique six-digit host code, separate from event invite codes.
            Your profile setup is one-time.
          </p>
        </li>
        <li className="rounded-xl border border-white/10 bg-[#111821] p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-sky-300/10 px-2.5 py-1 text-xs font-bold text-sky-100">
              Step 2
            </span>
            <CreditCard className="h-5 w-5 text-sky-200" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Choose and pay for a hosting plan</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Complete secure checkout in CAD. Hosting access turns on after your payment is confirmed.
          </p>
        </li>
        <li className="rounded-xl border border-white/10 bg-[#111821] p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-amber-300/10 px-2.5 py-1 text-xs font-bold text-amber-100">
              Step 3
            </span>
            <Trophy className="h-5 w-5 text-amber-200" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Create your first event right away</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Once payment is confirmed, your event builder is ready with your setup defaults—create a league,
            tournament, or pickup run.
          </p>
        </li>
      </ol>
      <div className="mt-5 flex flex-col gap-3 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-300">
          Ready to host your first competition?
        </p>
        <button
          type="button"
          onClick={onHostSignUp}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-300 sm:self-auto"
        >
          Start hosting <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
    <section
      className="mt-10 rounded-2xl border border-amber-300/20 bg-gradient-to-br from-amber-300/5 via-[#111821] to-[#111821] p-6 sm:p-8"
      aria-labelledby="joining-steps-title"
    >
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-200">
          For players
        </p>
        <h2 id="joining-steps-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          How Joining Works in 3 Steps
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Find the right game, confirm you understand the safety notice, then complete registration.
        </p>
      </header>
      <ol className="mt-6 grid gap-3 md:grid-cols-3">
        <li className="rounded-xl border border-white/10 bg-[#090D12]/70 p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-amber-300/10 px-2.5 py-1 text-xs font-bold text-amber-100">
              Step 1
            </span>
            <Search className="h-5 w-5 text-amber-200" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Filter by sport and format</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Narrow listings by sport and competition format to find a league, tournament, or pickup run.
            Use a private event’s six-character invite code in the directory to reveal its listing.
          </p>
        </li>
        <li className="rounded-xl border border-white/10 bg-[#090D12]/70 p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-sky-300/10 px-2.5 py-1 text-xs font-bold text-sky-100">
              Step 2
            </span>
            <ShieldCheck className="h-5 w-5 text-sky-200" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Acknowledge the safety notice</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Select <strong className="text-white">Yes, I understand</strong> to continue, then complete
            the required waiver. Choose <strong className="text-white">No, exit registration</strong> to leave.
          </p>
        </li>
        <li className="rounded-xl border border-white/10 bg-[#090D12]/70 p-5">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-200">
              Step 3
            </span>
            <CreditCard className="h-5 w-5 text-emerald-200" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-bold text-white">Pay any fee due and join</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Complete secure checkout when a registration fee is due. An invite code unlocks a private
            listing; it does not waive any fee shown during registration.
          </p>
        </li>
      </ol>
      <div className="mt-5 flex flex-col gap-3 rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-300">Ready to find your next game?</p>
        <button
          type="button"
          onClick={onBrowseLeagues}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-200 sm:self-auto"
        >
          Browse leagues & events <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
    <section
      className="mt-10 rounded-2xl border border-emerald-300/20 bg-gradient-to-br from-emerald-300/5 via-[#111821] to-[#111821] p-6 sm:p-8"
      aria-labelledby="payment-paths-title"
    >
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
          Choose your registration path
        </p>
        <h2 id="payment-paths-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Four ways to join and pay
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          The amount due depends on whether you join solo, bring a full team, or share a team spot.
        </p>
      </header>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <Users className="h-5 w-5 text-sky-200" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold text-white">Free Agent</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Register as an individual and pay the event’s solo entry fee. Where available, you can invite a friend; their fee is added if they accept.
          </p>
        </article>
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <Trophy className="h-5 w-5 text-amber-200" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold text-white">Full Team</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            The captain creates the team and invites players. The team fee is shared across the planned roster; invitees can pay their shares, and the captain covers any remaining balance when the season starts.
          </p>
        </article>
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <ArrowLeftRight className="h-5 w-5 text-violet-200" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold text-white">Split Payment</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Join an existing team with its code or link and pay your share of any unfilled team balance. It’s $0 if the team is already paid in full or the captain covers the fee.
          </p>
        </article>
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <Clock3 className="h-5 w-5 text-emerald-200" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold text-white">On-Call</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Pair with a partner, split the solo entry fee 50/50, and choose an alternating-games, alternating-weeks, or flexible rotation. Each partner gets a separate payment link.
          </p>
        </article>
      </div>
    </section>
    <section className="mt-16 border-t border-white/10 pt-10" aria-labelledby="competition-modes-title">
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
          Find your format
        </p>
        <h2 id="competition-modes-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Three ways to play, across every sport
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Compare season leagues, focused tournaments, and casual pickup runs for Soccer,
          Basketball, and Volleyball.
        </p>
      </header>
      <div className="mt-6 overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="bg-[#111821]">
              <th scope="col" className="w-36 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Sport
              </th>
              <th scope="col" className="border-l border-white/10 px-4 py-3 text-sm font-bold text-emerald-300">
                League
                <span className="mt-1 block text-xs font-normal text-slate-400">Season-long play</span>
              </th>
              <th scope="col" className="border-l border-white/10 px-4 py-3 text-sm font-bold text-amber-300">
                Tournament
                <span className="mt-1 block text-xs font-normal text-slate-400">Focused event</span>
              </th>
              <th scope="col" className="border-l border-white/10 px-4 py-3 text-sm font-bold text-sky-300">
                Pickup Run
                <span className="mt-1 block text-xs font-normal text-slate-400">Casual games</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              {
                sport: 'Soccer',
                league: 'Scheduled season, team rosters, match results, and standings.',
                tournament: 'League stage, knockout bracket, or a combined event.',
                pickup: 'Casual soccer games with player sign-ups and participation caps.',
              },
              {
                sport: 'Basketball',
                league: 'Season schedule, team rosters, game results, and standings.',
                tournament: 'Basketball event with a league stage, knockout, or both.',
                pickup: 'Casual basketball runs with player sign-ups and participation caps.',
              },
              {
                sport: 'Volleyball',
                league: 'Season schedule, team rosters, match results, and standings.',
                tournament: 'Volleyball event with a league stage, knockout, or both.',
                pickup: 'Casual volleyball runs with player sign-ups and participation caps.',
              },
            ].map(({ sport, league, tournament, pickup }) => (
              <tr key={sport} className="border-t border-white/10">
                <th scope="row" className="bg-[#111821] px-4 py-4 text-sm font-bold text-white">
                  {sport}
                </th>
                <td className="border-l border-white/10 px-4 py-4 text-sm leading-relaxed text-slate-300">
                  {league}
                </td>
                <td className="border-l border-white/10 px-4 py-4 text-sm leading-relaxed text-slate-300">
                  {tournament}
                </td>
                <td className="border-l border-white/10 px-4 py-4 text-sm leading-relaxed text-slate-300">
                  {pickup}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    <section className="mt-10 overflow-hidden rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-400/10 via-[#111821] to-[#111821] p-6 sm:p-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
            <Clock3 className="h-4 w-4" aria-hidden="true" />
            Built for changing shifts
          </div>
          <h2 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
            On-Call Split
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
            For medical workers and other shift-based players: pair up, split the registration fee
            50/50, and alternate games or weeks. When work changes your availability, request a
            game-slot swap with your partner.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-sm font-semibold text-white">Share the fee</p>
              <p className="mt-1 text-xs text-slate-400">You and your partner each pay half.</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-sm font-semibold text-white">Rotate game slots</p>
              <p className="mt-1 text-xs text-slate-400">Alternate games, weeks, or use a flexible plan.</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-sm font-semibold text-white">Swap when shifts change</p>
              <p className="mt-1 text-xs text-slate-400">Send a swap request to your partner.</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onStartOnCall}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-300"
        >
          Start an On-Call Split
          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
    <section className="mt-10 rounded-2xl border border-violet-300/20 bg-gradient-to-br from-violet-400/5 via-[#111821] to-[#111821] p-6 sm:p-8">
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-200">
          For multi-league players
        </p>
        <h2 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Switch leagues without mixing team data
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          Choose a league with the <span className="font-semibold text-white">Active League</span>{' '}
          switcher in the top bar. Your Hub standings follow that league, the Clubhouse opens your
          team there, and league conversations stay with their league or team.
        </p>
      </header>
      <div className="mt-6 grid gap-3 md:grid-cols-3">
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <Trophy className="h-5 w-5 text-amber-300" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-bold text-white">Standings stay in scope</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            The Hub shows schedules, results, and standings for the selected league.
          </p>
        </article>
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <Users className="h-5 w-5 text-sky-300" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-bold text-white">Stats follow your team</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            The Clubhouse switches to your roster in that league, keeping team stats with the right team.
          </p>
        </article>
        <article className="rounded-xl border border-white/10 bg-[#090D12]/70 p-4">
          <MessageSquare className="h-5 w-5 text-violet-200" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-bold text-white">Chats stay separate</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Team-room messages follow the selected team; community chat follows the selected league.
          </p>
        </article>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#090D12]/70 p-3 text-xs">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Top bar</span>
        <span className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 font-semibold text-white">
          Active League · Northside Soccer
        </span>
        <ArrowLeftRight className="h-4 w-4 text-violet-200" aria-hidden="true" />
        <span className="text-slate-300">Switch once; the league context follows across player spaces.</span>
      </div>
    </section>
    <section
      className="mt-10 rounded-2xl border border-sky-300/20 bg-gradient-to-br from-sky-400/5 via-[#111821] to-[#111821] p-6 sm:p-8"
      aria-labelledby="community-spaces-title"
    >
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">
          Find your people
        </p>
        <h2 id="community-spaces-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Two Community spaces, with different reach
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          Keep league conversations focused on one competition, or connect with players across Ball Out.
        </p>
      </header>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <article className="rounded-xl border border-violet-300/20 bg-[#090D12]/70 p-5">
          <div className="flex items-center gap-3">
            <Newspaper className="h-5 w-5 shrink-0 text-violet-200" aria-hidden="true" />
            <span className="rounded-full border border-violet-300/20 bg-violet-300/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-violet-100">
              League-scoped
            </span>
          </div>
          <h3 className="mt-4 font-display text-xl font-bold text-white">In-League Community</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            A dedicated space for one league’s updates, division discussions, and event polls.
            Private-league content stays protected behind authorized membership or verified invite access.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Choose a league to keep its news and conversations in that league’s context.
          </p>
        </article>
        <article className="rounded-xl border border-sky-300/20 bg-[#090D12]/70 p-5">
          <div className="flex items-center gap-3">
            <Globe className="h-5 w-5 shrink-0 text-sky-200" aria-hidden="true" />
            <span className="rounded-full border border-sky-300/20 bg-sky-300/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-sky-100">
              Site-wide
            </span>
          </div>
          <h3 className="mt-4 font-display text-xl font-bold text-white">Players Community</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Meet and message players across public leagues and events, beyond a single league.
          </p>
          <ul className="mt-4 space-y-3 text-sm text-slate-300">
            <li className="flex items-start gap-2">
              <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-sky-200" aria-hidden="true" />
              <span><strong className="text-white">Global chat:</strong> share posts and join polls while an event is live.</span>
            </li>
            <li className="flex items-start gap-2">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-200" aria-hidden="true" />
              <span><strong className="text-white">Player DMs:</strong> message people listed in public leagues and events.</span>
            </li>
            <li className="flex items-start gap-2">
              <Car className="mt-0.5 h-4 w-4 shrink-0 text-sky-200" aria-hidden="true" />
              <span><strong className="text-white">Ride Hub:</strong> coordinate matchday rides in the selected league.</span>
            </li>
            <li className="flex items-start gap-2">
              <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-sky-200" aria-hidden="true" />
              <span><strong className="text-white">Sub requests:</strong> find league openings or browse the Open Network board.</span>
            </li>
          </ul>
        </article>
      </div>
      <p className="mt-4 rounded-lg border border-white/10 bg-[#090D12]/70 p-3 text-xs leading-relaxed text-slate-300">
        In Community, choose <strong className="text-white">All Community</strong> for the global board,
        or select a league to focus on its news and matchday tools.
      </p>
    </section>
    <section className="mt-16 border-t border-white/10 pt-10">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">One platform, three roles</p>
        <h2 className="mt-3 font-display text-3xl font-extrabold text-white sm:text-4xl">
          Built around how sports communities work
        </h2>
      </header>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {[
          {
            icon: ShieldCheck,
            title: 'Super-Admin',
            route: '/admin',
            text: 'The platform owner manages site content, hosting plans, promotions, host profiles, and access passes.',
          },
          {
            icon: Trophy,
            title: 'League Host Admin',
            route: '/admin',
            text: 'Each organizer manages their own events, registrations, teams, schedules, payments, and invite access.',
          },
          {
            icon: Users,
            title: 'Player',
            route: '/player',
            text: 'Players browse public events, join private events with an invite, and manage their leagues and teams.',
          },
        ].map(({ icon: Icon, title, route, text }) => (
          <article key={title} className="rounded-2xl border border-white/10 bg-[#111821] p-5">
            <Icon className="h-6 w-6 text-emerald-300" />
            <h3 className="mt-4 font-display text-xl font-bold text-white">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{text}</p>
            <a href={route} className="mt-4 inline-block text-xs font-semibold text-emerald-300 hover:text-emerald-200">
              {route}
            </a>
          </article>
        ))}
      </div>
    </section>
    <section
      className="mt-16 rounded-2xl border border-sky-300/20 bg-gradient-to-br from-sky-400/5 via-[#111821] to-[#111821] p-6 sm:p-8"
      aria-labelledby="competition-visibility-title"
    >
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-300">
          <LockKeyhole className="mr-2 inline h-4 w-4" aria-hidden="true" />
          Competition visibility
        </p>
        <h2 id="competition-visibility-title" className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">
          Public listings are open. Private leagues stay off the scroll list.
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Choose whether a competition is easy to discover or shared only with invited players.
          Rosters, schedules, and community tools stay scoped to each competition.
        </p>
      </header>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <article className="rounded-xl border border-emerald-400/25 bg-emerald-400/5 p-5">
          <div className="flex items-center gap-2">
            <Eye className="h-5 w-5 text-emerald-300" aria-hidden="true" />
            <h3 className="font-display text-lg font-bold text-white">Public league</h3>
            <span className="ml-auto rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-950">
              Listed openly
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Appears in the public directory and scroll list, where anyone can browse the listing.
          </p>
        </article>
        <article className="rounded-xl border border-amber-300/25 bg-amber-300/5 p-5">
          <div className="flex items-center gap-2">
            <EyeOff className="h-5 w-5 text-amber-200" aria-hidden="true" />
            <h3 className="font-display text-lg font-bold text-white">Private league</h3>
            <span className="ml-auto rounded-full border border-amber-300/30 bg-amber-300/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-100">
              Hidden until invited
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Stays out of the public directory and scroll list. Invited players can reveal the
            listing by verifying its access code; organizers and authorized participants retain access.
          </p>
        </article>
      </div>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onBrowseLeagues}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/5"
        >
          Browse the public directory
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <p className="text-xs text-slate-400">
          Have a private invite? Verify its code in the directory to reveal the listing.
        </p>
      </div>
      </section>
    </main>
);
