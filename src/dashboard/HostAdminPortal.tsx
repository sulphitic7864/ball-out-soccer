import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Copy, LogOut, ShieldCheck } from 'lucide-react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import type {
  HostDefaultMode,
  HostOrganizationType,
  HostSetupProfile,
  HostSport,
  HostingPlan,
  HostingLayoutId,
  LeagueTheme,
  League,
  LeagueDatabase,
  Player,
  PlayerPosition,
} from '../types.ts';
import { computeStandings } from '../utils/leagueHelpers.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';
import {
  DEFAULT_HOSTING_PLANS,
  HOSTING_LAYOUTS,
  HOSTING_PLAN_TIER_DETAILS,
} from '../utils/hostingPlanTiers.ts';
import { SupportDeskPanel } from '../components/SupportDeskPanel.tsx';
import { HostingLayoutPicker } from '../components/HostingLayoutPicker.tsx';
import { LinkLeagueWorkspace } from './LinkLeagueWorkspace.tsx';

interface HostAdminPortalProps {
  db: LeagueDatabase;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onBrowseLeagues: () => void;
  onViewPlans: () => void;
  onSignOut: () => void;
}

interface ApiResult {
  error?: string;
  code?: string;
  checkoutUrl?: string;
  authorizeUrl?: string;
  alreadyActive?: boolean;
  message?: string;
  db?: LeagueDatabase;
  leagueId?: string;
  leagues?: League[];
  profile?: HostSetupProfile;
}

async function postJson(
  path: string,
  token: string,
  body: Record<string, unknown>,
  method = 'POST'
): Promise<ApiResult> {
  const response = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as ApiResult;
  if (!response.ok) throw new Error(result.error || 'The organizer request could not be completed.');
  return result;
}

function databaseFromResult(result: ApiResult): LeagueDatabase | undefined {
  if (result.db && Array.isArray(result.db.leagues)) return result.db;
  if (Array.isArray(result.leagues)) return result as LeagueDatabase;
  return undefined;
}

function planPrice(
  plan: HostingPlan,
  cycle: 'monthly' | 'season' | 'promo',
  seasonTermMonths: 4 | 8 | 12
): number | null {
  const defaultPlan = DEFAULT_HOSTING_PLANS.find((entry) => entry.id === plan.id);
  if (cycle === 'monthly') {
    return plan.monthlyPriceCad === undefined
      ? defaultPlan?.monthlyPriceCad ?? null
      : plan.monthlyPriceCad;
  }
  if (cycle === 'season') {
    const fourMonthPrice = plan.perSeasonPriceCad === undefined
      ? defaultPlan?.perSeasonPriceCad ?? null
      : plan.perSeasonPriceCad;
    return fourMonthPrice === null ? null : fourMonthPrice * seasonTermMonths / 4;
  }
  if (plan.promoPriceCad !== null && plan.promoPriceCad !== undefined) {
    return plan.promoPriceCad;
  }
  const fourMonthPrice = plan.perSeasonPriceCad === undefined
    ? defaultPlan?.perSeasonPriceCad ?? null
    : plan.perSeasonPriceCad;
  return fourMonthPrice === null
    ? null
    : fourMonthPrice * (plan.promoPurchaseTermMonths || 4) / 4;
}

function formatPromoCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface FirstEventDraft {
  competitionName?: string;
  competitionCity?: string;
  venueName?: string;
  sport?: HostSport;
  competitionKind?: HostDefaultMode;
}

function readFirstEventDraft(userId?: string): FirstEventDraft {
  if (!userId) return {};
  try {
    const raw = window.sessionStorage.getItem(`ball-out-first-event:${userId}`);
    if (!raw) return {};
    const value = JSON.parse(raw) as FirstEventDraft;
    return value && typeof value === 'object' ? value : {};
  } catch (error) {
    console.warn('Could not restore the saved first-event draft.', error);
    return {};
  }
}

export const HostAdminPortal: React.FC<HostAdminPortalProps> = ({
  db,
  onDatabaseUpdate,
  onBrowseLeagues,
  onViewPlans,
  onSignOut,
}) => {
  const auth = useAppAuth();
  const [savedFirstEventDraft] = useState(() => readFirstEventDraft(auth.userId));
  const firstEventWizardRef = React.useRef<HTMLFormElement>(null);
  const hostingPlansRef = React.useRef<HTMLElement>(null);
  const hostProfile = db.hostProfiles.find((profile) => profile.userId === auth.userId);
  const setupComplete = Boolean(hostProfile?.setupCompletedAt);
  const hostedLeagues = db.leagues.filter((league) => league.ownerUserId === auth.userId);
  const activeHostedLeagues = hostedLeagues.filter((league) => league.status !== 'COMPLETED');
  const activeHostedLeagueIds = new Set(activeHostedLeagues.map((league) => league.id));
  const activeHostedTeams = db.teams.filter(
    (team) => activeHostedLeagueIds.has(team.leagueId) && !team.registrationUnavailable && !team.registrationCancelledAt
  );
  const activeHostedTeamIds = new Set(activeHostedTeams.map((team) => team.id));
  const activeHostedPlayers = db.players.filter(
    (player) =>
      activeHostedLeagueIds.has(player.leagueId) &&
      activeHostedTeamIds.has(player.teamId) &&
      !player.registrationCancelledAt
  );
  const [selectedLeagueId, setSelectedLeagueId] = useState(hostedLeagues[0]?.id || '');
  const [selectedPlanId, setSelectedPlanId] = useState<HostingPlan['id']>(
    db.hostingPlans.find((plan) => plan.active)?.id || 'starter'
  );
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'season' | 'promo'>('monthly');
  const [clockNow, setClockNow] = useState(Date.now());
  const [seasonTermMonths, setSeasonTermMonths] = useState<4 | 8 | 12>(4);
  const [hostingPromoCode, setHostingPromoCode] = useState('');
  const [hostingSafetyAcknowledged, setHostingSafetyAcknowledged] = useState(false);
  const [hostingSafetyDeclined, setHostingSafetyDeclined] = useState(false);
  const [competitionName, setCompetitionName] = useState(savedFirstEventDraft.competitionName || '');
  const [competitionCity, setCompetitionCity] = useState(savedFirstEventDraft.competitionCity || '');
  const [venueName, setVenueName] = useState(savedFirstEventDraft.venueName || '');
  const [competitionKind, setCompetitionKind] = useState<HostDefaultMode>(
    savedFirstEventDraft.competitionKind || hostProfile?.defaultMode || 'league'
  );
  const [competitionSport, setCompetitionSport] = useState<HostSport>(
    savedFirstEventDraft.sport || hostProfile?.primarySport || 'soccer'
  );
  const [allowOnCallRegistration, setAllowOnCallRegistration] = useState(true);
  const [teamName, setTeamName] = useState('');
  const [captainName, setCaptainName] = useState('');
  const [captainEmail, setCaptainEmail] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [playerEmail, setPlayerEmail] = useState('');
  const [playerGender, setPlayerGender] = useState<'Male' | 'Female'>('Male');
  const [playerPosition, setPlayerPosition] = useState<PlayerPosition>('MID');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState('');
  const [scoreDraft, setScoreDraft] = useState({ home: 0, away: 0 });
  const [replacementPlayerId, setReplacementPlayerId] = useState('');
  const [replacementFeeHandling, setReplacementFeeHandling] =
    useState<'remaining-balance' | 'free'>('free');
  const [replacementFee, setReplacementFee] = useState('');
  const setFeedback = (message: string) => notifyToastFromMessage(message);
  const [busyAction, setBusyAction] = useState('');
  const [visibilityDraft, setVisibilityDraft] = useState<'public' | 'private'>('public');
  const [publicApplicationsDraft, setPublicApplicationsDraft] = useState(false);
  const [allowCrossLeagueSubsDraft, setAllowCrossLeagueSubsDraft] = useState(false);
  const [blockPlayoffSubsDraft, setBlockPlayoffSubsDraft] = useState(true);
  const [themeDraft, setThemeDraft] = useState<LeagueTheme>({
    primary: '#10B981',
    secondary: '#059669',
    background: '#090D12',
    surface: '#111821',
    textAccent: '#34D399',
  });
  const [layoutDraft, setLayoutDraft] = useState<HostingLayoutId>('classic');
  const [customSlugDraft, setCustomSlugDraft] = useState('');
  const [externalRegistrationUrlDraft, setExternalRegistrationUrlDraft] = useState('');
  const [sponsorNameDraft, setSponsorNameDraft] = useState('');
  const [sponsorUrlDraft, setSponsorUrlDraft] = useState('');
  const [sponsorImageUrlDraft, setSponsorImageUrlDraft] = useState('');
  const [leagueLogoUrlDraft, setLeagueLogoUrlDraft] = useState('');
  const [leagueBannerUrlDraft, setLeagueBannerUrlDraft] = useState('');
  const [addonRequestDraft, setAddonRequestDraft] = useState('sponsor-slot');
  const [setupCodeDraft, setSetupCodeDraft] = useState(
    hostProfile?.setupCode || String(Math.floor(100000 + Math.random() * 900000))
  );
  const [adminNameDraft, setAdminNameDraft] = useState(hostProfile?.adminName || '');
  const [leagueNameDraft, setLeagueNameDraft] = useState(hostProfile?.leagueName || '');
  const [codeAvailability, setCodeAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'error'>('idle');
  const [organizationTypeDraft, setOrganizationTypeDraft] = useState<HostOrganizationType>('personal');
  const [primarySportDraft, setPrimarySportDraft] = useState<HostSport>(hostProfile?.primarySport || 'soccer');
  const [defaultModeDraft, setDefaultModeDraft] = useState<HostDefaultMode>(hostProfile?.defaultMode || 'league');
  const [schoolNameDraft, setSchoolNameDraft] = useState('');
  const [districtNameDraft, setDistrictNameDraft] = useState('');
  const [businessNameDraft, setBusinessNameDraft] = useState('');
  const [facilityNameDraft, setFacilityNameDraft] = useState('');
  const [taxHstNumberDraft, setTaxHstNumberDraft] = useState('');
  const [organizerHandleDraft, setOrganizerHandleDraft] = useState('');
  const [cityDraft, setCityDraft] = useState('');
  const [brandNameDraft, setBrandNameDraft] = useState(hostProfile?.brandName || '');
  const [logoUrlDraft, setLogoUrlDraft] = useState(hostProfile?.logoUrl || '');

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setBusyAction((current) => current === 'checkout' ? '' : current);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connectResult = params.get('stripeConnect');
    const addonResult = params.get('platform-fee-addon');
    if (connectResult === 'success') setFeedback('Stripe account connected. Finish any remaining verification steps in Stripe.');
    else if (connectResult === 'denied') setFeedback('Stripe connection was cancelled.');
    else if (connectResult === 'invalid' || connectResult === 'error') setFeedback('Could not complete the Stripe connection. Please try again.');
    if (addonResult === 'success') setFeedback('Stripe received your add-on checkout. The fee waiver activates after payment confirmation.');
    else if (addonResult === 'cancelled') setFeedback('Add-on checkout was cancelled; your current registration fee remains unchanged.');
    if (connectResult || addonResult) {
      params.delete('stripeConnect');
      params.delete('platform-fee-addon');
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      );
    }
  }, []);
  useEffect(() => {
    const hasPromoCountdown = db.hostingPlans.some((plan) => plan.promoEndsAt);
    const hasQueuedPromo = db.hostingSubscriptions.some(
      (subscription) =>
        subscription.billingCycle === 'promo' &&
        subscription.status === 'active' &&
        Boolean(subscription.startsAt && Date.parse(subscription.startsAt) > Date.now())
    );
    if (!hasPromoCountdown && !hasQueuedPromo) return;
    const timer = window.setInterval(
      () => setClockNow(Date.now()),
      hasPromoCountdown ? 1000 : 30_000
    );
    return () => window.clearInterval(timer);
  }, [db.hostingPlans, db.hostingSubscriptions]);

  const activeSubscription = db.hostingSubscriptions.find((subscription) => {
    if (subscription.userId !== auth.userId || subscription.status !== 'active') return false;
    if (subscription.startsAt && Date.parse(subscription.startsAt) > clockNow) return false;
    const expiresAt = subscription.expiresAt || subscription.currentPeriodEnd;
    return !expiresAt || Date.parse(expiresAt) > clockNow;
  });
  const queuedPromoSubscription = db.hostingSubscriptions.find((subscription) =>
    subscription.userId === auth.userId &&
    subscription.billingCycle === 'promo' &&
    subscription.status === 'active' &&
    Boolean(subscription.startsAt && Date.parse(subscription.startsAt) > clockNow) &&
    (!subscription.expiresAt || Date.parse(subscription.expiresAt) > clockNow)
  );
  const platformFeeAddonSubscriptions = db.platformFeeAddonSubscriptions || [];
  const platformFeeAddonSubscription = platformFeeAddonSubscriptions.find(
    (subscription) =>
      subscription.userId === auth.userId &&
      subscription.status === 'active' &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
  );
  const platformFeeAddonPastDueSubscription = platformFeeAddonSubscriptions.find(
    (subscription) => subscription.userId === auth.userId && subscription.status === 'past_due'
  );
  const platformFeeAddonPastDue = Boolean(platformFeeAddonPastDueSubscription);
  const platformFeeAddonPending = platformFeeAddonSubscriptions.some(
    (subscription) => subscription.userId === auth.userId && subscription.status === 'pending'
  );
  const platformFeeAddonActive = Boolean(platformFeeAddonSubscription);
  const platformFeeAddonOffer = db.platformFeeAddonOffer;
  const activePass = db.hostPerks.some(
    (perk) =>
      perk.userId === auth.userId &&
      perk.type === 'tier-pass' &&
      !perk.revokedAt &&
      (!perk.startsAt || Date.parse(perk.startsAt) <= Date.now()) &&
      Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > Date.now())
  );
  const gracePeriodActive = Boolean(
    hostProfile?.gracePeriodEndsAt && Date.parse(hostProfile.gracePeriodEndsAt) > Date.now()
  );
  const hostingAccessActive =
    hostProfile?.status !== 'paused' && Boolean(activeSubscription || activePass || gracePeriodActive);
  const activePlanId: HostingPlan['id'] = activeSubscription?.planId || 'starter';
  const activeLeagueLink = db.leagueLinkSubscriptions?.find((entry) =>
    entry.leagueId === selectedLeagueId &&
    entry.status === 'active' &&
    (!entry.currentPeriodEnd || Date.parse(entry.currentPeriodEnd) > Date.now())
  );
  const activeLinkOnlySubscription = db.leagueLinkSubscriptions?.find((entry) =>
    entry.userId === auth.userId &&
    entry.status === 'active' &&
    (!entry.currentPeriodEnd || Date.parse(entry.currentPeriodEnd) > Date.now())
  );
  const linkOnlyAccessActive =
    !hostingAccessActive &&
    hostProfile?.status !== 'paused' &&
    Boolean(activeLinkOnlySubscription);
  const activePlan = db.hostingPlans.find((plan) => plan.id === activePlanId);
  const tierRegistrationFeePercent = Number.isFinite(Number(activePlan?.platformFeePercent))
    ? Number(activePlan?.platformFeePercent)
    : HOSTING_PLAN_TIER_DETAILS[activePlanId].platformFeePercent;
  const hostingFeatureEnabled = (featureId: string) => {
    const feature = db.hostingFeatures?.find((entry) => entry.id === featureId);
    if (hostingAccessActive && feature?.planIds.includes(activePlanId)) return true;
    if (hostProfile?.status === 'paused' || hostProfile?.deactivatedAt) return false;
    return Boolean(db.hostingFeatureSubscriptions?.some((subscription) =>
      subscription.userId === auth.userId &&
      subscription.leagueId === selectedLeagueId &&
      subscription.featureId === featureId &&
      subscription.status === 'active' &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
    ));
  };
  const linkLeagueIncluded = hostingFeatureEnabled('link-your-league');
  const availableLayouts = useMemo(
    () => HOSTING_LAYOUTS.filter((layout) => hostingFeatureEnabled(`layout-${layout.id}`)),
    [db.hostingFeatures, db.hostingFeatureSubscriptions, activePlanId, auth.userId, hostingAccessActive, selectedLeagueId]
  );
  const planTierDetails = {
    ...HOSTING_PLAN_TIER_DETAILS[activePlanId],
    maxEvents: activePlan?.maxEvents ?? HOSTING_PLAN_TIER_DETAILS[activePlanId].maxEvents,
    maxTeams: activePlan?.maxTeams ?? HOSTING_PLAN_TIER_DETAILS[activePlanId].maxTeams,
    maxPlayers: activePlan?.maxPlayers ?? HOSTING_PLAN_TIER_DETAILS[activePlanId].maxPlayers,
    uiLayouts: availableLayouts.length,
  };
  const hasCustomSlugFeature = hostingFeatureEnabled('custom-slug');
  const hasCustomizationFeature = hostingFeatureEnabled('customization');
  const activeLeague = hostedLeagues.find((league) => league.id === selectedLeagueId);
  const competitionStructure =
    activeLeague?.competitionStructure ??
    (activeLeague?.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');
  const leagueTeams = db.teams.filter((team) => team.leagueId === selectedLeagueId);
  const leaguePlayers = db.players.filter((player) => player.leagueId === selectedLeagueId);
  const leagueMatches = db.matches
    .filter((match) => match.leagueId === selectedLeagueId)
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate));
  const replacementTeam = leagueTeams.find((team) => team.id === selectedTeamId);
  const completedReplacementMatches = leagueMatches
    .filter(
      (match) =>
        match.status === 'Final' &&
        (match.stage === 'Regular' || match.stage === 'Group') &&
        (match.homeTeamId === replacementTeam?.id || match.awayTeamId === replacementTeam?.id)
    )
    .sort((left, right) => right.week - left.week);
  const inactiveReplacementPlayers = leaguePlayers.filter((player) => {
    if (player.teamId !== replacementTeam?.id) return false;
    const neverPlayedAfterWeekOne = player.gamesPlayed === 0 && completedReplacementMatches.length > 0;
    const missedLatestTwo = completedReplacementMatches.length >= 2 &&
      completedReplacementMatches.slice(0, 2).every(
        (match) => !db.rsvps.some((rsvp) => rsvp.matchId === match.id && rsvp.playerId === player.id)
      );
    return neverPlayedAfterWeekOne || missedLatestTwo;
  });
  const standings = useMemo(
    () => computeStandings(selectedLeagueId, db.teams, db.matches),
    [db.matches, db.teams, selectedLeagueId]
  );
  const selectedPlan = db.hostingPlans.find((plan) => plan.id === selectedPlanId && plan.active);
  const promoTargetPlan = selectedPlan?.promoTargetPlanId
    ? db.hostingPlans.find(
        (plan) => plan.id === selectedPlan.promoTargetPlanId && plan.active && plan.id !== selectedPlan.id
      )
    : undefined;
  const promoOfferAvailable = Boolean(
    selectedPlan &&
      planPrice(selectedPlan, 'promo', seasonTermMonths) &&
      promoTargetPlan &&
      (!selectedPlan.promoEndsAt || Date.parse(selectedPlan.promoEndsAt) > clockNow)
  );
  const capacityRows = [
    { label: 'Active events', count: activeHostedLeagues.length, limit: planTierDetails.maxEvents },
    { label: 'Teams', count: activeHostedTeams.length, limit: planTierDetails.maxTeams },
    { label: 'Registered players', count: activeHostedPlayers.length, limit: planTierDetails.maxPlayers },
  ];
  useEffect(() => {
    if (!hostedLeagues.some((league) => league.id === selectedLeagueId)) {
      setSelectedLeagueId(hostedLeagues[0]?.id || '');
    }
  }, [hostedLeagues, selectedLeagueId]);

  useEffect(() => {
    if (!setupComplete || !hostProfile) return;
    setPrimarySportDraft(hostProfile.primarySport || 'soccer');
    setDefaultModeDraft(hostProfile.defaultMode || 'league');
    setBrandNameDraft(hostProfile.brandName || '');
    setLogoUrlDraft(hostProfile.logoUrl || '');
    setCompetitionKind(savedFirstEventDraft.competitionKind || hostProfile.defaultMode || 'league');
    setCompetitionSport(savedFirstEventDraft.sport || hostProfile.primarySport || 'soccer');
    const organizerName =
      hostProfile.brandName ||
      hostProfile.schoolName ||
      hostProfile.businessName ||
      hostProfile.organizerHandle ||
      (auth.email || 'Organizer').split('@')[0];
    const eventMode = hostProfile.defaultMode || 'league';
    setCompetitionName((current) => current || `${organizerName} ${eventMode}`);
    setCompetitionCity((current) => current || hostProfile.city || 'Custom City');
    setVenueName((current) =>
      current || hostProfile.facilityName || hostProfile.businessName || hostProfile.city || 'Main Field'
    );
  }, [
    setupComplete,
    hostProfile?.primarySport,
    hostProfile?.defaultMode,
    hostProfile?.brandName,
    hostProfile?.logoUrl,
    hostProfile?.schoolName,
    hostProfile?.businessName,
    hostProfile?.organizerHandle,
    hostProfile?.city,
    hostProfile?.facilityName,
    auth.email,
    savedFirstEventDraft,
  ]);

  useEffect(() => {
    if (!auth.userId || hostedLeagues.length > 0) return;
    try {
      window.sessionStorage.setItem(
        `ball-out-first-event:${auth.userId}`,
        JSON.stringify({
          competitionName,
          competitionCity,
          venueName,
          sport: competitionSport,
          competitionKind,
        } satisfies FirstEventDraft)
      );
    } catch (error) {
      console.warn('Could not persist the first-event draft for checkout return.', error);
    }
  }, [
    auth.userId,
    hostedLeagues.length,
    competitionName,
    competitionCity,
    venueName,
    competitionSport,
    competitionKind,
  ]);

  useEffect(() => {
    if (!setupComplete || hostedLeagues.length > 0) return;
    const frame = window.requestAnimationFrame(() =>
      firstEventWizardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
    return () => window.cancelAnimationFrame(frame);
  }, [setupComplete, hostedLeagues.length]);

  useEffect(() => {
    if (setupComplete || !/^\d{6}$/.test(setupCodeDraft)) {
      setCodeAvailability('idle');
      return;
    }
    const controller = new AbortController();
    setCodeAvailability('checking');
    const timeout = window.setTimeout(() => {
      void (async () => {
        try {
          const token = await auth.getToken();
          if (!token) throw new Error('Your organizer session has expired. Sign in again.');
          const response = await fetch(
            `/api/hosting/setup/code-availability?code=${encodeURIComponent(setupCodeDraft)}`,
            {
              headers: { Authorization: `Bearer ${token}` },
              signal: controller.signal,
            }
          );
          const result = await response.json() as { available?: boolean; error?: string };
          if (!response.ok) throw new Error(result.error || 'Could not check host-code availability.');
          setCodeAvailability(result.available ? 'available' : 'taken');
        } catch (error) {
          if (!controller.signal.aborted) {
            setCodeAvailability('error');
            setFeedback(error instanceof Error ? error.message : 'Could not check host-code availability.');
          }
        }
      })();
    }, 300);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [setupComplete, setupCodeDraft, auth.getToken]);

  useEffect(() => {
    if (!activeLeague) return;
    setVisibilityDraft(activeLeague.visibility === 'private' ? 'private' : 'public');
    setPublicApplicationsDraft(Boolean(activeLeague.allowPublicFreeAgentApplications));
    setAllowCrossLeagueSubsDraft(Boolean(activeLeague.allowCrossLeagueSubs));
    setBlockPlayoffSubsDraft(activeLeague.blockSubRequestsDuringPlayoffs !== false);
    setThemeDraft(activeLeague.theme || {
      primary: activeLeague.primaryColor || '#10B981',
      secondary: '#059669',
      background: '#090D12',
      surface: '#111821',
      textAccent: '#34D399',
    });
    const savedLayout = activeLeague.layoutId || 'classic';
    setLayoutDraft(
      availableLayouts.some((layout) => layout.id === savedLayout)
        ? savedLayout
        : availableLayouts[0]?.id || 'classic'
    );
    setCustomSlugDraft(activeLeague.customSlug || '');
    setExternalRegistrationUrlDraft(activeLeague.externalRegistrationUrl || '');
    setSponsorNameDraft(activeLeague.sponsorName || '');
    setSponsorUrlDraft(activeLeague.sponsorUrl || '');
    setSponsorImageUrlDraft(activeLeague.sponsorImageUrl || '');
    setLeagueLogoUrlDraft(activeLeague.logoUrl || hostProfile?.logoUrl || '');
    setLeagueBannerUrlDraft(activeLeague.bannerUrl || '');
    setSelectedTeamId((current) =>
      leagueTeams.some((team) => team.id === current) ? current : leagueTeams[0]?.id || ''
    );
    setSelectedMatchId((current) =>
      leagueMatches.some((match) => match.id === current) ? current : leagueMatches[0]?.id || ''
    );
  }, [activeLeague, availableLayouts, leagueMatches, leagueTeams]);

  const makeRequest = async (path: string, body: Record<string, unknown>, method = 'POST') => {
    const token = await auth.getToken();
    if (!token) throw new Error('Your organizer session has expired. Sign in again.');
    const result = await postJson(path, token, body, method);
    const nextDb = databaseFromResult(result);
    if (nextDb) onDatabaseUpdate(nextDb);
    return result;
  };

  const handleConnectStripe = async () => {
    setBusyAction('stripe-connect');
    setFeedback('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your organizer session has expired. Sign in again.');
      const response = await fetch('/api/hosting/stripe-connect/authorize', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json() as ApiResult;
      if (!response.ok) throw new Error(result.error || 'Could not connect Stripe.');
      if (!result.authorizeUrl) throw new Error('Stripe did not return a connection URL.');
      window.location.assign(result.authorizeUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not connect Stripe.');
      setBusyAction('');
    }
  };

  const handlePlatformFeeAddonCheckout = async () => {
    setBusyAction('platform-fee-addon');
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/platform-fee-addon/checkout', {});
      if (result.alreadyActive) {
        setFeedback(result.message || 'Your no-percentage-fee add-on is already active.');
        return;
      }
      if (!result.checkoutUrl) throw new Error('Stripe did not return an add-on checkout link.');
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not open add-on checkout.');
    } finally {
      setBusyAction('');
    }
  };

  const handleCancelPlatformFeeAddon = async () => {
    setBusyAction('platform-fee-addon-cancel');
    setFeedback('');
    try {
      await makeRequest('/api/hosting/platform-fee-addon/cancel', {});
      setFeedback('The no-percentage-fee add-on will remain active through the paid period, then end.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not schedule add-on cancellation.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (codeAvailability !== 'available') {
      setFeedback('Choose a six-digit code that is available before saving setup.');
      return;
    }
    setBusyAction('setup');
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/setup', {
        setupCode: setupCodeDraft,
        adminName: adminNameDraft,
        leagueName: leagueNameDraft,
        organizationType: organizationTypeDraft,
        primarySport: primarySportDraft,
        defaultMode: defaultModeDraft,
        schoolName: schoolNameDraft,
        districtName: districtNameDraft,
        businessName: businessNameDraft,
        facilityName: facilityNameDraft,
        taxHstNumber: taxHstNumberDraft,
        organizerHandle: organizerHandleDraft,
        city: cityDraft,
      });
      if (!result.profile?.setupCompletedAt) throw new Error('Host setup was not confirmed by the server.');
      setCompetitionKind(result.profile.defaultMode || 'league');
      setFeedback('One-time host setup saved. Your code and organization type are now locked.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save host setup.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSavePreferences = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusyAction('preferences');
    setFeedback('');
    try {
      await makeRequest('/api/hosting/setup', {
        primarySport: primarySportDraft,
        defaultMode: defaultModeDraft,
        brandName: brandNameDraft,
        logoUrl: logoUrlDraft,
      }, 'PATCH');
      setFeedback('Host preferences and display branding saved.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save host preferences.');
    } finally {
      setBusyAction('');
    }
  };

  const handleCopyInviteKit = async () => {
    if (!hostProfile?.setupCode) return;
    const hostName =
      hostProfile.brandName ||
      hostProfile.schoolName ||
      hostProfile.businessName ||
      hostProfile.organizerHandle ||
      'our sports program';
    const inviteText = `Join ${hostName} on Ball Out Soccer. Find our events at ${window.location.origin} and use host code ${hostProfile.setupCode}.`;
    try {
      await navigator.clipboard.writeText(inviteText);
      setFeedback('Invite message copied. Share it with your teams.');
    } catch {
      setFeedback('Could not copy the invite message. Select and copy the displayed text instead.');
    }
  };

  const handleCheckout = async () => {
    if (!hostingSafetyAcknowledged) {
      setFeedback('Confirm the safe-play notice before opening checkout.');
      return;
    }
    if (!selectedPlan) {
      setFeedback('No active hosting plan is available. Contact the platform owner.');
      return;
    }
    if (billingCycle === 'promo' && !promoOfferAvailable) {
      setFeedback('This plan does not have an active Super Admin promo unlock configured.');
      return;
    }
    if (planPrice(selectedPlan, billingCycle, seasonTermMonths) === null) {
      setFeedback('The platform owner has not configured a price for this billing option yet.');
      return;
    }
    setBusyAction('checkout');
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/checkout', {
        planId: selectedPlan.id,
        billingCycle,
        ...(billingCycle === 'season' ? { billingTermMonths: seasonTermMonths } : {}),
        safetyAcknowledged: hostingSafetyAcknowledged,
        promoCode: billingCycle === 'monthly' ? hostingPromoCode.trim() : '',
      });
      if (result.alreadyActive) {
        setFeedback(result.message || 'You already have an active hosting plan.');
        setBusyAction('');
        return;
      }
      if (!result.checkoutUrl) throw new Error('Stripe did not return a checkout link.');
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not start hosting checkout.');
      setBusyAction('');
    }
  };

  const handleCreateCompetition = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!hostingFeatureEnabled('events')) {
      setFeedback('Event creation is not included in your hosting plan. Choose another plan to unlock it.');
      return;
    }
    if (!hostingAccessActive) {
      if (hostProfile?.status === 'paused') {
        setFeedback('Hosting access is paused by the platform owner. Contact them to restore access.');
        return;
      }
      setFeedback('Your first event is ready to set up. Choose a hosting plan below to activate event creation.');
      hostingPlansRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const eventLimit = planTierDetails.maxEvents;
    if (
      eventLimit !== null &&
      activeHostedLeagues.length < eventLimit &&
      activeHostedLeagues.length + 1 >= Math.ceil(eventLimit * 0.8) &&
      !window.confirm(
        `This event will bring you to ${activeHostedLeagues.length + 1} of ${eventLimit} active events on your ${activePlan?.name || planTierDetails.displayName} plan. Continue?`
      )
    ) {
      return;
    }
    setBusyAction('create-league');
    setFeedback('');
    try {
      const tournament = competitionKind !== 'league';
      const result = await makeRequest('/api/leagues', {
        name: competitionName.trim(),
        city: competitionCity.trim(),
        venueName: venueName.trim(),
        ...(hasCustomizationFeature && hostProfile?.logoUrl ? { logoUrl: hostProfile.logoUrl } : {}),
        ...(availableLayouts[0] ? { layoutId: availableLayouts[0].id } : {}),
        hostEmail: auth.email,
        managedByBallOut: false,
        visibility: 'public',
        leagueType: tournament ? 'Tournament' : 'League',
        allowOnCallRegistration,
        sport: competitionSport,
        tournamentEventFormat:
          competitionKind === 'pickup'
            ? `pickup-${competitionSport}` as League['tournamentEventFormat']
            : competitionKind === 'tournament'
              ? 'two-team-event'
              : 'standard',
        status: 'OPEN',
        maxTeams: competitionKind === 'pickup' ? 2 : 10,
        maxPlayers: competitionKind === 'pickup' ? 14 : undefined,
      });
      const createdDb = databaseFromResult(result);
      const createdLeague = createdDb?.leagues.find(
        (league) => league.ownerUserId === auth.userId && league.name === competitionName.trim()
      );
      if (!createdLeague) throw new Error('Competition was created, but its workspace could not be loaded.');
      setSelectedLeagueId(createdLeague.id);
      setCompetitionName('');
      window.sessionStorage.removeItem(`ball-out-first-event:${auth.userId}`);
      setFeedback('Competition created in your organizer workspace.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not create this competition.');
    } finally {
      setBusyAction('');
    }
  };

  const handleUploadLeagueImage = async (kind: 'logo' | 'banner', file: File) => {
    setBusyAction(`upload-${kind}`);
    setFeedback('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your organizer session has expired. Sign in again.');
      const response = await fetch('/api/hosting/league-images', {
        method: 'POST',
        headers: {
          'Content-Type': file.type,
          Authorization: `Bearer ${token}`,
        },
        body: file,
      });
      const result = await response.json() as { imageUrl?: string; error?: string };
      if (!response.ok || !result.imageUrl) throw new Error(result.error || 'Could not upload the image.');
      if (kind === 'logo') setLeagueLogoUrlDraft(result.imageUrl);
      else setLeagueBannerUrlDraft(result.imageUrl);
      setFeedback(`${kind === 'logo' ? 'Crest/logo' : 'Banner'} uploaded. Save competition settings to apply it.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not upload the image.');
    } finally {
      setBusyAction('');
    }
  };

  const handleCreatePrivateInviteCode = async () => {
    if (!activeLeague) return;
    setBusyAction('private-invite');
    setFeedback('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your organizer session has expired. Sign in again.');
      const response = await fetch(`/api/leagues/${activeLeague.id}/invite-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: '{}',
      });
      const result = await response.json() as { code?: string; error?: string; db?: LeagueDatabase };
      if (!response.ok || !result.code) throw new Error(result.error || 'Could not create the private invite code.');
      if (result.db) onDatabaseUpdate(result.db);
      setVisibilityDraft('private');
      setFeedback(`Private invite code created: ${result.code}`);
      await navigator.clipboard?.writeText(result.code);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not create the private invite code.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveLeagueSettings = async () => {
    if (!activeLeague) return;
    setBusyAction('save-settings');
    setFeedback('');
    try {
      await makeRequest(`/api/leagues/${activeLeague.id}`, {
        visibility: visibilityDraft,
        allowPublicFreeAgentApplications:
          visibilityDraft === 'private' && publicApplicationsDraft,
        allowCrossLeagueSubs: allowCrossLeagueSubsDraft,
        blockSubRequestsDuringPlayoffs: blockPlayoffSubsDraft,
        primaryColor: themeDraft.primary,
        theme: themeDraft,
        layoutId: availableLayouts.some((layout) => layout.id === layoutDraft)
          ? layoutDraft
          : undefined,
        customSlug: customSlugDraft.trim().toLowerCase(),
        externalRegistrationUrl: externalRegistrationUrlDraft.trim(),
        sponsorName: sponsorNameDraft.trim(),
        sponsorUrl: sponsorUrlDraft.trim(),
        sponsorImageUrl: sponsorImageUrlDraft.trim(),
        logoUrl: leagueLogoUrlDraft.trim(),
        bannerUrl: leagueBannerUrlDraft.trim(),
      }, 'PATCH');
      setFeedback('Competition settings, theme, layout, registration website, and sponsor details saved.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save competition settings.');
    } finally {
      setBusyAction('');
    }
  };

  const handleLeagueLinkCheckout = async () => {
    if (!activeLeague) return;
    setBusyAction('league-link-checkout');
    setFeedback('');
    try {
      await makeRequest(`/api/leagues/${activeLeague.id}`, {
        externalRegistrationUrl: externalRegistrationUrlDraft.trim(),
      }, 'PATCH');
      const result = await makeRequest('/api/hosting/league-links/checkout', {
        leagueId: activeLeague.id,
      });
      if (!result.checkoutUrl) throw new Error('Stripe did not return a Link Your League checkout URL.');
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not start Link Your League checkout.');
      setBusyAction('');
    }
  };

  const handleStandaloneLinkCheckout = async (leagueId?: string) => {
    setBusyAction('standalone-link-checkout');
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/league-links/checkout', {
        ...(leagueId ? { leagueId } : {}),
      });
      if (result.alreadyActive) {
        setFeedback(result.message || 'Link Your League is already included with your plan.');
        setBusyAction('');
        return;
      }
      if (!result.checkoutUrl) throw new Error('Stripe did not return a Link Your League checkout URL.');
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not start Link Your League checkout.');
      setBusyAction('');
    }
  };

  const handleFeaturePerkCheckout = async (featureId: string) => {
    if (!activeLeague) return;
    setBusyAction(`feature-perk-${featureId}`);
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/features/checkout', {
        featureId,
        leagueId: activeLeague.id,
      });
      if (result.alreadyActive) {
        setFeedback(result.message || 'This perk is already active for your league.');
        setBusyAction('');
        return;
      }
      if (!result.checkoutUrl) throw new Error('Stripe did not return a perk checkout URL.');
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not start perk checkout.');
      setBusyAction('');
    }
  };

  const handleScheduleStarterDowngrade = async () => {
    if (!window.confirm('Keep your current plan through the paid term, then switch to Starter at the renewal date?')) {
      return;
    }
    setBusyAction('schedule-downgrade');
    setFeedback('');
    try {
      await makeRequest('/api/hosting/downgrade-to-starter', {});
      setFeedback('Starter is scheduled to begin at the end of your current paid term.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not schedule the Starter downgrade.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRequestAddonQuote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeLeague) return;
    setBusyAction('addon-quote');
    setFeedback('');
    try {
      const requestLabels: Record<string, string> = {
        'sponsor-slot': 'Sponsor placement quote',
        'gear-bundle': 'Sport-specific gear bundle quote',
        'organizer-gear': 'Annual organizer gear pack fulfillment',
        'league-starter-pack': 'Annual league starter pack fulfillment',
      };
      const subject = requestLabels[addonRequestDraft] || 'Host add-on inquiry';
      await makeRequest('/api/support/tickets', {
        leagueId: activeLeague.id,
        category: 'other',
        subject,
        text: `Host add-on request for ${activeLeague.name}: ${subject}. Please follow up with the available options and any applicable pricing.`,
        escalateToPlatform: true,
      });
      setFeedback('Request sent to platform support. You can follow its status in your host support inbox.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not send this request.');
    } finally {
      setBusyAction('');
    }
  };

  const handleCreateTeam = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeLeague) return;
    setBusyAction('create-team');
    setFeedback('');
    try {
      await makeRequest('/api/admin/teams', {
        leagueId: activeLeague.id,
        teamName: teamName.trim(),
        captainName: captainName.trim(),
        captainEmail: captainEmail.trim(),
        gender: playerGender,
        position: playerPosition,
      });
      setTeamName('');
      setCaptainName('');
      setCaptainEmail('');
      setFeedback('Team and captain registration added.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not create this team.');
    } finally {
      setBusyAction('');
    }
  };

  const handleAddPlayer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeLeague || !selectedTeamId) return;
    setBusyAction('add-player');
    setFeedback('');
    try {
      await makeRequest('/api/admin/rosters', {
        leagueId: activeLeague.id,
        teamId: selectedTeamId,
        name: playerName.trim(),
        email: playerEmail.trim(),
        gender: playerGender,
        position: playerPosition,
      });
      setPlayerName('');
      setPlayerEmail('');
      setFeedback('Player added to the selected league roster.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not add this player.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSubmitScore = async (event: React.FormEvent) => {
    event.preventDefault();
    const match = leagueMatches.find((entry) => entry.id === selectedMatchId);
    if (!match) return;
    setBusyAction('score');
    setFeedback('');
    try {
      await makeRequest(`/api/matches/${match.id}/submit-result`, {
        homeScore: scoreDraft.home,
        awayScore: scoreDraft.away,
        events: [],
        loanAppearancePlayerIds: [],
      });
      setFeedback('Final score saved. Standings have been recalculated.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save this match result.');
    } finally {
      setBusyAction('');
    }
  };

  const handleGenerateSchedule = async () => {
    if (!activeLeague) return;
    setBusyAction('schedule');
    setFeedback('');
    try {
      await makeRequest(`/api/leagues/${activeLeague.id}/generate-schedule`, {});
      setFeedback('Next week of fixtures generated and assigned to available fields.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not generate fixtures.');
    } finally {
      setBusyAction('');
    }
  };

  const handleGenerateKnockout = async () => {
    if (!activeLeague) return;
    setBusyAction('knockout');
    setFeedback('');
    try {
      await makeRequest(`/api/leagues/${activeLeague.id}/generate-knockout`, {});
      setFeedback('Knockout bracket generated.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not generate the knockout bracket.');
    } finally {
      setBusyAction('');
    }
  };

  const handleOpenReplacementSpot = async (event: React.FormEvent) => {
    event.preventDefault();
    const target = inactiveReplacementPlayers.find((player) => player.id === replacementPlayerId);
    if (!activeLeague || !replacementTeam || !target) {
      setFeedback('Choose an eligible inactive player to replace.');
      return;
    }
    setBusyAction('replacement');
    setFeedback('');
    try {
      await makeRequest(`/api/teams/${replacementTeam.id}/roster-openings`, {
        playersNeeded: 1,
        feeHandling: replacementFeeHandling,
        fee: replacementFeeHandling === 'free' ? 0 : Number(replacementFee),
        position: target.position,
        gender: target.gender === 'Female' ? 'Female' : 'Male',
        replacementPlayerId: target.id,
      });
      setReplacementPlayerId('');
      setReplacementFee('');
      setFeedback(`Replacement spot for ${target.name} is now open on the free-agent board.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not open this replacement spot.');
    } finally {
      setBusyAction('');
    }
  };

  const formatPrice = (price: number | null) =>
    price === null ? 'Not configured' : `$${price.toFixed(2)} CAD`;
  const capacityDisplay = (count: number, limit: number | null) =>
    `${count} / ${limit === null ? 'Unlimited' : limit}`;

  if (linkOnlyAccessActive) {
    return (
      <LinkLeagueWorkspace
        db={db}
        subscription={activeLinkOnlySubscription}
        onDatabaseUpdate={onDatabaseUpdate}
        onSignOut={onSignOut}
        onBrowseLeagues={onBrowseLeagues}
      />
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-7 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Organizer portal</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-4xl">Admin Hosting</h1>
          <p className="mt-2 text-sm text-slate-400">{auth.email}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/5"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </header>

      <section className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-5 sm:p-7">
        <div className="flex items-start gap-4">
          <ShieldCheck className="mt-1 h-6 w-6 shrink-0 text-emerald-300" />
          <div>
            <h2 className="font-display text-xl font-bold text-white">Organizer workspace</h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
              Your host account manages only competitions assigned to it. The platform owner&apos;s Super Admin
              controls, platform-wide settings, and other hosts&apos; data are separate.
            </p>
            <p className="mt-2 text-sm font-semibold text-emerald-200">
              {hostProfile?.status === 'paused'
                ? 'Hosting access is paused by the platform owner.'
                : hostingAccessActive
                  ? 'Hosting access is active.'
                  : 'Choose a plan to activate competition management.'}
            </p>
          </div>
        </div>
      </section>

      {queuedPromoSubscription && (
        <section className="rounded-2xl border border-violet-300/30 bg-violet-300/5 p-5">
          <h2 className="font-display text-lg font-bold text-white">Your promo plan is queued</h2>
          <p className="mt-1 text-sm text-slate-300">
            {db.hostingPlans.find((plan) => plan.id === queuedPromoSubscription.planId)?.name || 'Your promo plan'} starts
            {' '}{new Date(queuedPromoSubscription.startsAt || '').toLocaleDateString()} after your current plan ends
            {queuedPromoSubscription.expiresAt
              ? ` and includes access through ${new Date(queuedPromoSubscription.expiresAt).toLocaleDateString()}.`
              : '.'}
          </p>
        </section>
      )}

      {setupComplete && hostingFeatureEnabled('overview') && (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-white">{activePlan?.name || planTierDetails.displayName} capacity</h2>
            <span className="text-xs text-slate-400">Warnings begin at 80% of a configured limit; completed events are excluded.</span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {capacityRows.map(({ label, count, limit }) => {
              const atLimit = limit !== null && count >= limit;
              const approaching = limit !== null && !atLimit && count / limit >= 0.8;
              return (
                <div
                  key={label}
                  role={atLimit || approaching ? 'status' : undefined}
                  className={`rounded-xl border p-3 ${
                    atLimit
                      ? 'border-rose-400/40 bg-rose-400/10'
                      : approaching
                        ? 'border-amber-300/40 bg-amber-300/10'
                        : 'border-white/10 bg-[#090D12]'
                  }`}
                >
                  <span className="block text-xs text-slate-300">{label}</span>
                  <strong className="mt-1 block text-lg text-white">{capacityDisplay(count, limit)}</strong>
                  {atLimit && <p className="mt-1 text-xs font-semibold text-rose-200">Capacity reached. Increase your plan limit before adding more.</p>}
                  {approaching && <p className="mt-1 text-xs font-semibold text-amber-100">You are approaching this plan limit.</p>}
                </div>
              );
            })}
            <div className="rounded-xl border border-white/10 bg-[#090D12] p-3">
              <span className="block text-xs text-slate-300">UI layouts unlocked</span>
              <strong className="mt-1 block text-lg text-white">{planTierDetails.uiLayouts} of 10</strong>
              {planTierDetails.uiLayouts < 10 && <p className="mt-1 text-xs text-amber-200">Upgrade for more layouts and Enterprise features.</p>}
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090D12] p-3">
              <span className="block text-xs text-slate-300">Billing renewal</span>
              <strong className="mt-1 block text-sm text-white">
                {(activeSubscription?.currentPeriodEnd || activeSubscription?.expiresAt)
                  ? new Date(activeSubscription.currentPeriodEnd || activeSubscription.expiresAt || '').toLocaleDateString()
                  : activePass || gracePeriodActive
                    ? 'Complimentary access'
                    : 'Plan required'}
              </strong>
              {activeSubscription && (
                <p className="mt-1 text-xs text-slate-400">
                  {activeSubscription.billingCycle === 'promo'
                    ? `Promo · paid ${activeSubscription.promoPurchaseTermMonths || 4} months, access ${activeSubscription.billingTermMonths || 4} months`
                    : activeSubscription.billingCycle === 'season'
                      ? `Season access · ${activeSubscription.billingTermMonths || 4} months`
                      : activeSubscription.billingTermMonths
                        ? `Renews every ${activeSubscription.billingTermMonths} months`
                        : `${activeSubscription.billingCycle === 'event' ? 'Legacy event' : activeSubscription.billingCycle} billing`}
                  {activeSubscription.cancelAtPeriodEnd ? ' · scheduled to end at renewal' : ''}
                </p>
              )}
            </div>
          </div>
          {(planTierDetails.maxEvents !== null && activeHostedLeagues.length >= planTierDetails.maxEvents) ||
            planTierDetails.uiLayouts < 10 ||
            activePlanId !== 'club' ? (
            <button
              type="button"
              onClick={() => {
                setSelectedPlanId(activePlanId === 'starter' ? 'league' : 'club');
                hostingPlansRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-200"
            >
              Upgrade for more events, layouts, custom slugs, or Enterprise features
            </button>
          ) : null}
        </section>
      )}

      {setupComplete && activeHostedLeagues.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Roster & payment status</h2>
              <p className="mt-1 text-xs text-slate-400">Free agent, full team, split payment, and on-call entries.</p>
            </div>
            <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300">
              {activeHostedPlayers.length} active entries
            </span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="pb-2">Player / partner</th>
                  <th className="pb-2">Competition</th>
                  <th className="pb-2">Entry type</th>
                  <th className="pb-2">Registration</th>
                  <th className="pb-2">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {activeHostedPlayers.map((player) => {
                  const team = db.teams.find((entry) => entry.id === player.teamId);
                  const league = db.leagues.find((entry) => entry.id === player.leagueId);
                  const entryType = player.onCallPartner
                    ? 'On-Call'
                    : team?.paymentMode === 'split'
                      ? 'Split Payment'
                      : team?.id
                        ? 'Full Team'
                        : 'Free Agent';
                  const paymentAmount = player.registrationPaidAmount || 0;
                  return (
                    <tr key={player.id}>
                      <td className="py-3 pr-3 font-semibold text-white">
                        {player.name}
                        {player.onCallPartner && <span className="block font-normal text-slate-400">Partner: {player.onCallPartner.partnerName}</span>}
                      </td>
                      <td className="py-3 pr-3 text-slate-300">{league?.name || '—'}</td>
                      <td className="py-3 pr-3">
                        <span className="rounded-full border border-white/10 px-2 py-1 text-slate-200">{entryType}</span>
                      </td>
                      <td className="py-3 pr-3 text-slate-300">{player.registrationStatus || 'Pending Payment'}</td>
                      <td className="py-3 pr-3">
                        <span className={player.registrationStatus === 'Complete' ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-200'}>
                          {player.registrationStatus === 'Complete' ? 'Paid' : `Pending · $${paymentAmount} paid`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {activeHostedPlayers.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-400">No active roster entries yet.</p>
            )}
          </div>
        </section>
      )}

      {!hostingAccessActive ? (
        <section ref={hostingPlansRef} className="rounded-2xl border border-amber-400/30 bg-amber-400/5 p-5 sm:p-6">
          <h2 className="font-display text-2xl font-bold text-white">Choose a hosting plan to get started</h2>
          <p className="mt-2 text-sm text-slate-300">
            Complete secure checkout or redeem an active Super-Admin pass/promo. Your one-time host setup unlocks after access is confirmed.
          </p>
          <button
            type="button"
            onClick={() => hostingPlansRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            className="mt-4 min-h-11 rounded-lg bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950"
          >
            Continue to secure checkout
          </button>
        </section>
      ) : !setupComplete ? (
        <form onSubmit={handleSaveSetup} className="space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">One-time host setup</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              Set your unique host code, organization details, and defaults. Your organization type and code lock after saving.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-slate-400">Admin name
              <input required maxLength={100} value={adminNameDraft} onChange={(event) => setAdminNameDraft(event.target.value)} placeholder="Your account administrator name" className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">League name
              <input required maxLength={100} value={leagueNameDraft} onChange={(event) => setLeagueNameDraft(event.target.value)} placeholder="Official league or organization name" className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">Organization type
              <select value={organizationTypeDraft} onChange={(event) => setOrganizationTypeDraft(event.target.value as HostOrganizationType)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="school">School / district</option>
                <option value="business">Business / facility</option>
                <option value="personal">Personal organizer</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Unique six-digit host code
              <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={setupCodeDraft} onChange={(event) => setSetupCodeDraft(event.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 font-mono text-lg tracking-[0.3em] text-white" />
              <span className={`mt-1 block ${codeAvailability === 'available' ? 'text-emerald-300' : codeAvailability === 'taken' || codeAvailability === 'error' ? 'text-rose-300' : 'text-slate-500'}`}>
                {codeAvailability === 'checking' ? 'Checking availability…' : codeAvailability === 'available' ? 'Available' : codeAvailability === 'taken' ? 'Already in use' : codeAvailability === 'error' ? 'Could not verify availability' : 'Enter six digits'}
              </span>
            </label>
            <label className="text-xs text-slate-400">Primary sport
              <select value={primarySportDraft} onChange={(event) => setPrimarySportDraft(event.target.value as HostSport)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="soccer">Soccer</option>
                <option value="basketball">Basketball</option>
                <option value="volleyball">Volleyball</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Default event format
              <select value={defaultModeDraft} onChange={(event) => setDefaultModeDraft(event.target.value as HostDefaultMode)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="league">League</option>
                <option value="tournament">Tournament</option>
                <option value="pickup">Pickup run</option>
              </select>
            </label>
            {organizationTypeDraft === 'school' && (
              <>
                <label className="text-xs text-slate-400">School name
                  <input required maxLength={120} value={schoolNameDraft} onChange={(event) => setSchoolNameDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                </label>
                <label className="text-xs text-slate-400">School district (optional)
                  <input maxLength={120} value={districtNameDraft} onChange={(event) => setDistrictNameDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                </label>
              </>
            )}
            {organizationTypeDraft === 'business' && (
              <>
                <label className="text-xs text-slate-400">Business name
                  <input required maxLength={120} value={businessNameDraft} onChange={(event) => setBusinessNameDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                </label>
                <label className="text-xs text-slate-400">Facility name (optional)
                  <input maxLength={120} value={facilityNameDraft} onChange={(event) => setFacilityNameDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                </label>
                <label className="text-xs text-slate-400">Tax / HST number (optional)
                  <input maxLength={80} value={taxHstNumberDraft} onChange={(event) => setTaxHstNumberDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                </label>
              </>
            )}
            {organizationTypeDraft === 'personal' && (
              <label className="text-xs text-slate-400">Organizer handle
                <input required maxLength={80} value={organizerHandleDraft} onChange={(event) => setOrganizerHandleDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
              </label>
            )}
            <label className="text-xs text-slate-400">City
              <input required={organizationTypeDraft === 'personal'} maxLength={100} value={cityDraft} onChange={(event) => setCityDraft(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
          </div>
          <button type="submit" disabled={busyAction === 'setup' || codeAvailability !== 'available'} className="min-h-11 rounded-lg bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
            {busyAction === 'setup' ? 'Saving setup…' : 'Save one-time setup'}
          </button>
        </form>
      ) : hostProfile ? (
        <>
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Host identity &amp; invite kit</h2>
                <p className="mt-1 text-sm text-slate-400">Your setup code and organization type are locked. Ask the platform owner to reset your code.</p>
              </div>
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-3 text-center">
                <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-200">Host code</span>
                <strong className="mt-1 block font-mono text-3xl tracking-[0.28em] text-white">{hostProfile.setupCode}</strong>
              </div>
            </div>
            <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <p className="text-slate-300"><span className="text-slate-500">Admin name:</span> {hostProfile.adminName}</p>
              <p className="text-slate-300"><span className="text-slate-500">League name:</span> {hostProfile.leagueName}</p>
              <p className="text-slate-300"><span className="text-slate-500">Locked organization type:</span> {hostProfile.organizationType}</p>
              <p className="text-slate-300"><span className="text-slate-500">Verification:</span> {hostProfile.schoolName || hostProfile.businessName || hostProfile.organizerHandle}</p>
              <p className="text-slate-300"><span className="text-slate-500">Sport:</span> {hostProfile.primarySport}</p>
              <p className="text-slate-300"><span className="text-slate-500">Default format:</span> {hostProfile.defaultMode}</p>
            </div>
            <p className="mt-4 rounded-lg border border-white/10 bg-[#090D12] p-3 text-sm leading-relaxed text-slate-300">
              {`Join ${hostProfile.brandName || hostProfile.schoolName || hostProfile.businessName || hostProfile.organizerHandle || 'our sports program'} on Ball Out Soccer. Find our events at ${window.location.origin} and use host code ${hostProfile.setupCode}.`}
            </p>
            <button type="button" onClick={() => void handleCopyInviteKit()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5">
              <Copy className="h-4 w-4" /> Copy invite message
            </button>
          </section>
          <form onSubmit={handleSavePreferences} className="grid gap-3 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:grid-cols-2 sm:p-6">
            <div className="sm:col-span-2">
              <h2 className="font-display text-xl font-bold text-white">Editable host preferences</h2>
              <p className="mt-1 text-sm text-slate-400">Update your default sport, event format, and display branding whenever needed.</p>
            </div>
            <label className="text-xs text-slate-400">Primary sport
              <select value={primarySportDraft} onChange={(event) => setPrimarySportDraft(event.target.value as HostSport)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="soccer">Soccer</option><option value="basketball">Basketball</option><option value="volleyball">Volleyball</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Default event format
              <select value={defaultModeDraft} onChange={(event) => setDefaultModeDraft(event.target.value as HostDefaultMode)} className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="league">League</option><option value="tournament">Tournament</option><option value="pickup">Pickup run</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Display name
              <input maxLength={100} value={brandNameDraft} onChange={(event) => setBrandNameDraft(event.target.value)} placeholder="Optional organizer name" className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">Logo URL
              <input maxLength={2048} type="url" value={logoUrlDraft} onChange={(event) => setLogoUrlDraft(event.target.value)} placeholder="https://" className="mt-1.5 min-h-11 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
            <button type="submit" disabled={busyAction === 'preferences'} className="min-h-11 justify-self-start rounded-lg bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
              {busyAction === 'preferences' ? 'Saving…' : 'Save preferences'}
            </button>
          </form>
        </>
      ) : null}

      {setupComplete && hostProfile && (
        <details className="rounded-xl border border-white/10 bg-[#111821] p-4">
          <summary className="cursor-pointer list-none text-sm font-semibold text-white">
            Billing, passes &amp; discounts
            <span className="ml-2 text-xs font-normal text-slate-400">
              {activeSubscription
                ? `${db.hostingPlans.find((plan) => plan.id === activeSubscription.planId)?.name || 'Hosting plan'} active`
                : activePass || gracePeriodActive
                  ? 'Complimentary access active'
                  : 'View billing details'}
            </span>
          </summary>
          <div className="mt-4 space-y-3 border-t border-white/10 pt-3 text-xs text-slate-300">
            {activeSubscription && (
              <p>
                {db.hostingPlans.find((plan) => plan.id === activeSubscription.planId)?.name || 'Hosting plan'}
                {' · '}{activeSubscription.billingCycle === 'promo'
                  ? `Promo: paid ${activeSubscription.promoPurchaseTermMonths || 4} months, access ${activeSubscription.billingTermMonths || 4} months`
                  : activeSubscription.billingCycle === 'season'
                    ? `${activeSubscription.billingTermMonths || 4}-month season`
                    : activeSubscription.billingTermMonths
                      ? `every ${activeSubscription.billingTermMonths} months`
                      : activeSubscription.billingCycle}
                {(activeSubscription.currentPeriodEnd || activeSubscription.expiresAt) &&
                  ` · ${activeSubscription.billingCycle === 'monthly' ? 'Next renewal' : 'Access through'} ${new Date(activeSubscription.currentPeriodEnd || activeSubscription.expiresAt || '').toLocaleDateString()}`}
              </p>
            )}
            {activeSubscription?.scheduledPlanId === 'starter' && activeSubscription.scheduledPlanAt ? (
              <p className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-amber-100">
                Starter is scheduled for {new Date(activeSubscription.scheduledPlanAt).toLocaleDateString()}.
                Your current plan stays active until then.
              </p>
            ) : activeSubscription?.billingCycle === 'monthly' && activeSubscription.planId !== 'starter' ? (
              <button
                type="button"
                disabled={busyAction === 'schedule-downgrade'}
                onClick={() => void handleScheduleStarterDowngrade()}
                className="min-h-10 rounded-lg border border-amber-300/30 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-50"
              >
                {busyAction === 'schedule-downgrade' ? 'Scheduling…' : 'Switch to Starter at renewal'}
              </button>
            ) : null}
            {gracePeriodActive && hostProfile.gracePeriodEndsAt && (
              <p>Owner-granted grace access through {new Date(hostProfile.gracePeriodEndsAt).toLocaleDateString()}.</p>
            )}
            {db.hostPerks
              .filter((perk) => perk.userId === auth.userId && !perk.revokedAt &&
                (!perk.expiresAt || Date.parse(perk.expiresAt) > Date.now()))
              .map((perk) => (
                <p key={perk.id}>
                  {perk.type === 'tier-pass'
                    ? `${perk.monthsGranted}-month complimentary tier pass${perk.startsAt && Date.parse(perk.startsAt) > Date.now() ? ` starts ${new Date(perk.startsAt).toLocaleDateString()}` : perk.expiresAt ? ` through ${new Date(perk.expiresAt).toLocaleDateString()}` : ''}.`
                    : `${perk.discountPercent}% monthly discount for ${perk.monthsGranted} months${perk.startsAt ? `, applied through ${new Date(perk.expiresAt || '').toLocaleDateString()}` : ', applied automatically at your next eligible monthly checkout'}.`}
                </p>
              ))}
            <section className="space-y-3 rounded-lg border border-white/10 bg-[#090D12] p-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Registration payment routing</h3>
                <p className="mt-1">
                  Player registration payments are routed to your connected Stripe account. Your plan&apos;s percentage is collected automatically unless the monthly waiver add-on is active.
                </p>
                <p className="mt-1 text-slate-400">
                  Stripe processing fees are paid by the platform and are separate from the plan percentage.
                </p>
                <p className="mt-1 font-semibold text-white">
                  Current platform percentage: {platformFeeAddonActive ? '0% (waived)' : `${tierRegistrationFeePercent}%`}
                </p>
              </div>
              <p className={hostProfile.stripeAccountId ? 'text-emerald-200' : 'text-amber-200'}>
                {!hostProfile.stripeAccountId
                  ? 'Stripe account not connected.'
                  : hostProfile.stripeAccountChargesEnabled && hostProfile.stripeAccountPayoutsEnabled
                    ? 'Stripe account connected and ready for payments and payouts.'
                    : 'Stripe connected; complete account verification to enable payments and payouts.'}
              </p>
              <button
                type="button"
                disabled={busyAction === 'stripe-connect'}
                onClick={() => void handleConnectStripe()}
                className="min-h-10 rounded-lg border border-indigo-300/30 px-3 py-2 text-xs font-semibold text-indigo-100 disabled:opacity-50"
              >
                {busyAction === 'stripe-connect'
                  ? 'Opening Stripe…'
                  : hostProfile.stripeAccountId
                    ? 'Review Stripe account'
                    : 'Connect Stripe Standard'}
              </button>
              {platformFeeAddonActive ? (
                <div className="rounded-lg border border-emerald-300/20 bg-emerald-300/5 p-3">
                  <p className="font-semibold text-emerald-100">
                    No percentage fee active
                    {platformFeeAddonSubscription?.currentPeriodEnd &&
                      ` through ${new Date(platformFeeAddonSubscription.currentPeriodEnd).toLocaleDateString()}`}
                  </p>
                  {platformFeeAddonSubscription?.cancelAtPeriodEnd ? (
                    <p className="mt-1 text-slate-300">Cancellation is scheduled at the end of the paid period.</p>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction === 'platform-fee-addon-cancel'}
                      onClick={() => void handleCancelPlatformFeeAddon()}
                      className="mt-2 min-h-9 rounded-lg border border-amber-300/30 px-3 py-1.5 text-xs font-semibold text-amber-100 disabled:opacity-50"
                    >
                      {busyAction === 'platform-fee-addon-cancel' ? 'Scheduling…' : 'Cancel at renewal'}
                    </button>
                  )}
                </div>
              ) : platformFeeAddonPastDue ? (
                <div className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3">
                  <p className="text-amber-200">The add-on payment needs attention; tier registration fees are currently applied.</p>
                  {platformFeeAddonPastDueSubscription?.cancelAtPeriodEnd ? (
                    <p className="mt-1 text-slate-300">Cancellation is scheduled at the end of the paid period.</p>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction === 'platform-fee-addon-cancel'}
                      onClick={() => void handleCancelPlatformFeeAddon()}
                      className="mt-2 min-h-9 rounded-lg border border-amber-300/30 px-3 py-1.5 text-xs font-semibold text-amber-100 disabled:opacity-50"
                    >
                      {busyAction === 'platform-fee-addon-cancel' ? 'Scheduling…' : 'Cancel add-on'}
                    </button>
                  )}
                </div>
              ) : platformFeeAddonPending ? (
                <p className="text-slate-300">Add-on payment is awaiting Stripe confirmation; tier registration fees remain active until it is confirmed.</p>
              ) : platformFeeAddonOffer?.active ? (
                <div className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3">
                  <p className="font-semibold text-white">{platformFeeAddonOffer.title}</p>
                  <p className="mt-1 text-slate-300">{platformFeeAddonOffer.description}</p>
                  <p className="mt-2 font-semibold text-amber-100">
                    ${platformFeeAddonOffer.monthlyPriceCad.toFixed(2)} CAD / month
                  </p>
                  <button
                    type="button"
                    disabled={
                      busyAction === 'platform-fee-addon' ||
                      !hostProfile.stripeAccountId ||
                      !hostProfile.stripeAccountChargesEnabled ||
                      !hostProfile.stripeAccountPayoutsEnabled
                    }
                    onClick={() => void handlePlatformFeeAddonCheckout()}
                    className="mt-2 min-h-10 rounded-lg bg-amber-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                  >
                    {busyAction === 'platform-fee-addon' ? 'Opening Stripe…' : 'Subscribe to waive the percentage'}
                  </button>
                  {!hostProfile.stripeAccountId && (
                    <p className="mt-2 text-xs text-slate-400">Connect Stripe before purchasing this add-on.</p>
                  )}
                </div>
              ) : (
                <p>The no-percentage-fee add-on is not currently being offered.</p>
              )}
            </section>
            {!activeSubscription && !activePass && !gracePeriodActive &&
              !db.hostPerks.some((perk) => perk.userId === auth.userId && !perk.revokedAt) && (
                <p>No active hosting plan or owner-granted benefits.</p>
              )}
          </div>
        </details>
      )}

      {!hostingAccessActive && hostProfile?.status !== 'paused' && (
        <>
        {db.linkLeagueOffering?.active && (
          <section className="rounded-2xl border border-emerald-300/20 bg-emerald-300/5 p-5 sm:p-6">
            <h2 className="font-display text-xl font-bold text-white">Link Your League · schedule-only</h2>
            <p className="mt-2 text-sm text-slate-300">
              {hostedLeagues.length === 0
                ? 'Start with a public league page, publish its schedule, and send players to your own website to register or pay. No hosting plan is required.'
                : `Add schedule-only access to ${hostedLeagues.find((league) => league.id === selectedLeagueId)?.name || 'your selected league'}; no hosting plan is required.`}
              {' '}${db.linkLeagueOffering.priceCad.toFixed(2)} CAD / month.
            </p>
            <button
              type="button"
              disabled={busyAction === 'standalone-link-checkout'}
              onClick={() => void handleStandaloneLinkCheckout(selectedLeagueId || undefined)}
              className="mt-4 min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
            >
              {busyAction === 'standalone-link-checkout'
                ? 'Opening Stripe…'
                : 'Subscribe to Link Your League'}
            </button>
          </section>
        )}
        <section ref={hostingPlansRef} className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Hosting plans</h2>
              <p className="mt-1 text-sm text-slate-400">Secure Stripe checkout in CAD. Access is enabled after payment confirmation.</p>
            </div>
            <button type="button" onClick={onViewPlans} className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
              Compare plans
            </button>
          </div>
          <div className="mt-5 rounded-xl border border-amber-300/25 bg-amber-300/5 p-4">
            <h3 className="text-sm font-bold text-white">Before organizer checkout</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              The league host and platform aren&apos;t responsible for injuries or accidents during games or pickup runs.
              Play smart, stay safe, and look out for everyone on the pitch, court, or floor.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={hostingSafetyAcknowledged}
                onClick={() => {
                  setHostingSafetyAcknowledged(true);
                  setHostingSafetyDeclined(false);
                }}
                className={`min-h-10 rounded-lg px-4 py-2 text-sm font-semibold ${
                  hostingSafetyAcknowledged
                    ? 'bg-emerald-400 text-slate-950'
                    : 'border border-white/15 text-white hover:bg-white/5'
                }`}
              >
                Yes, I understand
              </button>
              <button
                type="button"
                aria-pressed={hostingSafetyDeclined}
                onClick={() => {
                  setHostingSafetyAcknowledged(false);
                  setHostingSafetyDeclined(true);
                }}
                className={`min-h-10 rounded-lg border px-4 py-2 text-sm font-semibold ${
                  hostingSafetyDeclined
                    ? 'border-rose-300/50 bg-rose-300/10 text-rose-100'
                    : 'border-white/15 text-slate-300 hover:bg-white/5'
                }`}
              >
                No, do not continue to payment
              </button>
            </div>
            {hostingSafetyDeclined && (
              <p role="status" className="mt-2 text-xs font-semibold text-rose-200">
                Checkout is stopped. Select Yes only if you understand the notice.
              </p>
            )}
            <p className="mt-2 text-xs text-slate-400">
              Super-Admin may grant complimentary passes, monthly discounts, or configure a one-time promo that unlocks a selected plan. Discount codes apply to monthly subscriptions only.
            </p>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="text-xs text-slate-400">
              Plan
              <select
                value={selectedPlanId}
                onChange={(event) => {
                  const planId = event.target.value as HostingPlan['id'];
                  setSelectedPlanId(planId);
                  const nextPlan = db.hostingPlans.find((plan) => plan.id === planId);
                  const nextPromoTarget = nextPlan?.promoTargetPlanId
                    ? db.hostingPlans.find(
                        (plan) => plan.id === nextPlan.promoTargetPlanId && plan.active && plan.id !== nextPlan.id
                      )
                    : undefined;
                  if (
                    billingCycle === 'promo' &&
                    (!nextPlan ||
                      !planPrice(nextPlan, 'promo', seasonTermMonths) ||
                      !nextPromoTarget)
                  ) {
                    setBillingCycle('monthly');
                  }
                }}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
              >
                {db.hostingPlans.filter((plan) => plan.active).map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Billing
              <select
                value={billingCycle}
                onChange={(event) => {
                  const cycle = event.target.value as typeof billingCycle;
                  setBillingCycle(cycle);
                }}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
              >
                <option value="monthly">Monthly</option>
                <option value="season">Season</option>
                {promoOfferAvailable && (
                  <option value="promo">Promo unlock</option>
                )}
              </select>
            </label>
            {billingCycle === 'season' && (
              <label className="text-xs text-slate-400">
                Season length
                <select
                  value={seasonTermMonths}
                  onChange={(event) =>
                    setSeasonTermMonths(Number(event.target.value) as 4 | 8 | 12)
                  }
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                >
                  <option value={4}>4 months</option>
                  <option value={8}>8 months</option>
                  <option value={12}>1 year</option>
                </select>
              </label>
            )}
            {billingCycle === 'monthly' && (
              <label className="text-xs text-slate-400">
                Lock In Promo / Code
                <input
                  value={hostingPromoCode}
                  onChange={(event) => setHostingPromoCode(event.target.value.toUpperCase())}
                  maxLength={32}
                  autoComplete="off"
                  placeholder="Enter Super-Admin code"
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 font-mono text-sm text-white placeholder:text-slate-500"
                />
              </label>
            )}
            {billingCycle === 'promo' && selectedPlan?.promoTargetPlanId && (
              <p className="self-end rounded-lg border border-violet-300/20 bg-violet-300/5 px-3 py-2 text-xs text-violet-100 sm:col-span-2 xl:col-span-1">
                Pay the {selectedPlan.promoPurchaseTermMonths || 4}-month {selectedPlan.name} price;{' '}
                {promoTargetPlan?.name || 'the configured plan'} is included for {selectedPlan.promoTermMonths || 4} months
                {activeSubscription ? ' after your current plan ends' : ' after payment'}.
                {selectedPlan.promoEndsAt && (
                  <strong className="mt-1 block">
                    Offer ends in {formatPromoCountdown(Date.parse(selectedPlan.promoEndsAt) - clockNow)}
                  </strong>
                )}
              </p>
            )}
            {billingCycle === 'promo' && activeSubscription && (
              <p className="self-end rounded-lg border border-amber-300/20 bg-amber-300/5 px-3 py-2 text-xs text-amber-100 sm:col-span-2 xl:col-span-1">
                {activeSubscription.billingCycle === 'monthly'
                  ? 'After successful payment, your monthly plan will be scheduled to end at its next renewal. Your promo starts then.'
                  : 'Your promo starts after the remaining time on your current plan, so the access months are added rather than replacing them.'}
              </p>
            )}
            <button
              type="button"
              disabled={busyAction === 'checkout' || (Boolean(activeSubscription) && billingCycle !== 'promo') || !selectedPlan || planPrice(selectedPlan, billingCycle, seasonTermMonths) === null || (billingCycle === 'promo' && !promoOfferAvailable) || !hostingSafetyAcknowledged}
              onClick={() => void handleCheckout()}
              className="min-h-10 self-end rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50 sm:col-span-2 xl:col-span-1"
            >
              {busyAction === 'checkout'
                ? 'Opening Stripe…'
                : activeSubscription && billingCycle !== 'promo'
                  ? 'Plan already active'
                  : activeSubscription && billingCycle === 'promo'
                    ? `Pay ${formatPrice(selectedPlan ? planPrice(selectedPlan, billingCycle, seasonTermMonths) : null)} and queue promo`
                  : `Pay ${formatPrice(selectedPlan ? planPrice(selectedPlan, billingCycle, seasonTermMonths) : null)}`}
            </button>
          </div>
        </section>
        </>
      )}

      {setupComplete && hostingFeatureEnabled('events') && (
        <form ref={firstEventWizardRef} onSubmit={handleCreateCompetition} className="scroll-mt-24 space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              {hostedLeagues.length === 0 ? 'Create your first event' : 'Create a competition'}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              {hostedLeagues.length === 0
                ? `Your ${competitionSport} ${competitionKind} is prefilled from setup.`
                : 'Create a separate league, tournament, or pickup run under your host account.'}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-slate-400">Competition name
              <input required maxLength={100} value={competitionName} onChange={(event) => setCompetitionName(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">City
              <input required maxLength={100} value={competitionCity} onChange={(event) => setCompetitionCity(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">Venue / field
              <input required maxLength={120} value={venueName} onChange={(event) => setVenueName(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">Sport
              <select value={competitionSport} onChange={(event) => setCompetitionSport(event.target.value as HostSport)} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white">
                <option value="soccer">Soccer</option>
                <option value="basketball">Basketball</option>
                <option value="volleyball">Volleyball</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Competition type
              <select value={competitionKind} onChange={(event) => setCompetitionKind(event.target.value as typeof competitionKind)} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="league">League season</option>
                <option value="tournament">Tournament / event</option>
                <option value="pickup">Pickup run</option>
              </select>
            </label>
            <label className="flex items-start gap-2 rounded-lg border border-white/10 bg-[#090D12] p-3 text-xs text-slate-200 md:col-span-2">
              <input
                type="checkbox"
                checked={allowOnCallRegistration}
                onChange={(event) => setAllowOnCallRegistration(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span>
                <span className="block font-semibold text-white">Allow on-call partner registrations</span>
                <span className="mt-1 block text-slate-400">
                  Let free agents register with a rotating partner. You can turn this off for this competition.
                </span>
              </span>
            </label>
            <p className="text-xs text-slate-400 md:col-span-2">
              Host code <strong className="font-mono tracking-widest text-emerald-200">{hostProfile?.setupCode}</strong>
              {' · '}School listings show your school name; this host code is separate from private event invite codes.
            </p>
          </div>
          <button type="submit" disabled={busyAction === 'create-league' || hostProfile?.status === 'paused'} className="block min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
            {busyAction === 'create-league'
              ? 'Creating…'
              : hostProfile?.status === 'paused'
                ? 'Access paused'
                : hostingAccessActive
                ? hostedLeagues.length === 0 ? 'Create first event' : 'Create competition'
                : 'Continue to hosting plan'}
          </button>
        </form>
      )}
      {setupComplete && !hostingFeatureEnabled('events') && (
        <section className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5 text-sm text-amber-100">
          Event creation is not included in your current plan. Upgrade or assign this feature to your plan to create events.
        </section>
      )}

      {hostedLeagues.length > 0 && (
        <>
          <section className="space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Your competitions</h2>
              <p className="mt-1 text-sm text-slate-400">Each selection scopes the roster, fixtures, and standings below.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {hostedLeagues.map((league) => (
                <button key={league.id} type="button" onClick={() => setSelectedLeagueId(league.id)} aria-pressed={selectedLeagueId === league.id} className={`min-h-10 rounded-lg border px-3 py-2 text-sm font-semibold ${selectedLeagueId === league.id ? 'border-emerald-400 bg-emerald-500/10 text-emerald-200' : 'border-white/10 bg-[#111821] text-slate-300'}`}>
                  {league.name}
                </button>
              ))}
            </div>
            {visibilityDraft === 'private' && (
              <label className="flex items-start gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={publicApplicationsDraft}
                  onChange={(event) => setPublicApplicationsDraft(event.target.checked)}
                  className="mt-0.5"
                />
                <span>Allow public free agents to apply to open replacement spots while keeping league data private</span>
              </label>
            )}
          </section>

          {activeLeague && (
            <>
              <section className="grid gap-4 lg:grid-cols-2">
                <article className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <div>
                    <h3 className="font-display text-xl font-bold text-white">{activeLeague.name}</h3>
                    <p className="mt-1 text-sm text-slate-400">{activeLeague.city} · {activeLeague.status}</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-slate-400">Visibility
                      <select value={visibilityDraft} onChange={(event) => setVisibilityDraft(event.target.value as typeof visibilityDraft)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white">
                        <option value="public">Public discovery</option>
                        <option value="private">Private — hidden from public directory</option>
                      </select>
                    </label>
                    {visibilityDraft === 'private' && (
                      <button
                        type="button"
                        disabled={busyAction === 'private-invite'}
                        onClick={() => void handleCreatePrivateInviteCode()}
                        className="min-h-10 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-50"
                      >
                        {busyAction === 'private-invite' ? 'Creating invite…' : 'Create private 6-character invite code'}
                      </button>
                    )}
                  </div>
                  <div className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-3">
                    <div>
                      <h4 className="text-sm font-semibold text-white">Brand customization</h4>
                      <p className="mt-1 text-xs text-slate-400">
                      Preview your plan’s available layouts, then choose one and set five colors for player-facing pages.
                      </p>
                    </div>
                    <p className="text-xs text-slate-400">
                    Your {activePlan?.name || planTierDetails.displayName} plan includes {planTierDetails.uiLayouts} assigned layout options.
                    </p>
                    <HostingLayoutPicker
                    layouts={availableLayouts}
                    selectedLayoutId={layoutDraft}
                    onSelect={setLayoutDraft}
                    disabled={busyAction === 'save-settings'}
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      {([
                        ['primary', 'Primary'],
                        ['secondary', 'Secondary'],
                        ['background', 'Background'],
                        ['surface', 'Surface / card'],
                        ['textAccent', 'Text / accent'],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="text-xs text-slate-400">{label}
                          <input
                            type="color"
                            value={themeDraft[key]}
                            onChange={(event) => setThemeDraft((current) => ({ ...current, [key]: event.target.value }))}
                            className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#111821] p-1"
                          />
                        </label>
                      ))}
                    </div>
                    <label className="block text-xs text-slate-400">Custom event URL slug
                      <input
                        maxLength={40}
                        value={customSlugDraft}
                        disabled={!hasCustomSlugFeature}
                        onChange={(event) => setCustomSlugDraft(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                        placeholder={hasCustomSlugFeature ? 'city-soccer-league' : 'Not included in your plan'}
                        className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white disabled:opacity-50"
                      />
                      {hasCustomSlugFeature ? (
                        <span className="mt-1 block">Use 2–6 words separated by hyphens. {customSlugDraft && <a className="text-emerald-300 underline" href={`/o/${customSlugDraft}`} target="_blank" rel="noreferrer">Preview /o/{customSlugDraft}</a>}</span>
                      ) : (
                        <span className="mt-1 block">Custom event URLs are not included in this plan.</span>
                      )}
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-slate-400">Custom crest / logo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleUploadLeagueImage('logo', file);
                          }}
                          className="mt-1.5 block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-500 file:px-3 file:py-2 file:text-xs file:font-bold file:text-slate-950"
                        />
                        {leagueLogoUrlDraft && <img src={leagueLogoUrlDraft} alt="League crest preview" className="mt-2 h-16 w-16 rounded-lg object-contain" />}
                        {!leagueLogoUrlDraft && (
                          <div className="mt-2 flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-white/20 bg-[#111821] text-lg font-black text-emerald-300">
                            {activeLeague?.name?.slice(0, 2).toUpperCase() || 'EV'}
                          </div>
                        )}
                      </label>
                      <label className="text-xs text-slate-400">Custom banner
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleUploadLeagueImage('banner', file);
                          }}
                          className="mt-1.5 block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-500 file:px-3 file:py-2 file:text-xs file:font-bold file:text-slate-950"
                        />
                        {leagueBannerUrlDraft && <img src={leagueBannerUrlDraft} alt="League banner preview" className="mt-2 h-16 w-full rounded-lg object-cover" />}
                        {!leagueBannerUrlDraft && (
                          <div className="mt-2 flex h-16 w-full items-center justify-center rounded-lg border border-dashed border-white/20 bg-gradient-to-r from-emerald-500/20 to-cyan-500/10 text-xs font-semibold text-slate-300">
                            Default banner preset
                          </div>
                        )}
                      </label>
                      <label className="text-xs text-slate-400">Sponsor name
                        <input maxLength={100} value={sponsorNameDraft} onChange={(event) => setSponsorNameDraft(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white" />
                      </label>
                      <label className="text-xs text-slate-400">Sponsor website
                        <input type="url" maxLength={2048} value={sponsorUrlDraft} onChange={(event) => setSponsorUrlDraft(event.target.value)} placeholder="https://" className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white" />
                      </label>
                      <label className="text-xs text-slate-400 sm:col-span-2">Sponsor logo URL (optional)
                        <input type="url" maxLength={2048} value={sponsorImageUrlDraft} onChange={(event) => setSponsorImageUrlDraft(event.target.value)} placeholder="https://" className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white" />
                      </label>
                    </div>
                    <p className="text-xs text-slate-400">Sponsor placements are quote-only. Submit an inquiry below before activating a paid placement.</p>
                  </div>
                  <div className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-3">
                    <label className="flex items-start gap-2 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={allowCrossLeagueSubsDraft}
                        onChange={(event) => setAllowCrossLeagueSubsDraft(event.target.checked)}
                        className="mt-0.5"
                      />
                      <span>Allow Open Network subs from verified players in other leagues</span>
                    </label>
                    <label className="flex items-start gap-2 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={blockPlayoffSubsDraft}
                        onChange={(event) => setBlockPlayoffSubsDraft(event.target.checked)}
                        className="mt-0.5"
                      />
                      <span>Block sub requests during playoffs and knockout rounds (anti-ringer rule)</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busyAction === 'save-settings'} onClick={() => void handleSaveLeagueSettings()} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Save settings</button>
                  </div>
                  {(db.linkLeagueOffering?.active || linkLeagueIncluded || activeLeagueLink) && (
                    <section className="space-y-3 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3">
                      <div>
                        <h4 className="text-sm font-semibold text-white">Link Your League</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Add your external registration site. Players can open it from public schedules.
                          {linkLeagueIncluded
                            ? ' Included with your Enterprise plan.'
                            : ` ${db.linkLeagueOffering?.priceCad.toFixed(2) || '0.00'} CAD per league / month.`}
                        </p>
                      </div>
                      <label className="block text-xs text-slate-400">
                        League registration website
                        <input
                          type="url"
                          maxLength={2048}
                          value={externalRegistrationUrlDraft}
                          onChange={(event) => setExternalRegistrationUrlDraft(event.target.value)}
                          placeholder="https://your-league.example/register"
                          className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                        />
                      </label>
                      {activeLeagueLink || linkLeagueIncluded ? (
                        <p className="text-xs font-semibold text-emerald-200">
                          {linkLeagueIncluded ? 'Website link included with Enterprise' : 'Website link active'}{activeLeagueLink?.currentPeriodEnd
                            ? ` through ${new Date(activeLeagueLink.currentPeriodEnd).toLocaleDateString()}`
                            : ''}.
                        </p>
                      ) : db.linkLeagueOffering?.active ? (
                        <button
                          type="button"
                          disabled={busyAction === 'league-link-checkout' || !externalRegistrationUrlDraft.trim()}
                          onClick={() => void handleLeagueLinkCheckout()}
                          className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
                        >
                          {busyAction === 'league-link-checkout'
                            ? 'Opening checkout…'
                            : `Subscribe · $${db.linkLeagueOffering.priceCad.toFixed(2)} / month`}
                        </button>
                      ) : <p className="text-xs text-slate-400">Link Your League is not currently offered.</p>}
                    </section>
                  )}
                  {(db.hostingFeatures || []).some((feature) =>
                    feature.id !== 'link-your-league' &&
                    Number.isFinite(feature.standalonePriceCad) &&
                    Number(feature.standalonePriceCad) > 0
                  ) && (
                    <section className="space-y-3 rounded-xl border border-violet-300/20 bg-violet-300/5 p-3">
                      <div>
                        <h4 className="text-sm font-semibold text-white">Standalone league perks</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Buy individual tools for this league without changing your hosting plan. Perks renew monthly per league.
                        </p>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        {(db.hostingFeatures || [])
                          .filter((feature) =>
                            feature.id !== 'link-your-league' &&
                            Number.isFinite(feature.standalonePriceCad) &&
                            Number(feature.standalonePriceCad) > 0
                          )
                          .map((feature) => {
                            const includedInPlan =
                              hostingAccessActive && feature.planIds.includes(activePlanId);
                            const perkSubscription = db.hostingFeatureSubscriptions?.find((subscription) =>
                              subscription.leagueId === activeLeague.id &&
                              subscription.featureId === feature.id &&
                              subscription.status === 'active' &&
                              (!subscription.currentPeriodEnd ||
                                Date.parse(subscription.currentPeriodEnd) > Date.now())
                            );
                            const isActive = includedInPlan || Boolean(perkSubscription);
                            return (
                              <article key={feature.id} className="rounded-lg border border-white/10 bg-[#090D12] p-3">
                                <h5 className="text-sm font-semibold text-white">{feature.title}</h5>
                                <p className="mt-1 text-xs text-slate-400">{feature.description}</p>
                                {isActive ? (
                                  <p className="mt-3 text-xs font-semibold text-emerald-200">
                                    {includedInPlan ? 'Included with your hosting plan.' : 'Active for this league.'}
                                    {!includedInPlan && perkSubscription?.currentPeriodEnd
                                      ? ` Renews through ${new Date(perkSubscription.currentPeriodEnd).toLocaleDateString()}.`
                                      : ''}
                                  </p>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyAction === `feature-perk-${feature.id}`}
                                    onClick={() => void handleFeaturePerkCheckout(feature.id)}
                                    className="mt-3 min-h-9 rounded-lg bg-violet-400 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                                  >
                                    {busyAction === `feature-perk-${feature.id}`
                                      ? 'Opening checkout…'
                                      : `Subscribe · $${Number(feature.standalonePriceCad).toFixed(2)} / month`}
                                  </button>
                                )}
                              </article>
                            );
                          })}
                      </div>
                    </section>
                  )}
                  <form onSubmit={(event) => void handleRequestAddonQuote(event)} className="space-y-3 rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3">
                    <div>
                      <h4 className="text-sm font-semibold text-white">Add-ons &amp; included gear</h4>
                      <p className="mt-1 text-xs text-slate-400">Requests go to platform support for a quote or manual benefit fulfillment; no checkout or price is assumed.</p>
                    </div>
                    <select value={addonRequestDraft} onChange={(event) => setAddonRequestDraft(event.target.value)} className="min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                      <option value="sponsor-slot">Sponsor placement quote</option>
                      <option value="gear-bundle">Sport-specific gear bundle quote</option>
                      {activePlanId === 'league' && <option value="organizer-gear">Pro Club annual organizer gear pack</option>}
                      {activePlanId === 'club' && <option value="league-starter-pack">Enterprise annual league starter pack</option>}
                    </select>
                    <button type="submit" disabled={busyAction === 'addon-quote'} className="min-h-10 rounded-lg border border-emerald-400/30 px-4 py-2 text-sm font-semibold text-emerald-200 disabled:opacity-50">
                      {busyAction === 'addon-quote' ? 'Sending request…' : 'Request quote / fulfillment'}
                    </button>
                  </form>
                </article>

                <article className="rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <h3 className="font-display text-xl font-bold text-white">Standings</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[450px] text-left text-xs">
                      <thead className="text-slate-400"><tr><th className="py-2">#</th><th>Team</th><th>GP</th><th>W-D-L</th><th>GD</th><th>PTS</th></tr></thead>
                      <tbody className="divide-y divide-white/5">
                        {standings.map((row) => (
                          <tr key={row.teamId} className="text-slate-200"><td className="py-2">{row.rank}</td><td>{row.teamName}</td><td>{row.gp}</td><td>{row.w}-{row.d}-{row.l}</td><td>{row.gd > 0 ? `+${row.gd}` : row.gd}</td><td className="font-bold">{row.pts}</td></tr>
                        ))}
                        {standings.length === 0 && <tr><td colSpan={6} className="py-4 text-slate-500">Standings appear when teams join and scores are entered.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>

              <section className="grid gap-4 lg:grid-cols-2">
                <form onSubmit={handleCreateTeam} className="space-y-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <h3 className="font-display text-xl font-bold text-white">Add team &amp; captain</h3>
                  <input required placeholder="Team name" value={teamName} onChange={(event) => setTeamName(event.target.value)} className="min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input required placeholder="Captain name" value={captainName} onChange={(event) => setCaptainName(event.target.value)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                    <input required type="email" placeholder="Captain email" value={captainEmail} onChange={(event) => setCaptainEmail(event.target.value)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select value={playerGender} onChange={(event) => setPlayerGender(event.target.value as typeof playerGender)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"><option>Male</option><option>Female</option></select>
                    <select value={playerPosition} onChange={(event) => setPlayerPosition(event.target.value as PlayerPosition)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">{(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position}>{position}</option>)}</select>
                  </div>
                  <button type="submit" disabled={busyAction === 'create-team'} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Create team</button>
                </form>

                <form onSubmit={handleAddPlayer} className="space-y-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
                  <h3 className="font-display text-xl font-bold text-white">Add player to roster</h3>
                  <select required value={selectedTeamId} onChange={(event) => setSelectedTeamId(event.target.value)} className="min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                    <option value="">Select a team</option>
                    {leagueTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                  </select>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input required placeholder="Player name" value={playerName} onChange={(event) => setPlayerName(event.target.value)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                    <input required type="email" placeholder="Player email" value={playerEmail} onChange={(event) => setPlayerEmail(event.target.value)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select value={playerGender} onChange={(event) => setPlayerGender(event.target.value as typeof playerGender)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"><option>Male</option><option>Female</option></select>
                    <select value={playerPosition} onChange={(event) => setPlayerPosition(event.target.value as PlayerPosition)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">{(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position}>{position}</option>)}</select>
                  </div>
                  <button type="submit" disabled={busyAction === 'add-player' || !selectedTeamId} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Add player</button>
                </form>
              </section>

              <form onSubmit={handleOpenReplacementSpot} className="space-y-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
                <div>
                  <h3 className="font-display text-xl font-bold text-white">Open a replacement spot</h3>
                  <p className="mt-1 text-sm text-slate-400">Eligible inactive players are determined from appearances and recent match RSVPs.</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="text-xs text-slate-400">Team
                    <select required value={selectedTeamId} onChange={(event) => {
                      setSelectedTeamId(event.target.value);
                      setReplacementPlayerId('');
                    }} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                      <option value="">Select a team</option>
                      {leagueTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">Inactive roster player
                    <select required value={replacementPlayerId} onChange={(event) => setReplacementPlayerId(event.target.value)} disabled={inactiveReplacementPlayers.length === 0} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white disabled:opacity-50">
                      <option value="">Select an eligible player</option>
                      {inactiveReplacementPlayers.map((player) => <option key={player.id} value={player.id}>{player.name} · {player.position}</option>)}
                    </select>
                  </label>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="text-xs text-slate-400">Replacement payment
                    <select value={replacementFeeHandling} onChange={(event) => setReplacementFeeHandling(event.target.value as typeof replacementFeeHandling)} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                      <option value="free">Free — outgoing player already paid</option>
                      <option value="remaining-balance" disabled={!replacementTeam?.stripeCustomerId}>Pay remaining balance{!replacementTeam?.stripeCustomerId ? ' — connect Stripe first' : ''}</option>
                    </select>
                  </label>
                  {replacementFeeHandling === 'remaining-balance' && (
                    <label className="text-xs text-slate-400">Amount due (CAD)
                      <input required type="number" min="0.01" step="0.01" max={activeLeague.entryFeeTeam} value={replacementFee} onChange={(event) => setReplacementFee(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                    </label>
                  )}
                </div>
                <button type="submit" disabled={busyAction === 'replacement' || !replacementPlayerId || (replacementFeeHandling === 'remaining-balance' && !replacementTeam?.stripeCustomerId)} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Publish replacement spot</button>
              </form>

              <section className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
                <h3 className="font-display text-xl font-bold text-white">Fixtures &amp; score entry</h3>
                <p className="text-xs text-slate-400">
                  {activeLeague?.sport === 'basketball'
                    ? 'Basketball: enter final regulation/OT team points; standings use wins and losses.'
                    : activeLeague?.sport === 'volleyball'
                      ? 'Volleyball: enter set-game points as configured; standings use completed match wins and losses.'
                      : 'Soccer: enter final goals; standings use win/draw/loss points and goal difference.'}
                </p>
                <div className="flex flex-wrap gap-3">
                  {competitionStructure !== 'knockout-only' && (
                    <button
                      type="button"
                      onClick={handleGenerateSchedule}
                      disabled={busyAction === 'schedule'}
                      className="min-h-10 rounded-lg border border-emerald-400/40 px-4 py-2 text-sm font-semibold text-emerald-200 disabled:opacity-50"
                    >
                      Generate next week of fixtures
                    </button>
                  )}
                  {competitionStructure !== 'league-only' && (
                    <button
                      type="button"
                      onClick={handleGenerateKnockout}
                      disabled={busyAction === 'knockout'}
                      className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50"
                    >
                      Generate knockout bracket
                    </button>
                  )}
                </div>
                <form onSubmit={handleSubmitScore} className="grid gap-3 md:grid-cols-[1fr_100px_100px_auto]">
                  <select required value={selectedMatchId} onChange={(event) => setSelectedMatchId(event.target.value)} className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                    <option value="">Select a scheduled fixture</option>
                    {leagueMatches.filter((match) => match.status === 'Scheduled').map((match) => <option key={match.id} value={match.id}>{match.scheduledDate} · {match.homeTeamName} vs {match.awayTeamName}</option>)}
                  </select>
                  <input type="number" min="0" max="99" value={scoreDraft.home} onChange={(event) => setScoreDraft((draft) => ({ ...draft, home: Number(event.target.value) }))} aria-label="Home score" className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
                  <input
                    type="number"
                    min="0"
                    max="99"
                    value={scoreDraft.away}
                    onChange={(event) => {
                      setScoreDraft((draft) => ({ ...draft, away: Number(event.target.value) }));
                    }}
                    aria-label="Away score"
                    className="min-h-10 rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                  />
                  <button type="submit" disabled={busyAction === 'score' || !selectedMatchId} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Finalize score</button>
                </form>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="text-slate-400"><tr><th className="py-2">Date</th><th>Fixture</th><th>Field</th><th>Status</th><th>Score</th></tr></thead>
                    <tbody className="divide-y divide-white/5">{leagueMatches.map((match) => <tr key={match.id} className="text-slate-200"><td className="py-2">{match.scheduledDate}</td><td>{match.homeTeamName} vs {match.awayTeamName}</td><td>{match.fieldNumber}</td><td>{match.status}</td><td>{match.status === 'Final' ? `${match.homeScore} - ${match.awayScore}` : '—'}</td></tr>)}</tbody>
                  </table>
                </div>
              </section>
              <p className="text-xs text-slate-500">{leagueTeams.length} teams · {leaguePlayers.length} players · {leagueMatches.length} fixtures</p>
            </>
          )}
        </>
      )}

      {setupComplete && (
        <SupportDeskPanel mode="host" db={db} onDatabaseUpdate={onDatabaseUpdate} />
      )}

      <button type="button" onClick={onBrowseLeagues} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200">
        Browse public leagues &amp; events <ArrowRight className="h-4 w-4" />
      </button>
    </main>
  );
};
