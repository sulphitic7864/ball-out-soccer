import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trophy,
  MapPin,
  Calendar,
  Filter,
  RotateCcw,
  Handshake,
  ExternalLink,
  GitBranch,
  ShieldCheck,
} from 'lucide-react';
import heroImage from '../assets/images/hero_floodlit_pitch_1795345163452.jpg';
import type {
  HostSport,
  League,
  LeagueDatabase,
  LeagueDivision,
  LeagueFormat,
  LeagueType,
  Partner,
} from '../types.ts';
import {
  checkCoEdTeamCompliance,
  computeChampionsCupSeeds,
  getPickupSportLabel,
  isPickupTournamentFormat,
} from '../utils/leagueHelpers.ts';
import { TeamRegistrationInvites } from '../components/TeamRegistrationInvites.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

type RegistrationFilter = 'team' | 'freeAgent' | 'friends';
type DirectoryType = 'All' | LeagueType | 'Events' | 'Pickup Runs';
type DirectoryListingType = 'All' | DirectoryType;
const registrationFilterOptions: { id: RegistrationFilter; label: string }[] = [
  { id: 'team', label: 'Full Team' },
  { id: 'freeAgent', label: 'Free Agents' },
  { id: 'friends', label: 'Play with Friends' },
];

interface LeagueDirectoryProps {
  db: LeagueDatabase;
  selectedLeagueType: DirectoryListingType;
  onSelectLeagueType: (type: DirectoryListingType) => void;
  onRegisterLeague: (leagueId: string, mode?: 'team' | 'split' | 'solo' | 'waitlist') => void;
  onOpenHub: (leagueId: string) => void;
  onBrowseSchedule: () => void;
  currentUserEmail?: string;
  onOpenAccount: () => void;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onUnlockPrivateLeague: (code: string) => Promise<void>;
  organizerSlug?: string;
  currentUserRole?: 'admin' | 'host-admin' | 'user' | null;
}

export const LeagueDirectory: React.FC<LeagueDirectoryProps> = ({
  db,
  selectedLeagueType,
  onSelectLeagueType,
  onRegisterLeague,
  onOpenHub,
  onBrowseSchedule,
  currentUserEmail,
  onOpenAccount,
  onDatabaseUpdate,
  onUnlockPrivateLeague,
  organizerSlug,
  currentUserRole,
}) => {
  const [typeFilter, setTypeFilter] = useState<DirectoryType>(selectedLeagueType);
  const [registrationFilters, setRegistrationFilters] = useState<RegistrationFilter[]>([]);
  const [dayFilter, setDayFilter] = useState<string>('All');
  const [skillFilter, setSkillFilter] = useState<string>('All');
  const [sportFilter, setSportFilter] = useState<'All Sports' | HostSport>('All Sports');
  const [visibilityFilter, setVisibilityFilter] = useState<'All' | 'Public' | 'Private'>('Public');
  const [formatFilter, setFormatFilter] = useState<'All' | LeagueFormat>('All');
  const [divisionFilter, setDivisionFilter] = useState<'All' | LeagueDivision>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [privateInviteCode, setPrivateInviteCode] = useState('');
  const setPrivateInviteNotice = (message: string) => notifyToastFromMessage(message);
  const [unlockingPrivateLeague, setUnlockingPrivateLeague] = useState(false);
  const bannerAudience = db.brand.bannerAudience || 'everyone';
  const showSiteBanner = db.brand.bannerEnabled && (
    bannerAudience === 'everyone' ||
    (bannerAudience === 'hosts' && (currentUserRole === 'host-admin' || currentUserRole === 'admin')) ||
    (bannerAudience === 'players' && currentUserRole !== 'host-admin')
  );
  const normalizedUserEmail = currentUserEmail?.trim().toLowerCase();
  const userRegistrationsByLeague = useMemo(
    () =>
      new Map(
        db.players
          .filter(
            (player) =>
              (player.email.trim().toLowerCase() === normalizedUserEmail ||
                player.onCallPartner?.partnerEmail.trim().toLowerCase() === normalizedUserEmail) &&
              !player.registrationCancelledAt &&
              !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
          )
          .map((player) => [player.leagueId, player])
      ),
    [db.players, db.teams, normalizedUserEmail]
  );

  // Become a Partner form
  const [showPartnerForm, setShowPartnerForm] = useState(false);
  const [partnerName, setPartnerName] = useState('');
  const [partnerCategory, setPartnerCategory] = useState<Partner['category']>('Local Sponsor');
  const [partnerTagline, setPartnerTagline] = useState('');
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerUrl, setPartnerUrl] = useState('');
  const [partnerSubmitted, setPartnerSubmitted] = useState(false);

  useEffect(() => {
    setTypeFilter(selectedLeagueType);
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

  const filteredListings = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const matchesFilters = (lg: League) => {
      if (lg.status === 'DRAFT' || lg.unpublishedAt) return false;
      if (organizerSlug && lg.customSlug?.toLowerCase() !== organizerSlug) return false;
      if (
        query &&
        ![lg.name, lg.hostOrganizationName || '', lg.city || ''].some((value) =>
          value.toLocaleLowerCase().includes(query)
        )
      ) {
        return false;
      }
      if (sportFilter !== 'All Sports' && (lg.sport || 'soccer') !== sportFilter) return false;
      if (formatFilter !== 'All' && lg.format !== formatFilter) return false;
      if (divisionFilter !== 'All' && lg.division !== divisionFilter) return false;
      if (typeFilter === 'Pickup Runs' && !isPickupTournamentFormat(lg.tournamentEventFormat)) {
        return false;
      }
      if (typeFilter === 'Events' && lg.tournamentEventFormat !== 'two-team-event') return false;
      if (
        typeFilter !== 'All' &&
        typeFilter !== 'Pickup Runs' &&
        typeFilter !== 'Events' &&
        (lg.leagueType !== typeFilter ||
          isPickupTournamentFormat(lg.tournamentEventFormat) ||
          lg.tournamentEventFormat === 'two-team-event')
      ) {
        return false;
      }
      if (dayFilter !== 'All' && lg.dayOfWeek !== dayFilter) return false;
      if (skillFilter !== 'All' && lg.skillLevel !== skillFilter) return false;
      if (registrationFilters.length > 0) {
        const canRegisterTeam =
          lg.status !== 'COMPLETED' &&
          lg.registrationAudience !== 'free-agents-only' &&
          db.teams.filter(
            (team) =>
              team.leagueId === lg.id &&
              !team.registrationUnavailable &&
              !(
                team.registrationStatus === 'Pending Payment' &&
                team.captainRegistrationSessionId &&
                (team.amountPaid || 0) <= 0
              )
          ).length < lg.maxTeams;
        const registrationTypeAvailable = registrationFilters.some((registrationType) => {
          if (lg.status === 'COMPLETED') return false;
          if (registrationType === 'team') return canRegisterTeam;
          return true;
        });
        if (!registrationTypeAvailable) return false;
      }
      return true;
    };
    const matches = db.leagues.filter(matchesFilters);
    return {
      publicLeagues:
        visibilityFilter === 'Private'
          ? []
          : matches.filter((league) => league.visibility !== 'private')
            .sort((left, right) => Number(Boolean(right.featured)) - Number(Boolean(left.featured))),
      privateLeagues:
        visibilityFilter === 'Public'
          ? []
          : matches.filter((league) => league.visibility === 'private'),
    };
  }, [
    db.leagues,
    organizerSlug,
    db.teams,
    typeFilter,
    sportFilter,
    visibilityFilter,
    formatFilter,
    divisionFilter,
    registrationFilters,
    dayFilter,
    skillFilter,
    searchQuery,
  ]);
  const filteredLeagues = filteredListings.publicLeagues;
  const filteredPrivateLeagues = filteredListings.privateLeagues;
  const upcomingDirectoryMatches = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const visiblePublicLeagueIds = new Set(
      filteredLeagues
        .filter((league) => league.visibility !== 'private')
        .map((league) => league.id)
    );
    return db.matches
      .filter(
        (match) =>
          visiblePublicLeagueIds.has(match.leagueId) &&
          match.status === 'Scheduled' &&
          match.scheduleAlertStatus !== 'Cancelled' &&
          match.scheduledDate >= today
      )
      .sort((a, b) =>
        `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`)
      );
  }, [db.matches, filteredLeagues]);

  const approvedPartners = db.partners.filter((p) => p.status === 'Approved');

  const cup = db.championsCup;
  const cupSeeds = useMemo(
    () =>
      cup?.enabled
        ? computeChampionsCupSeeds(cup.linkedLeagueIds, db.leagues, db.teams, db.matches)
        : [],
    [cup, db.leagues, db.teams, db.matches]
  );

  const resetFilters = () => {
    setTypeFilter('All');
    onSelectLeagueType('All');
    setRegistrationFilters([]);
    setDayFilter('All');
    setSkillFilter('All');
    setSportFilter('All Sports');
    setVisibilityFilter('All');
    setFormatFilter('All');
    setDivisionFilter('All');
    setSearchQuery('');
  };

  const activeFilterCount =
    Number(typeFilter !== 'All') +
    Number(registrationFilters.length > 0) +
    Number(dayFilter !== 'All') +
    Number(skillFilter !== 'All') +
    Number(sportFilter !== 'All Sports') +
    Number(visibilityFilter !== 'All') +
    Number(formatFilter !== 'All') +
    Number(divisionFilter !== 'All') +
    Number(searchQuery.trim().length > 0);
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

  const unlockPrivateListing = async (listingName?: string) => {
    setUnlockingPrivateLeague(true);
    setPrivateInviteNotice('');
    try {
      await onUnlockPrivateLeague(privateInviteCode.trim());
      setPrivateInviteCode('');
      setVisibilityFilter('Private');
      setPrivateInviteNotice(
        listingName
          ? `Invite accepted. ${listingName} is available in the unlocked private listings below.`
          : 'Private competition access granted. Unlocked listings are shown in a separate private section below.'
      );
    } catch (error) {
      setPrivateInviteNotice(error instanceof Error ? error.message : 'Could not unlock this competition.');
    } finally {
      setUnlockingPrivateLeague(false);
    }
  };

  const getStatusLabel = (status: League['status']) => {
    if (status === 'DRAFT') return 'Draft';
    if (status === 'TESTING') return 'Registration Open';
    if (status === 'OPEN') return 'Open Season';
    if (status === 'LIVE') return 'Live Season';
    return 'Completed';
  };
  const listingNoun =
    typeFilter === 'League'
      ? 'leagues'
      : typeFilter === 'Pickup Runs'
        ? 'pickup games'
        : typeFilter === 'Events'
          ? 'events'
          : 'tournaments';

  return (
    <div className="flex flex-col gap-12 pb-20">
      {/* Site-Wide Pre-Season / Testing Banner */}
      {showSiteBanner && (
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

      <TeamRegistrationInvites
        onDatabaseUpdate={onDatabaseUpdate}
        rulesSummary={db.brand.rulesSummary}
        waiverDocumentUrl={db.brand.waiverDocumentUrl}
        waiverDocumentName={db.brand.waiverDocumentName}
      />

      {/* Road to the Co-Ed Champion of Champions Cup */}
      {cup?.enabled && cupSeeds.length >= 2 && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6 space-y-6">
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
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            await unlockPrivateListing();
          }}
          className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#111821] p-4 sm:flex-row sm:items-end"
        >
          <label className="flex-1 text-xs font-medium text-slate-300">
            Enter a private league or event code
            <input
              aria-label="Private league invite code"
              value={privateInviteCode}
              onChange={(event) => setPrivateInviteCode(event.target.value.toUpperCase())}
              autoComplete="off"
              minLength={6}
              maxLength={6}
              pattern="[A-Za-z0-9]{6}"
              placeholder="6-character invite code"
              required
              className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
            />
          </label>
          <button
            type="submit"
            disabled={unlockingPrivateLeague || privateInviteCode.trim().length !== 6}
            className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            {unlockingPrivateLeague ? 'Checking…' : 'Unlock'}
          </button>
        </form>
        <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#111821] p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sport filter">
            {([
              ['All Sports', 'All Sports'],
              ['soccer', 'Soccer'],
              ['basketball', 'Basketball'],
              ['volleyball', 'Volleyball'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={sportFilter === value}
                onClick={() => setSportFilter(value)}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${
                  sportFilter === value ? 'bg-emerald-500 text-slate-950' : 'border border-white/10 text-slate-300 hover:bg-white/5'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Visibility filter">
            {(['All', 'Public', 'Private'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={visibilityFilter === value}
                onClick={() => setVisibilityFilter(value)}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${
                  visibilityFilter === value ? 'bg-white/10 text-white' : 'border border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold leading-tight text-white tracking-tight sm:text-3xl">
              Ball Out Soccer: Changing the Game for Everyone.
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
              New Men&apos;s, Women&apos;s &amp; Co-Ed leagues loading now. Join as a full squad or free agent, play for cash prizes, and let&apos;s make soccer fun again.
            </p>
            <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#111821] px-3 py-1.5">
              <span className="text-[11px] text-slate-400">Leagues &amp; Tournaments</span>
              <span className="font-mono-num text-sm font-bold text-white">
                {db.leagues.filter(
                  (league) => league.visibility !== 'private' && league.status !== 'DRAFT' && !league.unpublishedAt
                ).length}
              </span>
            </div>
            <button
              type="button"
              onClick={onBrowseSchedule}
              className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
            >
              <Calendar className="h-4 w-4 text-emerald-300" />
              Browse public schedules
            </button>
          </div>

          <label className="block min-w-48 flex-1 text-xs font-medium text-slate-300">
            Search leagues, tournaments, pickup runs, or schools
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              maxLength={100}
              placeholder="Search by league or school name"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white placeholder:text-slate-500"
            />
          </label>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 sm:justify-end">
            <div
              className="inline-flex min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/15 bg-[#111821] p-1"
              role="group"
              aria-label="Competition format filter"
            >
              {(['All', 'League', 'Tournament', 'Pickup Runs', 'Events'] as const).map((tp) => (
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
                  {tp === 'League'
                    ? 'Leagues'
                    : tp === 'All'
                      ? 'All'
                    : tp === 'Tournament'
                      ? 'Tournaments'
                      : tp === 'Events'
                        ? 'Events'
                        : 'Pickup Runs'}
                </button>
              ))}
            </div>

            <div ref={filterMenuRef} className="relative ml-auto">
              <button
                type="button"
                onClick={() => setIsFilterMenuOpen((open) => !open)}
                aria-haspopup="dialog"
                aria-expanded={isFilterMenuOpen}
                className={`min-h-[42px] inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium cursor-pointer transition-colors ${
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
                    <label className="block">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Team format
                      </span>
                      <select
                        value={formatFilter}
                        onChange={(event) => setFormatFilter(event.target.value as typeof formatFilter)}
                        className="mt-2 min-h-[40px] w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {(['All', '5v5', '6v6', '7v7', '11v11'] as const).map((format) => (
                          <option key={format} value={format}>
                            {format === 'All' ? 'Any format' : format}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block border-t border-white/10 pt-3">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Division
                      </span>
                      <select
                        value={divisionFilter}
                        onChange={(event) => setDivisionFilter(event.target.value as typeof divisionFilter)}
                        className="mt-2 min-h-[40px] w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {(['All', 'Male', 'Female', 'Co-Ed', 'Any'] as const).map((division) => (
                          <option key={division} value={division}>
                            {division === 'All' ? 'Any division' : division}
                          </option>
                        ))}
                      </select>
                    </label>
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

        <section className="rounded-2xl border border-sky-300/20 bg-sky-300/5 p-4 sm:p-5" aria-labelledby="players-master-schedule-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-200">Players directory</p>
              <h2 id="players-master-schedule-title" className="mt-1 font-display text-xl font-bold text-white">
                Master schedule · upcoming public games
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                Browse scheduled games before opening a league. Sport, visibility, competition format, division, day, and search filters above apply.
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseSchedule}
              className="min-h-9 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/5"
            >
              Open full schedule
            </button>
          </div>
          {upcomingDirectoryMatches.length > 0 ? (
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              {upcomingDirectoryMatches.map((match) => {
                const league = db.leagues.find((entry) => entry.id === match.leagueId);
                if (!league) return null;
                return (
                  <article key={match.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090D12]/80 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-sky-100">
                        {league.name} · {league.sport || 'soccer'}
                      </p>
                      <h3 className="mt-1 truncate text-sm font-bold text-white">
                        {match.homeTeamName} <span className="text-slate-500">vs</span> {match.awayTeamName}
                      </h3>
                      <p className="mt-1 text-xs text-slate-400">
                        {match.scheduledDate} · {match.scheduledTime} · {league.locationName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenHub(league.id)}
                      className="min-h-9 shrink-0 rounded-lg bg-sky-200 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-sky-100"
                    >
                      View event
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 rounded-xl border border-white/10 bg-[#090D12]/70 p-4 text-sm text-slate-300">
              No upcoming public games match the current filters. Clear filters or browse the full schedule.
            </p>
          )}
        </section>

        {/* League & Tournament Cards */}
        {db.leagues.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 sm:p-10 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10 text-amber-300">
              <Trophy className="h-6 w-6" />
            </div>
            <div className="space-y-1.5 max-w-xl mx-auto">
              <h3 className="font-display text-2xl font-bold text-white">
                No {listingNoun} yet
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
                ? `No ${listingNoun} match these filters`
                : `No ${listingNoun} available yet`}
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
            const userRegistration = userRegistrationsByLeague.get(league.id);
            const isPickup = isPickupTournamentFormat(league.tournamentEventFormat);
            const activeTeamCount = db.teams.filter(
              (team) =>
                team.leagueId === league.id &&
                !team.registrationUnavailable &&
                !(
                  team.registrationStatus === 'Pending Payment' &&
                  team.captainRegistrationSessionId &&
                  (team.amountPaid || 0) <= 0
                )
            ).length;
            const playerCount = db.players
              .filter(
                (player) =>
                  player.leagueId === league.id &&
                  !player.registrationCancelledAt &&
                  !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
              )
              .reduce((count, player) => count + (player.onCallPartner ? 2 : 1), 0);
            const capacityReached = isPickup
              ? playerCount >= (league.maxPlayers ?? 14)
              : activeTeamCount >= league.maxTeams;
            const remainingSpots = isPickup
              ? Math.max(0, (league.maxPlayers ?? 14) - playerCount)
              : Math.max(0, league.maxTeams - activeTeamCount);
            const leagueTeams = db.teams.filter(
              (team) => team.leagueId === league.id && !team.registrationUnavailable
            );
            const hasStripePayments = leagueTeams.some(
              (team) => team.registrationPaymentsRequireStripe === true
            );
            const hasManualPayments = leagueTeams.some(
              (team) =>
                (team.totalFee > 0 || league.entryFeeTeam > 0 || league.entryFeeSolo > 0) &&
                team.registrationPaymentsRequireStripe !== true
            );
            const paymentMethodLabel =
              hasStripePayments && hasManualPayments
                ? 'Stripe & host payment'
                : hasManualPayments
                  ? 'Manual host payment / approval'
                  : hasStripePayments
                    ? 'Stripe online payment'
                    : 'No payment required';
            const registrationComplete =
              userRegistration?.registrationStatus === 'Complete' && userRegistration.waiverSigned;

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
                      {isPickup
                        ? `Pickup ${getPickupSportLabel(league.tournamentEventFormat)}`
                        : league.tournamentEventFormat === 'two-team-event'
                          ? 'Event'
                          : league.leagueType}
                    </span>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                  <div className="space-y-2.5">
                    <h3 className="font-display text-xl font-bold leading-tight text-white">
                      {league.name}
                    </h3>
                    <div className="flex flex-wrap gap-2 text-[10px] font-semibold">
                      <span
                        className={`rounded-full border px-2 py-1 ${
                          paymentMethodLabel.startsWith('Manual')
                            ? 'border-amber-300/30 bg-amber-300/10 text-amber-100'
                            : paymentMethodLabel.startsWith('Stripe')
                              ? 'border-sky-300/30 bg-sky-300/10 text-sky-100'
                              : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {paymentMethodLabel}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-1 ${
                          capacityReached
                            ? 'border-amber-300/30 bg-amber-300/10 text-amber-100'
                            : 'border-emerald-300/30 bg-emerald-300/10 text-emerald-100'
                        }`}
                      >
                        {capacityReached
                          ? 'Waitlist Open'
                          : `Spots Remaining: ${remainingSpots} ${isPickup ? 'players' : 'teams'}`}
                      </span>
                      {league.visibility === 'private' && (
                        <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-amber-100">Private</span>
                      )}
                      {league.featured && (
                        <span className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2 py-1 text-emerald-100">Featured</span>
                      )}
                      {league.hostOrganizationType === 'school' && (
                        <span className="rounded-full border border-sky-300/30 bg-sky-300/10 px-2 py-1 text-sky-100">
                          School{league.hostOrganizationName ? ` · ${league.hostOrganizationName}` : ''}
                        </span>
                      )}
                      {league.sport && (
                        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1 capitalize text-slate-300">
                          {league.sport}
                        </span>
                      )}
                    </div>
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
                        {league.tournamentEventFormat !== undefined &&
                        league.tournamentEventFormat !== 'standard' &&
                        league.tournamentEventDates?.[0]
                          ? league.tournamentEventDates[0]
                          : `${league.dayOfWeek}s`}
                      </span>
                      <span>{league.format} · {league.division}</span>
                      <span className="text-emerald-300">{league.skillLevel}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className={league.managedByBallOut === false ? 'text-amber-300' : 'text-emerald-300'}>
                        {league.managedByBallOut === false
                          ? 'Not managed by Ball Out Soccer'
                          : 'Managed by Ball Out Soccer'}
                      </span>
                      {league.hostEmail && (
                        <a
                          href={`mailto:${league.hostEmail}`}
                          className="text-slate-300 hover:text-white"
                        >
                          {league.hostEmail}
                        </a>
                      )}
                      {league.managedByBallOut === false && league.hostSocialUrl && (
                        <a
                          href={league.hostSocialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                        >
                          Host social media
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {league.sponsorName && league.sponsorUrl && (
                    <a
                      href={league.sponsorUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#090D12]/70 p-3 transition-colors hover:border-white/20"
                    >
                      {league.sponsorImageUrl ? (
                        <img
                          src={league.sponsorImageUrl}
                          alt=""
                          className="h-10 w-10 rounded-lg object-contain"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <Handshake className="h-5 w-5 shrink-0 text-emerald-300" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Event sponsor</span>
                        <span className="block truncate text-sm font-semibold text-white">{league.sponsorName}</span>
                      </span>
                      <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
                    </a>
                  )}

                  <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        userRegistration
                          ? onOpenAccount()
                          : capacityReached
                            ? onRegisterLeague(league.id, 'waitlist')
                          : onRegisterLeague(
                              league.id,
                              isPickup ? 'solo' : 'team'
                            )
                      }
                      style={{ backgroundColor: db.brand.primaryColor }}
                      className="min-h-[40px] flex-1 rounded-lg px-4 py-2 text-xs font-semibold text-slate-950 hover:opacity-90 cursor-pointer"
                    >
                      {userRegistration
                        ? registrationComplete
                          ? 'Already in league · View schedule'
                          : 'Registration in progress · View account'
                        : capacityReached
                          ? 'Join Waitlist'
                          : isPickup
                          ? 'Join Pickup'
                          : league.tournamentEventFormat === 'two-team-event'
                            ? 'Join Event'
                            : 'Register'}
                    </button>
                    {!userRegistration && !capacityReached && (
                      <button
                        type="button"
                        onClick={() => onRegisterLeague(league.id, 'waitlist')}
                        className="min-h-[40px] rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap"
                      >
                        Waitlist
                      </button>
                    )}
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

      {filteredPrivateLeagues.length > 0 && (
        <section
          className="mx-auto w-full max-w-7xl space-y-4 px-4 sm:px-6"
          aria-labelledby="unlocked-private-leagues-title"
        >
          <div className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-200">
              Invite access only
            </p>
            <h2 id="unlocked-private-leagues-title" className="mt-1 font-display text-xl font-bold text-white">
              Unlocked private listings
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              These listings stay outside the public directory and only appear after invite-code access or an existing membership.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {filteredPrivateLeagues.map((league) => {
              const isPickup = isPickupTournamentFormat(league.tournamentEventFormat);
              const activeTeams = db.teams.filter(
                (team) =>
                  team.leagueId === league.id &&
                  !team.registrationUnavailable &&
                  !(
                    team.registrationStatus === 'Pending Payment' &&
                    team.captainRegistrationSessionId &&
                    (team.amountPaid || 0) <= 0
                  )
              ).length;
              const activePlayers = db.players
                .filter(
                  (player) =>
                    player.leagueId === league.id &&
                    !player.registrationCancelledAt &&
                    !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
                )
                .reduce((count, player) => count + (player.onCallPartner ? 2 : 1), 0);
              const maxSpots = isPickup ? league.maxPlayers ?? 14 : league.maxTeams;
              const filledSpots = isPickup ? activePlayers : activeTeams;
              const remainingSpots = Math.max(0, maxSpots - filledSpots);
              const capacityReached = filledSpots >= maxSpots;
              const registration = userRegistrationsByLeague.get(league.id);
              const privateTeams = db.teams.filter(
                (team) => team.leagueId === league.id && !team.registrationUnavailable
              );
              const privateHasStripe = privateTeams.some(
                (team) => team.registrationPaymentsRequireStripe === true
              );
              const privateHasManual = privateTeams.some(
                (team) =>
                  (team.totalFee > 0 || league.entryFeeTeam > 0 || league.entryFeeSolo > 0) &&
                  team.registrationPaymentsRequireStripe !== true
              );
              const paymentMode =
                privateHasStripe && privateHasManual
                  ? 'Stripe & host payment'
                  : privateHasManual
                    ? 'Manual host payment / approval'
                    : privateHasStripe
                      ? 'Stripe online payment'
                      : 'No payment required';
              return (
                <article
                  key={league.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-300/20 bg-[#111821] p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate font-display text-lg font-bold text-white">{league.name}</h3>
                      <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-[10px] font-semibold text-amber-100">
                        Private
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {league.city} · {league.sport || 'soccer'} · {league.format} · {league.division}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-semibold">
                      <span
                        className={`rounded-full border px-2 py-1 ${
                          paymentMode.startsWith('Manual')
                            ? 'border-amber-300/30 bg-amber-300/10 text-amber-100'
                            : paymentMode.startsWith('Stripe')
                              ? 'border-sky-300/30 bg-sky-300/10 text-sky-100'
                              : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {paymentMode}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-1 ${
                          capacityReached
                            ? 'border-amber-300/30 bg-amber-300/10 text-amber-100'
                            : 'border-emerald-300/30 bg-emerald-300/10 text-emerald-100'
                        }`}
                      >
                        {capacityReached
                          ? 'Waitlist Open'
                          : `Spots Remaining: ${remainingSpots} ${isPickup ? 'players' : 'teams'}`}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenHub(league.id)}
                      className="min-h-10 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/5"
                    >
                      Hub
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        registration
                          ? onOpenAccount()
                          : onRegisterLeague(
                              league.id,
                              capacityReached ? 'waitlist' : isPickup ? 'solo' : 'team'
                            )
                      }
                      style={{ backgroundColor: db.brand.primaryColor }}
                      className="min-h-10 rounded-lg px-3 py-2 text-xs font-bold text-slate-950 hover:opacity-90"
                    >
                      {registration ? 'View registration' : capacityReached ? 'Join waitlist' : 'Register'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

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
