import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trophy,
  MapPin,
  Calendar,
  Filter,
  RotateCcw,
  ArrowRight,
  Handshake,
  ExternalLink,
  GitBranch,
  ShieldCheck,
  UserRound,
  Users,
  UsersRound,
} from 'lucide-react';
import heroImage from '../assets/images/hero_floodlit_pitch_1795345163452.jpg';
import type { League, LeagueDatabase, LeagueType, Partner } from '../types.ts';
import {
  checkCoEdTeamCompliance,
  computeChampionsCupSeeds,
} from '../utils/leagueHelpers.ts';
import { TeamRegistrationInvites } from './TeamRegistrationInvites.tsx';

type RegistrationFilter = 'team' | 'freeAgent' | 'friends';
const registrationFilterOptions: { id: RegistrationFilter; label: string }[] = [
  { id: 'team', label: 'Full Team' },
  { id: 'freeAgent', label: 'Free Agents' },
  { id: 'friends', label: 'Play with Friends' },
];

interface LeagueDirectoryProps {
  db: LeagueDatabase;
  selectedLeagueType: 'All' | 'League' | 'Tournament';
  onSelectLeagueType: (type: 'All' | 'League' | 'Tournament') => void;
  onRegisterLeague: (leagueId: string, mode?: 'team' | 'split' | 'solo' | 'waitlist') => void;
  onOpenHub: (leagueId: string) => void;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
}

export const LeagueDirectory: React.FC<LeagueDirectoryProps> = ({
  db,
  selectedLeagueType,
  onSelectLeagueType,
  onRegisterLeague,
  onOpenHub,
  onDatabaseUpdate,
}) => {
  const [typeFilter, setTypeFilter] = useState<LeagueType>(
    selectedLeagueType === 'Tournament' ? 'Tournament' : 'League'
  );
  const [registrationFilters, setRegistrationFilters] = useState<RegistrationFilter[]>([]);
  const [dayFilter, setDayFilter] = useState<string>('All');
  const [skillFilter, setSkillFilter] = useState<string>('All');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  // Become a Partner form
  const [showPartnerForm, setShowPartnerForm] = useState(false);
  const [partnerName, setPartnerName] = useState('');
  const [partnerCategory, setPartnerCategory] = useState<Partner['category']>('Local Sponsor');
  const [partnerTagline, setPartnerTagline] = useState('');
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerUrl, setPartnerUrl] = useState('');
  const [partnerSubmitted, setPartnerSubmitted] = useState(false);

  useEffect(() => {
    setTypeFilter(selectedLeagueType === 'Tournament' ? 'Tournament' : 'League');
  }, [selectedLeagueType]);

  useEffect(() => {
    if (!isFilterMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!filterMenuRef.current?.contains(event.target as Node)) {
        setIsFilterMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFilterMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFilterMenuOpen]);

  const filteredLeagues = useMemo(() => {
    return db.leagues.filter((lg) => {
      if (lg.leagueType !== typeFilter) return false;
      if (dayFilter !== 'All' && lg.dayOfWeek !== dayFilter) return false;
      if (skillFilter !== 'All' && lg.skillLevel !== skillFilter) return false;
      if (registrationFilters.length > 0) {
        const canRegisterTeam =
          lg.status !== 'COMPLETED' &&
          db.teams.filter((team) => team.leagueId === lg.id).length < lg.maxTeams;
        const registrationTypeAvailable = registrationFilters.some((registrationType) => {
          if (lg.status === 'COMPLETED') return false;
          if (registrationType === 'team') return canRegisterTeam;
          return true;
        });
        if (!registrationTypeAvailable) return false;
      }
      return true;
    });
  }, [
    db.leagues,
    db.teams,
    typeFilter,
    registrationFilters,
    dayFilter,
    skillFilter,
  ]);

  const approvedPartners = db.partners.filter((p) => p.status === 'Approved');
  const marketListedCount = db.players.filter((p) => p.marketListing !== null).length;
  const activeLoansCount = db.transfers.filter((t) => t.kind === 'loan' && t.status === 'Active').length;

  const cup = db.championsCup;
  const cupSeeds = useMemo(
    () =>
      cup?.enabled
        ? computeChampionsCupSeeds(cup.linkedLeagueIds, db.leagues, db.teams, db.matches)
        : [],
    [cup, db.leagues, db.teams, db.matches]
  );

  const resetFilters = () => {
    setRegistrationFilters([]);
    setDayFilter('All');
    setSkillFilter('All');
  };

  const activeFilterCount =
    Number(registrationFilters.length > 0) +
    Number(dayFilter !== 'All') +
    Number(skillFilter !== 'All');
  const hasActiveFilters = activeFilterCount > 0;

  const handlePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: partnerName,
        category: partnerCategory,
        tagline: partnerTagline,
        contactEmail: partnerEmail,
        promoUrl: partnerUrl || 'https://example.com',
        status: 'Pending',
      }),
    });
    if (res.ok) {
      onDatabaseUpdate(await res.json());
      setPartnerSubmitted(true);
      setPartnerName('');
      setPartnerTagline('');
      setPartnerEmail('');
      setPartnerUrl('');
    }
  };

  const getStatusLabel = (status: League['status']) => {
    if (status === 'TESTING') return 'Registration Open';
    if (status === 'OPEN') return 'Open Season';
    if (status === 'LIVE') return 'Live Season';
    return 'Completed';
  };

  return (
    <div className="flex flex-col gap-12 pb-20">
      {/* Site-Wide Pre-Season / Testing Banner */}
      {db.brand.bannerEnabled && (
        <div className="order-first border-b border-white/10 bg-[#111821] px-4 py-2.5">
          <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200 text-center sm:text-left">
              {db.brand.bannerText}
            </span>
            <button
              type="button"
              onClick={() => onRegisterLeague(db.leagues[0]?.id || '', 'waitlist')}
              className="shrink-0 font-semibold underline hover:opacity-80 cursor-pointer"
              style={{ color: db.brand.primaryColor }}
            >
              Join the waitlist <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      )}

      <TeamRegistrationInvites onDatabaseUpdate={onDatabaseUpdate} />

      <section className="order-2 mx-auto max-w-7xl px-4 sm:px-6 pt-5">
        <div className="relative min-h-[440px] sm:min-h-[540px] overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
          {!imgErrors.hero ? (
            <img
              src={heroImage}
              alt="Adult soccer match under stadium floodlights"
              onError={() => setImgErrors((prev) => ({ ...prev, hero: true }))}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-[#111821] to-[#090D12]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#090D12]/90 via-[#090D12]/50 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090D12]/75 via-transparent to-transparent" />
          <div className="relative flex min-h-[440px] sm:min-h-[540px] items-end px-6 py-8 sm:px-10 sm:py-12">
            <div className="max-w-3xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#090D12]/65 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
                <Trophy className="h-4 w-4" style={{ color: db.brand.primaryColor }} />
                <span>Adult leagues · Tournaments · Community</span>
              </div>
              <h1
                className="font-display text-5xl sm:text-7xl lg:text-8xl font-extrabold tracking-tight leading-[0.9] text-white"
                style={{ textWrap: 'balance' }}
              >
                {db.brand.tagline}
              </h1>
              <p className="mt-5 max-w-2xl text-sm sm:text-base leading-relaxed text-slate-200">
                {db.brand.aboutText}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => document.getElementById('programs')?.scrollIntoView({ behavior: 'smooth' })}
                  style={{ backgroundColor: db.brand.primaryColor }}
                  className="min-h-[46px] rounded-lg px-5 py-2.5 text-sm font-bold text-slate-950 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Find a League
                </button>
                <button
                  type="button"
                  onClick={() => onRegisterLeague(db.leagues[0]?.id || '', 'team')}
                  className="min-h-[46px] rounded-lg border border-white/25 bg-[#090D12]/60 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur hover:bg-[#090D12]/80 transition-colors cursor-pointer"
                >
                  Register Your Team
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-white/10 bg-[#111821] px-5 py-4">
            <div className="text-xs text-slate-400">Leagues & Tournaments</div>
            <div className="font-mono-num text-2xl font-bold text-white mt-1">
              {db.leagues.length}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111821] px-5 py-4">
            <div className="text-xs text-slate-400">Teams & Waitlist</div>
            <div className="font-mono-num text-2xl font-bold text-emerald-400 mt-1">
              {db.teams.length} / {db.waitlist.length}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111821] px-5 py-4">
            <div className="text-xs text-slate-400">Market / Active 4G Loans</div>
            <div className="font-mono-num text-2xl font-bold text-amber-400 mt-1">
              {marketListedCount} / {activeLoansCount}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#111821] px-5 py-4">
            <div className="text-xs text-slate-400">Open Sub / Ride Requests</div>
            <div className="font-mono-num text-2xl font-bold text-white mt-1">
              {db.subRequests.filter((s) => s.status === 'Open').length} / {db.rides.length}
            </div>
          </div>
        </div>
      </section>

      <section className="order-3 mx-auto max-w-7xl px-4 sm:px-6 space-y-6">
        <div className="max-w-2xl">
          <div className="text-xs font-bold uppercase tracking-[0.18em]" style={{ color: db.brand.primaryColor }}>
            Everyone has a place on the pitch
          </div>
          <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-white">
            Bring your squad. Or find your people.
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Join the way that works for you. Follow your league, team, fixtures, and standings all season long.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              title: 'Free Agent',
              description: 'New to the area or just looking for a team? Register solo and get in the game.',
              icon: <UserRound className="h-5 w-5" />,
              mode: 'solo' as const,
              action: 'Join as a Free Agent',
            },
            {
              title: 'Play with a Friend',
              description: 'Sign up as a player and invite a friend to join you in the same league.',
              icon: <UsersRound className="h-5 w-5" />,
              mode: 'solo' as const,
              action: 'Find a League Together',
            },
            {
              title: 'Full Team',
              description: 'Already have a squad? Register your team and start your season together.',
              icon: <Users className="h-5 w-5" />,
              mode: 'team' as const,
              action: 'Register Your Team',
            },
          ].map((option) => (
            <article key={option.title} className="rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-7">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10"
                style={{ color: db.brand.primaryColor, backgroundColor: `${db.brand.primaryColor}12` }}
              >
                {option.icon}
              </div>
              <h3 className="mt-4 font-display text-2xl font-bold text-white">{option.title}</h3>
              <p className="mt-2 min-h-12 text-sm leading-relaxed text-slate-400">{option.description}</p>
              <button
                type="button"
                onClick={() => onRegisterLeague(db.leagues[0]?.id || '', option.mode)}
                className="mt-5 inline-flex min-h-[42px] items-center gap-2 text-sm font-semibold hover:opacity-80 cursor-pointer"
                style={{ color: db.brand.primaryColor }}
              >
                {option.action}
                <ArrowRight className="h-4 w-4" />
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Road to the Co-Ed Champion of Champions Cup */}
      {cup?.enabled && cupSeeds.length >= 2 && (
        <section className="order-5 mx-auto max-w-7xl px-4 sm:px-6 space-y-6">
          <div className="rounded-2xl border border-amber-400/25 bg-[#111821] p-6 sm:p-8 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Trophy className="h-4 w-4 text-amber-400" />
                  <span>Road to the Co-Ed Cup · {cup.seasonLabel}</span>
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
                  {cup.name}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {cup.enforceGenderRatio
                      ? `Min ${cup.minFemaleOnField} Female Players on Pitch`
                      : 'Open Co-Ed Ratio'}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>
                    {cup.lockRostersToRegularSeason
                      ? `Regular-Season Roster Lock (Min ${cup.minRegularSeasonGames} GP · No Ringers)`
                      : 'Standard Playoff Roster'}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-mono-num text-slate-400">
                    {cupSeeds.length}-Division Auto-Scaled Bracket
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 shrink-0">
                <div className="text-[11px] font-medium text-amber-200">Super Cup Bonus Pot</div>
                <div className="font-display text-xl font-bold text-amber-300">
                  {cup.bonusPrizeText}
                </div>
              </div>
            </div>

            {/* Current #1 Division Seeds */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">
                Current #1 Automatic Qualifiers by Division Night
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {cupSeeds.map((sd) => {
                  const compliance = checkCoEdTeamCompliance(sd.teamId, db.players, cup);
                  return (
                    <button
                      key={sd.leagueId}
                      type="button"
                      onClick={() => onOpenHub(sd.leagueId)}
                      className="text-left rounded-xl border border-white/10 bg-[#090D12] p-4 hover:border-emerald-500/40 transition-colors cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-400">{sd.divisionDay}</span>
                        <span className="font-mono-num font-bold text-amber-300">Seed #{sd.seed}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-xs shrink-0"
                          style={{ backgroundColor: sd.kitColor }}
                        />
                        <span className="font-display text-lg font-bold text-white truncate">
                          {sd.teamName}
                        </span>
                      </div>
                      <div className="text-xs font-mono-num text-slate-400">
                        {sd.w}W-{sd.d}D-{sd.l}L · {sd.pts} PTS · GD {sd.gd >= 0 ? `+${sd.gd}` : sd.gd}
                      </div>
                      <div className="text-[11px] text-slate-300 pt-1 border-t border-white/5 flex items-center justify-between">
                        <span>
                          {compliance.meetsGenderRatio
                            ? `Female Eligible: ${compliance.femaleEligibleCount}/${cup.minFemaleOnField}`
                            : `Needs ${cup.minFemaleOnField - compliance.femaleEligibleCount} Female GP`}
                        </span>
                        <span className="text-emerald-400 font-medium">Hub →</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Auto-Scaled Knockout Bracket Preview */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <GitBranch className="h-4 w-4 text-emerald-400" />
                  <span>
                    Live {cupSeeds.length}-Team Knockout Bracket Preview
                    {cupSeeds.length === 3 ? ' (#1 Seed Bye to Grand Final)' : ''}
                  </span>
                </span>
                <span className="text-slate-400">Updated automatically from division tables</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
                {cup.matches.some((m) => m.round === 'Quarterfinal') && (
                  <div className="space-y-3">
                    {cup.matches
                      .filter((m) => m.round === 'Quarterfinal')
                      .map((m) => (
                        <div key={m.id} className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 text-xs space-y-1.5">
                          <div className="flex justify-between text-slate-400">
                            <span>{m.bracketSlot}</span>
                            <span className="font-mono-num">{m.scheduledTime}</span>
                          </div>
                          <div className="flex justify-between font-semibold text-white">
                            <span>{m.homeSeed ? `#${m.homeSeed} ` : ''}{m.homeTeamName}</span>
                            <span className="font-mono-num">{m.status === 'Final' ? m.homeScore : '—'}</span>
                          </div>
                          <div className="flex justify-between font-semibold text-white">
                            <span>{m.awaySeed ? `#${m.awaySeed} ` : ''}{m.awayTeamName}</span>
                            <span className="font-mono-num">{m.status === 'Final' ? m.awayScore : '—'}</span>
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {cup.matches.some((m) => m.round === 'Semifinal') && (
                  <div className="space-y-3 lg:col-span-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {cup.matches
                        .filter((m) => m.round === 'Semifinal')
                        .map((m) => (
                          <div key={m.id} className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-xs space-y-2">
                            <div className="flex justify-between text-slate-400">
                              <span className="font-semibold text-emerald-400">{m.bracketSlot}</span>
                              <span>{m.fieldNumber}</span>
                            </div>
                            <div className="flex justify-between items-center font-semibold text-white">
                              <span>
                                {m.homeSeed ? `#${m.homeSeed} ` : ''}
                                {m.homeTeamName}{' '}
                                <span className="text-slate-500 font-normal">({m.homeDivisionLabel})</span>
                              </span>
                              <span className="font-mono-num text-sm">{m.status === 'Final' ? m.homeScore : '—'}</span>
                            </div>
                            <div className="flex justify-between items-center font-semibold text-white">
                              <span>
                                {m.awaySeed ? `#${m.awaySeed} ` : ''}
                                {m.awayTeamName}{' '}
                                <span className="text-slate-500 font-normal">({m.awayDivisionLabel})</span>
                              </span>
                              <span className="font-mono-num text-sm">{m.status === 'Final' ? m.awayScore : '—'}</span>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {cup.matches
                  .filter((m) => m.round === 'Final')
                  .map((m) => {
                    const champ =
                      m.status === 'Final' && m.homeScore !== null && m.awayScore !== null
                        ? m.homeScore > m.awayScore
                          ? m.homeTeamName
                          : m.awayTeamName
                        : null;
                    return (
                      <div
                        key={m.id}
                        className={`rounded-xl border border-amber-400/35 bg-amber-400/5 p-4 text-xs space-y-2 ${
                          !cup.matches.some((x) => x.round === 'Semifinal') ? 'lg:col-span-3' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 font-bold text-amber-300">
                            <Trophy className="h-3.5 w-3.5" />
                            <span>{m.bracketSlot}</span>
                          </span>
                          <span className="font-mono-num text-slate-300">{m.scheduledDate}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm font-bold text-white">
                          <span>
                            {m.homeSeed ? `#${m.homeSeed} ` : ''}
                            {m.homeTeamName}
                          </span>
                          <span className="font-mono-num text-amber-300">
                            {m.status === 'Final' ? m.homeScore : '—'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-sm font-bold text-white">
                          <span>
                            {m.awaySeed ? `#${m.awaySeed} ` : ''}
                            {m.awayTeamName}
                          </span>
                          <span className="font-mono-num text-amber-300">
                            {m.status === 'Final' ? m.awayScore : '—'}
                          </span>
                        </div>
                        <div className="pt-1.5 border-t border-amber-400/20 text-[11px] text-amber-200 font-medium">
                          {champ
                            ? `Undisputed Co-Ed Champion: ${champ}`
                            : `Winner Claims: ${cup.bonusPrizeText}`}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Filterable League & Tournament Directory */}
      <section id="programs" className="order-first mx-auto w-full max-w-7xl px-4 sm:px-6 space-y-6 scroll-mt-24">
        <div className="flex flex-col gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-3xl font-bold text-white tracking-tight">
              Explore &amp; Play
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Find your next league or tournament.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <div
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#111821] p-1"
              role="group"
              aria-label="Listing type"
            >
              {(['League', 'Tournament'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => {
                    setTypeFilter(tp);
                    onSelectLeagueType(tp);
                  }}
                  aria-pressed={typeFilter === tp}
                  className={`min-h-[38px] rounded-full px-4 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    typeFilter === tp
                      ? 'bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.28)]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tp === 'League' ? 'Leagues' : 'Tournaments'}
                </button>
              ))}
            </div>

            <div ref={filterMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsFilterMenuOpen((open) => !open)}
                aria-haspopup="dialog"
                aria-expanded={isFilterMenuOpen}
                className={`min-h-[42px] inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium cursor-pointer transition-colors ${
                  hasActiveFilters
                    ? 'border-emerald-400 text-emerald-300'
                    : 'border-white/20 text-slate-200 hover:border-emerald-400/70 hover:text-emerald-300'
                }`}
              >
                <Filter className="h-4 w-4" />
                <span>Filter{hasActiveFilters ? ` (${activeFilterCount})` : ''}</span>
              </button>
              {isFilterMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Filter listings"
                  className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-white/15 bg-[#151B22] shadow-2xl"
                >
                  <div className="space-y-4 p-4">
                    <fieldset>
                      <legend className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Registration type
                      </legend>
                      <div className="mt-2 space-y-1">
                        {registrationFilterOptions.map((option) => (
                          <label
                            key={option.id}
                            className="flex min-h-[38px] cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-slate-200 hover:bg-white/5"
                          >
                            <input
                              type="checkbox"
                              checked={registrationFilters.includes(option.id)}
                              onChange={(event) =>
                                setRegistrationFilters((current) =>
                                  event.target.checked
                                    ? [...current, option.id]
                                    : current.filter((value) => value !== option.id)
                                )
                              }
                              className="h-4 w-4 accent-emerald-500"
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <label className="block border-t border-white/10 pt-3">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Day
                      </span>
                      <select
                        value={dayFilter}
                        onChange={(event) => setDayFilter(event.target.value)}
                        className="mt-2 min-h-[40px] w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {['All', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(
                          (day) => (
                            <option key={day} value={day}>
                              {day === 'All' ? 'Any day' : day}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <label className="block border-t border-white/10 pt-3">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Skill tier
                      </span>
                      <select
                        value={skillFilter}
                        onChange={(event) => setSkillFilter(event.target.value)}
                        className="mt-2 min-h-[40px] w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {['All', 'Recreational', 'Intermediate', 'Competitive', 'Premier'].map((skill) => (
                          <option key={skill} value={skill}>
                            {skill === 'All' ? 'Any skill tier' : skill}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex items-center justify-between border-t border-white/10 px-4 py-3">
                    <button
                      type="button"
                      onClick={resetFilters}
                      disabled={!hasActiveFilters}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-medium text-slate-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Clear filters
                    </button>
                    <span className="text-[11px] text-slate-400">Results update live</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* League & Tournament Cards */}
        {db.leagues.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 sm:p-10 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10 text-amber-300">
              <Trophy className="h-6 w-6" />
            </div>
            <div className="space-y-1.5 max-w-xl mx-auto">
              <h3 className="font-display text-2xl font-bold text-white">
                No {typeFilter === 'League' ? 'leagues' : 'tournaments'} yet
              </h3>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Check back soon for upcoming listings, or join the waitlist for updates.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onRegisterLeague('', 'waitlist')}
                style={{ backgroundColor: db.brand.primaryColor }}
                className="min-h-[42px] rounded-lg px-5 py-2 text-xs font-bold text-slate-950 hover:opacity-90 cursor-pointer"
              >
                Join the Waitlist
              </button>
            </div>
          </div>
        ) : filteredLeagues.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center space-y-3">
            <div className="font-display text-xl font-bold text-white">
              {hasActiveFilters
                ? `No ${typeFilter === 'League' ? 'leagues' : 'tournaments'} match these filters`
                : `No ${typeFilter === 'League' ? 'leagues' : 'tournaments'} available yet`}
            </div>
            <p className="text-xs text-slate-400">
              {hasActiveFilters ? 'Clear one or more filters to see more listings.' : 'Try the other listing type.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear filters</span>
              </button>
            )}
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filteredLeagues.map((league: League) => {
            const venue = db.venues.find((v) => v.id === league.venueId);

            return (
              <article
                key={league.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#111821] transition-colors hover:border-white/20"
              >
                <div className="relative h-44 w-full overflow-hidden bg-[#090D12]">
                  {!imgErrors[league.id] ? (
                    <img
                      src={league.imageUrl?.trim() || heroImage}
                      alt={league.name}
                      referrerPolicy="no-referrer"
                      onError={() => setImgErrors((prev) => ({ ...prev, [league.id]: true }))}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-br from-emerald-950/60 to-[#090D12] flex items-center justify-center">
                      <Trophy className="h-12 w-12 text-amber-400/50" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#111821] via-black/35 to-transparent" />

                  <div className="absolute left-3.5 right-3.5 top-3.5 flex items-center justify-between gap-2">
                    <span
                      className={`rounded-md px-2.5 py-1 text-[11px] font-bold border ${
                        league.status === 'TESTING'
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : league.status === 'LIVE'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-slate-800/90 border-white/20 text-slate-200'
                      }`}
                    >
                      {getStatusLabel(league.status)}
                    </span>
                    <span className="rounded-md border border-white/20 bg-[#090D12]/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
                      {league.leagueType}
                    </span>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                  <div className="space-y-2.5">
                    <h3 className="font-display text-xl font-bold leading-tight text-white">
                      {league.name}
                    </h3>
                    <div className="flex items-center gap-2 text-sm text-slate-300">
                      <MapPin className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        {venue?.name || league.locationName}
                        {league.city || venue?.city ? ` · ${league.city || venue?.city}` : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                        {league.dayOfWeek}s
                      </span>
                      <span>{league.format} · {league.division}</span>
                      <span className="text-emerald-300">{league.skillLevel}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() => onRegisterLeague(league.id, 'team')}
                      style={{ backgroundColor: db.brand.primaryColor }}
                      className="min-h-[40px] flex-1 rounded-lg px-4 py-2 text-xs font-semibold text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
                    >
                      Register
                    </button>
                    <button
                      type="button"
                      onClick={() => onRegisterLeague(league.id, 'waitlist')}
                      className="min-h-[40px] rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap"
                    >
                      Waitlist
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenHub(league.id)}
                      className="min-h-[40px] rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-white hover:bg-white/5 cursor-pointer whitespace-nowrap"
                    >
                      Hub
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        )}
      </section>

      {/* Sponsors & Partners Showcase + Become a Partner Form */}
      <section id="partnerships" className="order-6 mx-auto max-w-7xl px-4 sm:px-6 space-y-6 scroll-mt-24">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-3xl font-bold text-white tracking-tight">
              Venue Partners & Local Sponsors
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Local venues and community partners help make every season possible.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowPartnerForm((p) => !p);
              setPartnerSubmitted(false);
            }}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer self-start sm:self-auto"
          >
            <Handshake className="h-4 w-4 text-emerald-400" />
            <span>Become a Partner / Sponsor</span>
          </button>
        </div>

        {showPartnerForm && (
          <form
            onSubmit={handlePartnerSubmit}
            className="rounded-2xl border border-emerald-500/30 bg-[#111821] p-6 space-y-4"
          >
            <div className="text-base font-bold text-white">
              Partner & Sponsor Inquiry Form
            </div>
            {partnerSubmitted ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-300">
                Inquiry received! Our COO & League Admin can review and approve your sponsor card in the Admin Dashboard.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Business / Venue Name"
                    value={partnerName}
                    onChange={(e) => setPartnerName(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={partnerCategory}
                    onChange={(e) => setPartnerCategory(e.target.value as Partner['category'])}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    <option value="Local Sponsor">Local Sponsor</option>
                    <option value="Turf Venue">Turf Venue</option>
                    <option value="Equipment & Apparel">Equipment & Apparel</option>
                    <option value="Media Partner">Media Partner</option>
                  </select>
                  <input
                    type="email"
                    required
                    placeholder="Contact Email"
                    value={partnerEmail}
                    onChange={(e) => setPartnerEmail(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="url"
                    placeholder="Website / Promo Link"
                    value={partnerUrl}
                    onChange={(e) => setPartnerUrl(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Player perk or partnership description (e.g. 15% off recovery massages for league players)"
                    value={partnerTagline}
                    onChange={(e) => setPartnerTagline(e.target.value)}
                    className="flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 cursor-pointer whitespace-nowrap"
                  >
                    Submit Partner Inquiry
                  </button>
                </div>
              </>
            )}
          </form>
        )}

        {approvedPartners.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 text-center text-xs text-slate-400">
            No approved partners yet — apply via the Partner Inquiry button above or add partners in Admin.
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {approvedPartners.map((pt) => (
            <div
              key={pt.id}
              className="rounded-2xl border border-white/10 bg-[#111821] p-5 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="text-[11px] font-semibold text-emerald-400">{pt.category}</div>
                <div className="font-display text-xl font-bold text-white mt-0.5">{pt.name}</div>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{pt.tagline}</p>
              </div>
              <a
                href={pt.promoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:text-amber-200 pt-2 border-t border-white/5"
              >
                <span>Visit Partner</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          ))}
        </div>
        )}
      </section>
    </div>
  );
};
