import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Calendar,
  Send,
  DollarSign,
  CreditCard,
  FastForward,
  LogOut,
  Copy,
  Palette,
  Calculator,
  Megaphone,
  UserPlus,
  Handshake,
  Tag,
  Trophy,
  GitBranch,
  Edit3,
  Trash2,
  MapPin,
  Save,
  ExternalLink,
  KeyRound,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import type {
  CompetitionStructure,
  League,
  LeagueDatabase,
  LeagueDivision,
  LeagueFormat,
  LeagueStatus,
  LeagueType,
  RegistrationAudience,
  Match,
  MatchEvent,
  Partner,
  Player,
  SkillLevel,
  StaffMember,
  Team,
  TournamentEventFormat,
  Venue,
  HostingPlan,
  HostingFeature,
} from '../types.ts';
import {
  calculateSeasonDurationLabel,
  checkCoEdTeamCompliance,
  computeChampionsCupSeeds,
  computeDynamicPrizeDisplay,
  computeMatchClockBreakdown,
  computeProfitEstimate,
  getPlayerEligibilityForMatch,
  isPickupTournamentFormat,
} from '../utils/leagueHelpers.ts';
import { SignInButton, useAppAuth } from '../auth/AuthProvider.tsx';
import { PlatformHostManagement } from '../components/PlatformHostManagement.tsx';
import { StandardModal } from '../components/StandardModal.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';
import { DEFAULT_HOSTING_FEATURES } from '../utils/hostingPlanTiers.ts';
import type { AdminRefDashboardProps, AdminSection } from './AdminRefDashboard.tsx';

interface LeagueManagerRow {
  id: string;
  leagueId: string;
  email: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export function useAdminDashboardState({ db, initialSection, onNavigateSection, onDatabaseUpdate }: AdminRefDashboardProps) {
  const account = useAppAuth();
  const authRole = account.isAdmin && account.emailVerified ? 'admin' : 'none';
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordVisible, setAdminPasswordVisible] = useState(false);
  const [authError, setAuthError] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [adminSidebarCollapsed, setAdminSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSidebarOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
  
  return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileSidebarOpen]);
  const venueUtilization = useMemo(() => {
    const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const grouped = new Map<
      string,
      {
        venue: string;
        field: string;
        day: string;
        time: string;
        leagueIds: Set<string>;
        matches: number;
        cancelled: number;
      }
    >();
    for (const match of db.matches) {
      const league = db.leagues.find((entry) => entry.id === match.leagueId);
      if (!league) continue;
      const venue = db.venues.find((entry) => entry.id === league.venueId);
      const weekday = new Date(`${match.scheduledDate}T00:00:00Z`).getUTCDay();
      const day = Number.isNaN(weekday) ? league.dayOfWeek : weekdayNames[weekday];
      const venueLabel = venue ? `${venue.name}, ${venue.city}` : league.locationName;
      const key = [venueLabel, match.fieldNumber, day, match.scheduledTime].join('|').toLowerCase();
      const row = grouped.get(key) || {
        venue: venueLabel,
        field: match.fieldNumber,
        day,
        time: match.scheduledTime,
        leagueIds: new Set<string>(),
        matches: 0,
        cancelled: 0,
      };
      if (match.scheduleAlertStatus === 'Cancelled') {
        row.cancelled += 1;
      } else {
        row.matches += 1;
        row.leagueIds.add(league.id);
      }
      grouped.set(key, row);
    }

    return Array.from(grouped.values())
      .map((row) => {
        let totalCapacity = 0;
        let totalRegistrations = 0;
        let sellouts = 0;
        const fillDurationsHours: number[] = [];
        for (const leagueId of row.leagueIds) {
          const league = db.leagues.find((entry) => entry.id === leagueId);
          if (!league) continue;
          const isPickup = isPickupTournamentFormat(league.tournamentEventFormat);
          const capacity = isPickup ? league.maxPlayers ?? 14 : league.maxTeams;
          const teams = db.teams.filter(
            (team) =>
              team.leagueId === leagueId &&
              !team.registrationUnavailable &&
              !(
                team.registrationStatus === 'Pending Payment' &&
                team.captainRegistrationSessionId &&
                (team.amountPaid || 0) <= 0
              )
          );
          const players = db.players.filter(
            (player) =>
              player.leagueId === leagueId &&
              !player.registrationCancelledAt &&
              !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
          );
          const registrationCount = isPickup ? players.length : teams.length;
          totalCapacity += capacity;
          totalRegistrations += registrationCount;
          if (capacity > 0 && registrationCount >= capacity) {
            sellouts += 1;
            const completionTimes = isPickup
              ? players.map((player) => player.registrationCompletedAt || player.joinedTeamAt)
              : teams.map((team) => {
                  const captain = db.players.find((player) => player.id === team.captainId);
                  return team.registrationCompletedAt || captain?.registrationCompletedAt || captain?.joinedTeamAt;
                });
            const timestamps = completionTimes
              .map((value) => (value ? Date.parse(value) : Number.NaN))
              .filter(Number.isFinite)
              .sort((left, right) => left - right);
            if (timestamps.length > 1) {
              fillDurationsHours.push((timestamps[timestamps.length - 1] - timestamps[0]) / 3_600_000);
            }
          }
        }
        return {
          ...row,
          seasons: row.leagueIds.size,
          sellouts,
          fillRate: totalCapacity > 0 ? Math.min(100, (totalRegistrations / totalCapacity) * 100) : 0,
          averageFillHours:
            fillDurationsHours.length > 0
              ? fillDurationsHours.reduce((sum, hours) => sum + hours, 0) / fillDurationsHours.length
              : undefined,
        };
      })
      .filter((row) => row.matches > 0 || row.cancelled > 0)
      .sort(
        (left, right) =>
          (left.averageFillHours ?? Number.POSITIVE_INFINITY) -
            (right.averageFillHours ?? Number.POSITIVE_INFINITY) ||
          right.sellouts - left.sellouts ||
          right.matches - left.matches
      );
  }, [db.leagues, db.matches, db.players, db.teams, db.venues]);

  const [section, setSection] = useState<AdminSection>(initialSection);
  const [communityRetentionDays, setCommunityRetentionDays] = useState<0 | 7 | 14>(
    db.communityRetentionDays === 7 ? 7 : db.communityRetentionDays === 14 ? 14 : 0
  );
  const [communityPostingMode, setCommunityPostingMode] = useState<'everyone' | 'admin-only'>(
    db.communityPostingMode === 'admin-only' ? 'admin-only' : 'everyone'
  );
  const [communityBusy, setCommunityBusy] = useState(false);
  const navigateSection = (nextSection: AdminSection) => {
    setSection(nextSection);
    onNavigateSection(nextSection);
  };

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);
  useEffect(() => {
    setCommunityRetentionDays(
      db.communityRetentionDays === 7 ? 7 : db.communityRetentionDays === 14 ? 14 : 0
    );
    setCommunityPostingMode(db.communityPostingMode === 'admin-only' ? 'admin-only' : 'everyone');
  }, [db.communityRetentionDays, db.communityPostingMode]);
  const [busy, setBusy] = useState(false);
  const setStatusMsg = (message: string) => notifyToastFromMessage(message);
  const [chargingLeagueId, setChargingLeagueId] = useState('');
  const [balanceDueDateDrafts, setBalanceDueDateDrafts] = useState<Record<string, string>>({});
  const [savingBalanceDueDateLeagueId, setSavingBalanceDueDateLeagueId] = useState('');
  const [managerLeagueId, setManagerLeagueId] = useState(db.leagues[0]?.id || '');
  const [managerEmail, setManagerEmail] = useState('');
  const [leagueManagers, setLeagueManagers] = useState<LeagueManagerRow[]>([]);
  const [managerActionId, setManagerActionId] = useState('');
  const [managerPasswordDrafts, setManagerPasswordDrafts] = useState<Record<string, string>>({});
  const [hostingPlansDraft, setHostingPlansDraft] = useState<HostingPlan[]>(db.hostingPlans);
  const [hostingFeaturesDraft, setHostingFeaturesDraft] = useState(
    db.hostingFeatures?.length ? db.hostingFeatures : DEFAULT_HOSTING_FEATURES
  );
  const [savingHostingPlans, setSavingHostingPlans] = useState(false);
  useEffect(() => {
    setHostingPlansDraft(db.hostingPlans);
    setHostingFeaturesDraft(db.hostingFeatures?.length ? db.hostingFeatures : DEFAULT_HOSTING_FEATURES);
  }, [db.hostingPlans, db.hostingFeatures]);
  const handleSaveHostingPlans = async () => {
    setSavingHostingPlans(true);
    setStatusMsg('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to save organizer plans.');
      const response = await fetch('/api/admin/hosting-plans', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plans: hostingPlansDraft, features: hostingFeaturesDraft }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save organizer plans.');
      onDatabaseUpdate(data as LeagueDatabase);
      setStatusMsg('Organizer plans and CAD pricing saved.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not save organizer plans.');
    } finally {
      setSavingHostingPlans(false);
    }
  };
  const updateHostingPlan = (planId: HostingPlan['id'], changes: Partial<HostingPlan>) => {
    setHostingPlansDraft((plans) =>
      plans.map((plan) => (plan.id === planId ? { ...plan, ...changes } : plan))
    );
  };
  const updateHostingFeature = (
    featureId: string,
    planId: HostingPlan['id'],
    enabled: boolean
  ) => {
    setHostingFeaturesDraft((features) =>
      features.map((feature) =>
        feature.id === featureId
          ? {
              ...feature,
              planIds: enabled
                ? Array.from(new Set([...feature.planIds, planId]))
                : feature.planIds.filter((id) => id !== planId),
            }
          : feature
      )
    );
  };
  useEffect(() => {
    if (!db.leagues.some((league) => league.id === managerLeagueId)) {
      setManagerLeagueId(db.leagues[0]?.id || '');
    }
  }, [db.leagues, managerLeagueId]);
  useEffect(() => {
    if (section !== 'managers' || !managerLeagueId || authRole !== 'admin') return;
    let active = true;
    void (async () => {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account to view league managers.');
      const response = await fetch(`/api/admin/leagues/${managerLeagueId}/managers`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load league managers.');
      if (active) setLeagueManagers(result.managers as LeagueManagerRow[]);
    })().catch((error: unknown) => {
      if (active) setStatusMsg(error instanceof Error ? error.message : 'Could not load league managers.');
    });
    return () => {
      active = false;
    };
  }, [account.getToken, authRole, managerLeagueId, section]);
  const navigationGroups = [
    {
      label: 'League Operations',
      items: [
        { id: 'leagues' as const, label: 'Leagues & Profit', icon: <Calculator className="h-4 w-4" />, adminOnly: true, badge: db.leagues.length },
        { id: 'rosters' as const, label: 'Team Rosters', icon: <UserPlus className="h-4 w-4" />, adminOnly: true, badge: db.players.length },
        { id: 'managers' as const, label: 'League Managers', icon: <KeyRound className="h-4 w-4" />, adminOnly: true },
        { id: 'hosts' as const, label: 'Host Accounts', icon: <ShieldCheck className="h-4 w-4" />, adminOnly: true },
        { id: 'plans' as const, label: 'Organizer Plans', icon: <CreditCard className="h-4 w-4" />, adminOnly: true },
        { id: 'sponsors' as const, label: 'Sponsors', icon: <Handshake className="h-4 w-4" />, adminOnly: true },
        { id: 'supercup' as const, label: 'Co-Ed Super Cup', icon: <GitBranch className="h-4 w-4" />, adminOnly: true },
        { id: 'referee' as const, label: 'Ref Scorekeeper', icon: <ShieldCheck className="h-4 w-4" />, adminOnly: false },
      ],
    },
    {
      label: 'Organization',
      items: [
        { id: 'venues' as const, label: 'Cities & Fields', icon: <MapPin className="h-4 w-4" />, adminOnly: true, badge: db.venues.length },
        { id: 'staff' as const, label: 'Staff & Partners', icon: <Handshake className="h-4 w-4" />, adminOnly: true },
      ],
    },
    {
      label: 'Community',
      items: [
        { id: 'community' as const, label: 'Community Controls', icon: <Megaphone className="h-4 w-4" />, adminOnly: true },
      ],
    },
    {
      label: 'Finance & Growth',
      items: [
        { id: 'payments' as const, label: 'Fee Ledger', icon: <DollarSign className="h-4 w-4" />, adminOnly: true },
        { id: 'ops' as const, label: 'Promos & Suspensions', icon: <Megaphone className="h-4 w-4" />, adminOnly: true },
        { id: 'customizer' as const, label: 'Brand Customizer', icon: <Palette className="h-4 w-4" />, adminOnly: true },
      ],
    },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.adminOnly || authRole === 'admin'),
    }))
    .filter((group) => group.items.length > 0);

  // Champions Cup Local Controls
  const [cupName, setCupName] = useState(db.championsCup.name);
  const [cupSeasonLabel, setCupSeasonLabel] = useState(db.championsCup.seasonLabel);
  const [cupBonusPrize, setCupBonusPrize] = useState(db.championsCup.bonusPrizeText);
  const [cupScores, setCupScores] = useState<Record<string, { home: number; away: number }>>({});

  // Referee Scorekeeper State
  const scheduledMatches = useMemo(
    () =>
      db.matches.filter(
        (m) => m.status === 'Scheduled' && m.scheduleAlertStatus !== 'Cancelled'
      ),
    [db.matches]
  );
  const [selectedMatchId, setSelectedMatchId] = useState<string>(scheduledMatches[0]?.id || '');
  const [homeScore, setHomeScore] = useState<number>(0);
  const [awayScore, setAwayScore] = useState<number>(0);
  const [events, setEvents] = useState<MatchEvent[]>([]);
  const [eventPlayerId, setEventPlayerId] = useState<string>('');
  const [eventType, setEventType] = useState<MatchEvent['type']>('Goal');
  const [loanAppearanceIds, setLoanAppearanceIds] = useState<string[]>([]);

  // Visual Site Customizer State
  const [brandName, setBrandName] = useState(db.brand.siteName);
  const [brandTagline, setBrandTagline] = useState(db.brand.tagline);
  const [brandAbout, setBrandAbout] = useState(db.brand.aboutText);
  const [brandRules, setBrandRules] = useState(db.brand.rulesSummary);
  const [brandWaiverDocumentUrl, setBrandWaiverDocumentUrl] = useState(db.brand.waiverDocumentUrl || '');
  const [brandWaiverDocumentName, setBrandWaiverDocumentName] = useState(db.brand.waiverDocumentName || '');
  const [brandBannerEnabled, setBrandBannerEnabled] = useState(db.brand.bannerEnabled);
  const [brandBannerText, setBrandBannerText] = useState(db.brand.bannerText);
  const [imageUploading, setImageUploading] = useState(false);
  const [waiverUploading, setWaiverUploading] = useState(false);
  const [waiverUploadStatus, setWaiverUploadStatus] = useState('');

  // League Builder & Profit Estimator State (Blank Launch: Manual venue/city entry; $250 Solo / $2,500 Team defaults)
  const [editLeagueId, setEditLeagueId] = useState<string>(db.leagues[0]?.id || '');
  const [expandedEditLeagueId, setExpandedEditLeagueId] = useState<string>('');
  const [leagueDrafts, setLeagueDrafts] = useState<Record<string, Record<string, string | number | boolean>>>({});
  const [leagueSearch, setLeagueSearch] = useState('');
  const [showNewLeagueForm, setShowNewLeagueForm] = useState(false);
  const [newLeagueName, setNewLeagueName] = useState('');
  const [newLeagueCity, setNewLeagueCity] = useState('');
  const [newLeagueRegion, setNewLeagueRegion] = useState('');
  const [newLeagueCountry, setNewLeagueCountry] = useState('');
  const [newLeagueVenueName, setNewLeagueVenueName] = useState('');
  const [newLeagueVenueAddress, setNewLeagueVenueAddress] = useState('');
  const [newLeagueIndoorOutdoor, setNewLeagueIndoorOutdoor] = useState<Venue['indoorOutdoor']>('Outdoor Turf');
  const [newLeagueVenueFields, setNewLeagueVenueFields] = useState('Turf 1, Turf 2');
  const [newLeagueImageUrl, setNewLeagueImageUrl] = useState('');
  const [newLeagueDescription, setNewLeagueDescription] = useState('');
  const [newLeagueRules, setNewLeagueRules] = useState('');
  const [newLeagueManagedByBallOut, setNewLeagueManagedByBallOut] = useState(true);
  const [newLeagueHostEmail, setNewLeagueHostEmail] = useState('');
  const [newLeagueHostSocialUrl, setNewLeagueHostSocialUrl] = useState('');
  const [newLeagueType, setNewLeagueType] = useState<LeagueType>('League');
  const [newTournamentEventFormat, setNewTournamentEventFormat] =
    useState<TournamentEventFormat>('standard');
  const [newLeagueRegistrationAudience, setNewLeagueRegistrationAudience] =
    useState<RegistrationAudience>('teams-and-free-agents');
  const [newCompetitionStructure, setNewCompetitionStructure] = useState<CompetitionStructure>('league-only');
  const [newKnockoutTeamCount, setNewKnockoutTeamCount] = useState(4);
  const [newLeagueDay, setNewLeagueDay] = useState<League['dayOfWeek']>('Sunday');
  const [newLeagueFormat, setNewLeagueFormat] = useState<LeagueFormat>('7v7');
  const [newLeagueDivision, setNewLeagueDivision] = useState<LeagueDivision>('Co-Ed');
  const [newLeagueSkill, setNewLeagueSkill] = useState<SkillLevel>('Competitive');
  const [newLeagueMinPlayers, setNewLeagueMinPlayers] = useState(7);
  const [newLeagueFeeTeam, setNewLeagueFeeTeam] = useState(2500);
  const [newLeagueFeeSolo, setNewLeagueFeeSolo] = useState(250);
  const [newLeagueMaxTeams, setNewLeagueMaxTeams] = useState(10);
  const [newLeagueMaxPlayers, setNewLeagueMaxPlayers] = useState(14);
  const [newLeaguePickupGoalkeeperCap, setNewLeaguePickupGoalkeeperCap] = useState('2');
  const [newLeaguePickupOutfieldCap, setNewLeaguePickupOutfieldCap] = useState('12');
  const [newLeagueRosterCap, setNewLeagueRosterCap] = useState(11);
  const [newLeagueGameWeeks, setNewLeagueGameWeeks] = useState(15);
  const [newLeagueGamesPerWeek, setNewLeagueGamesPerWeek] = useState<1 | 2>(1);
  const [newLeagueStartDate, setNewLeagueStartDate] = useState('Kickoff Date TBD');
  const [newLeagueTimeWindow, setNewLeagueTimeWindow] = useState('3:00 PM – 9:00 PM');
  const [newTournamentEventDatesText, setNewTournamentEventDatesText] = useState('');
  const [newLeaguePrizeText, setNewLeaguePrizeText] = useState('Cash Prize ($500 – $1,000+)');

  // Profit Calculator inputs
  const [calcTurfHourly, setCalcTurfHourly] = useState(140);
  const [calcHoursPerWeek, setCalcHoursPerWeek] = useState(3);
  const [calcRefPerGame, setCalcRefPerGame] = useState(35);
  const [calcPlannedPrize, setCalcPlannedPrize] = useState(750);

  const normalizedLeagueSearch = leagueSearch.trim().toLowerCase();
  const visibleLeagues = db.leagues.filter((league) => {
    if (!normalizedLeagueSearch) return true;
    const venue = db.venues.find((item) => item.id === league.venueId);
    const leagueTeams = db.teams.filter((team) => team.leagueId === league.id);
    return [
      league.name,
      league.leagueType,
      league.status,
      league.city,
      league.region,
      league.country,
      league.locationName,
      league.sport,
      league.division,
      league.format,
      league.hostOrganizationName,
      league.description,
      venue?.name,
      venue?.city,
      venue?.region,
      venue?.country,
      ...leagueTeams.flatMap((team) => [team.name, team.tag, team.captainName]),
      String(leagueTeams.length),
      String(league.maxTeams),
    ].some((value) => value?.toLowerCase().includes(normalizedLeagueSearch));
  });

  // Staff & Partner states
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<StaffMember['role']>('COO');
  const [staffPerms, setStaffPerms] = useState('League Ops, Manage Schedules');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newOwnAdminPassword, setNewOwnAdminPassword] = useState('');
  const [confirmOwnAdminPassword, setConfirmOwnAdminPassword] = useState('');
  const [adminSecurityBusy, setAdminSecurityBusy] = useState(false);
  const [adminSecurityMessage, setAdminSecurityMessage] = useState('');
  const [ptName, setPtName] = useState('');
  const [ptCategory, setPtCategory] = useState<Partner['category']>('Local Sponsor');
  const [ptTagline, setPtTagline] = useState('');
  const [ptUrl, setPtUrl] = useState('');

  // Promo & WhatsApp Blast
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDiscountPercent, setPromoDiscountPercent] = useState(10);
  const [promoDesc, setPromoDesc] = useState('Early-Bird Pre-Season Team Discount');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoStatus, setPromoStatus] = useState('');
  const [paymentLinkAmount, setPaymentLinkAmount] = useState('');
  const [paymentLinkEmail, setPaymentLinkEmail] = useState('');
  const [paymentLinkDescription, setPaymentLinkDescription] = useState('');
  const [paymentLinkBusy, setPaymentLinkBusy] = useState(false);
  const [paymentLinkStatus, setPaymentLinkStatus] = useState('');
  const [createdPaymentLink, setCreatedPaymentLink] = useState('');
  const [copiedPaymentLink, setCopiedPaymentLink] = useState(false);
  const [blastType, setBlastType] = useState<'schedule' | 'weather' | 'spots'>('spots');
  const [copiedBlast, setCopiedBlast] = useState(false);

  // City & Venue Creator / Inline Editor
  const [newCityName, setNewCityName] = useState('');
  const [editingCity, setEditingCity] = useState<string>('');
  const [editingCityValue, setEditingCityValue] = useState<string>('');
  const [venueCity, setVenueCity] = useState('');
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [venueNeighborhood, setVenueNeighborhood] = useState('');
  const [venueIndoorOutdoor, setVenueIndoorOutdoor] = useState<Venue['indoorOutdoor']>('Outdoor Turf');
  const [venueSurface, setVenueSurface] = useState('Synthetic Turf');
  const [venueFieldsText, setVenueFieldsText] = useState('Turf 1, Turf 2');
  const [editingVenueId, setEditingVenueId] = useState<string>('');
  const [venueDraft, setVenueDraft] = useState<Partial<Venue> & { fieldsText?: string }>({});

  // Match & Team Inline Edit Drafts
  const [matchDrafts, setMatchDrafts] = useState<Record<string, { fieldNumber: string; scheduledDate: string; scheduledTime: string }>>({});
  const [matchAlertDrafts, setMatchAlertDrafts] = useState<
    Record<
      string,
      {
        action: 'Cancelled' | 'Delayed';
        message: string;
        scheduledDate: string;
        scheduledTime: string;
        fieldNumber: string;
      }
    >
  >({});
  const [editingTeamId, setEditingTeamId] = useState<string>('');
  const [teamDraft, setTeamDraft] = useState<{ name: string; totalFee: number; amountPaid: number }>({
    name: '',
    totalFee: 2500,
    amountPaid: 0,
  });
  const [rosterLeagueId, setRosterLeagueId] = useState(db.leagues[0]?.id || '');
  const [rosterTeamId, setRosterTeamId] = useState(
    db.teams.find((team) => team.leagueId === db.leagues[0]?.id)?.id || ''
  );
  const [rosterPlayerName, setRosterPlayerName] = useState('');
  const [rosterPlayerEmail, setRosterPlayerEmail] = useState('');
  const [rosterPlayerGender, setRosterPlayerGender] = useState<'Male' | 'Female'>(
    db.leagues[0]?.division === 'Female' ? 'Female' : 'Male'
  );
  const [rosterPlayerPosition, setRosterPlayerPosition] = useState<Player['position']>('MID');
  const [rosterNotice, setRosterNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [removingParticipantId, setRemovingParticipantId] = useState('');
  const [participantPendingRemoval, setParticipantPendingRemoval] = useState<Player | null>(null);
  const [teamPendingRemoval, setTeamPendingRemoval] = useState<Team | null>(null);
  const [deletingTeamId, setDeletingTeamId] = useState('');
  const participantCancelButtonRef = useRef<HTMLButtonElement>(null);
  const [adminTeamLeagueId, setAdminTeamLeagueId] = useState(db.leagues[0]?.id || '');
  const [adminTeamName, setAdminTeamName] = useState('');
  const [adminTeamCaptainName, setAdminTeamCaptainName] = useState('');
  const [adminTeamCaptainEmail, setAdminTeamCaptainEmail] = useState('');
  const [adminTeamCaptainGender, setAdminTeamCaptainGender] = useState<'Male' | 'Female'>(
    db.leagues[0]?.division === 'Female' ? 'Female' : 'Male'
  );
  const [adminTeamCaptainPosition, setAdminTeamCaptainPosition] =
    useState<Player['position']>('MID');

  useEffect(() => {
    if (!participantPendingRemoval) return;
    if (!removingParticipantId) participantCancelButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !removingParticipantId) {
        setParticipantPendingRemoval(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [participantPendingRemoval, removingParticipantId]);

  const handleChangeAdminPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setAdminSecurityBusy(true);
    setAdminSecurityMessage('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with your admin account before changing its password.');
      const response = await fetch('/api/admin/account/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword: currentAdminPassword,
          newPassword: newOwnAdminPassword,
          confirmPassword: confirmOwnAdminPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not change your admin password.');
      setCurrentAdminPassword('');
      setNewOwnAdminPassword('');
      setConfirmOwnAdminPassword('');
      setAdminSecurityMessage(data.message || 'Your admin password has been updated.');
    } catch (error) {
      setAdminSecurityMessage(error instanceof Error ? error.message : 'Could not change your admin password.');
    } finally {
      setAdminSecurityBusy(false);
    }
  };

  const handleGrantAdminAccess = async (event: React.FormEvent) => {
    event.preventDefault();
    setAdminSecurityBusy(true);
    setAdminSecurityMessage('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with your admin account before granting access.');
      const response = await fetch('/api/admin/accounts/grant-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newAdminName,
          email: newAdminEmail,
          password: newAdminPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not grant admin access.');
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      setAdminSecurityMessage(
        `${data.message} Share the password securely and ask them to change it after signing in.`
      );
    } catch (error) {
      setAdminSecurityMessage(error instanceof Error ? error.message : 'Could not grant admin access.');
    } finally {
      setAdminSecurityBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setBusy(true);
    try {
      const user = await account.signIn(adminEmail.trim(), adminPassword);
      setAdminPassword('');
      if (user.role !== 'admin') {
        setAuthError('This account does not have administrator access.');
        return;
      }
      setAdminEmail('');
      navigateSection(initialSection);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not sign in to the admin console.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminAddRosterPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    setRosterNotice(null);
    if (!account.isSignedIn || !account.emailVerified) {
      setRosterNotice({
        type: 'error',
        message: 'Sign in with a verified database administrator account to add roster players.',
      });
      account.openSignIn();
      return;
    }

    setBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Your database sign-in session is unavailable. Sign in again.');
      const response = await fetch('/api/admin/rosters', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          leagueId: rosterLeagueId,
          teamId: rosterTeamId,
          name: rosterPlayerName,
          email: rosterPlayerEmail,
          gender: rosterPlayerGender,
          position: rosterPlayerPosition,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not add this player to the roster.');
      onDatabaseUpdate(data);
      setRosterPlayerName('');
      setRosterPlayerEmail('');
      setRosterNotice({
        type: 'success',
        message: `${rosterPlayerName.trim()} was added to ${rosterManagerTeam?.name}. Payment and waiver remain incomplete.`,
      });
    } catch (error) {
      setRosterNotice({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not add this player to the roster.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAdminCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setRosterNotice(null);
    if (!account.isSignedIn || !account.emailVerified) {
      setRosterNotice({
        type: 'error',
        message: 'Sign in with a verified database administrator account to create a team.',
      });
      account.openSignIn();
      return;
    }

    setBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Your database sign-in session is unavailable. Sign in again.');
      const response = await fetch('/api/admin/teams', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          leagueId: adminTeamLeagueId,
          teamName: adminTeamName,
          captainName: adminTeamCaptainName,
          captainEmail: adminTeamCaptainEmail,
          gender: adminTeamCaptainGender,
          position: adminTeamCaptainPosition,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create this team.');
      onDatabaseUpdate(data.db);
      setRosterLeagueId(adminTeamLeagueId);
      setRosterTeamId(data.team.id);
      setAdminTeamName('');
      setAdminTeamCaptainName('');
      setAdminTeamCaptainEmail('');
      setRosterNotice({
        type: 'success',
        message: `Created ${data.team.name} in ${adminTeamLeague?.name || 'the selected league'} and added ${data.captain.name} (${data.captain.email}) as captain. ${
          data.team.totalFee > 0 ? 'The team fee is unpaid.' : 'No team fee is due.'
        } The waiver is unsigned.`,
      });
    } catch (error) {
      setRosterNotice({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not create this team.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAdminDeleteTeam = async (team: Team) => {
    setDeletingTeamId(team.id);
    setRosterNotice(null);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Your database sign-in session is unavailable. Sign in again.');
      const response = await fetch(`/api/admin/teams/${encodeURIComponent(team.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not delete this team.');
      onDatabaseUpdate(data.db);
      setTeamPendingRemoval(null);
      setRosterTeamId('');
      setRosterNotice({
        type: 'success',
        message: `${team.name} and its roster were deleted.`,
      });
    } catch (error) {
      setRosterNotice({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not delete this team.',
      });
    } finally {
      setDeletingTeamId('');
    }
  };

  const handleAdminRemoveParticipant = async (player: Player) => {
    setRemovingParticipantId(player.id);
    setRosterNotice(null);
    try {
      const token = await account.getToken();
      if (!token) {
        account.openSignIn();
        throw new Error('Sign in with a verified administrator account to remove participants.');
      }
      const response = await fetch(
        `/api/admin/leagues/${encodeURIComponent(player.leagueId)}/participants/${encodeURIComponent(player.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not remove this participant.');
      onDatabaseUpdate(result.db);
      setParticipantPendingRemoval(null);
      setRosterNotice({
        type: 'success',
        message: `${player.name} was removed from ${rosterManagerLeague?.name || 'the competition'}.${result.waitlistNotification === 'sent' ? ' The next eligible pickup waitlist player was emailed.' : result.waitlistNotification === 'not-configured' ? ' SMTP is not configured, so no waitlist email was sent.' : result.waitlistNotification === 'failed' ? ' The waitlist email failed; review server logs.' : ''}`,
      });
    } catch (error) {
      setRosterNotice({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not remove this participant.',
      });
    } finally {
      setRemovingParticipantId('');
    }
  };


  const activeMatch =
    scheduledMatches.find((m) => m.id === selectedMatchId) || scheduledMatches[0];
  const activeMatchLeague = activeMatch
    ? db.leagues.find((l) => l.id === activeMatch.leagueId)
    : undefined;

  const getMatchSquad = (teamId: string): Player[] => {
    const base = db.players.filter((p) => p.teamId === teamId);
    const activeLoansIn = db.transfers.filter(
      (tr) =>
        tr.kind === 'loan' &&
        tr.status === 'Active' &&
        tr.borrowingTeamId === teamId &&
        (tr.gamesRemaining ?? 0) > 0
    );
    const loanedPlayers = activeLoansIn.flatMap((ln) =>
      (ln.loanPlayerIds || [])
        .map((pid) => db.players.find((p) => p.id === pid))
        .filter(Boolean) as Player[]
    );
    return [...base, ...loanedPlayers];
  };

  const homeSquad = activeMatch ? getMatchSquad(activeMatch.homeTeamId) : [];
  const awaySquad = activeMatch ? getMatchSquad(activeMatch.awayTeamId) : [];
  const editLeague = db.leagues.find((l) => l.id === editLeagueId) || db.leagues[0];

  const profitEst = computeProfitEstimate({
    turfHourlyCost: calcTurfHourly,
    hoursPerGameWeek: calcHoursPerWeek,
    gameWeeks: newLeagueGameWeeks,
    refCostPerGame: calcRefPerGame,
    numTeams: newLeagueMaxTeams,
    entryFeeTeam: newLeagueFeeTeam,
    plannedCashPrize: calcPlannedPrize,
  });

  const suspendedPlayers = db.players.filter((p) => p.suspendedNextMatch);
  const rosterManagerLeague = db.leagues.find((league) => league.id === rosterLeagueId);
  const adminTeamLeague = db.leagues.find((league) => league.id === adminTeamLeagueId);
  const rosterManagerTeams = db.teams.filter((team) => team.leagueId === rosterLeagueId);
  const rosterManagerTeam = rosterManagerTeams.find((team) => team.id === rosterTeamId);
  const rosterManagerPlayers = db.players.filter(
    (player) => player.teamId === rosterTeamId && player.leagueId === rosterLeagueId
  );
  const rosterLeagueParticipants = db.players
    .filter((player) => player.leagueId === rosterLeagueId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const rosterGenderOptions: Array<'Male' | 'Female'> =
    rosterManagerLeague?.division === 'Male'
      ? ['Male']
      : rosterManagerLeague?.division === 'Female'
        ? ['Female']
        : ['Male', 'Female'];
  const adminTeamGenderOptions: Array<'Male' | 'Female'> =
    adminTeamLeague?.division === 'Male'
      ? ['Male']
      : adminTeamLeague?.division === 'Female'
        ? ['Female']
        : ['Male', 'Female'];

  const blastTemplate =
    blastType === 'schedule'
      ? `⚽ ${db.brand.siteName} SCHEDULE DROP: ${editLeague?.name || 'League'} fixtures are live! Check your match time, turf field, and kit colors in the Clubhouse before kickoff.`
      : blastType === 'weather'
      ? `🌧️ ${db.brand.siteName} WEATHER / FIELD UPDATE: Matches at ${editLeague?.locationName || 'the turf'} are ON AS SCHEDULED. Bring turf shoes and check the Opponent Lobby for updates.`
      : `🏆 ${db.brand.siteName} OPEN SPOTS: Limited spots left in ${editLeague?.name || 'our cash league'} (${editLeague?.customPrizeText || '$500–$1,000+ Cash Prize'}). Register at ${window.location.origin} with code EARLY50 for $50 off!`;

  const handleSubmitMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    setBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account to submit an official result.');
      const res = await fetch(`/api/matches/${activeMatch.id}/submit-result`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          homeScore,
          awayScore,
          events,
          loanAppearancePlayerIds: loanAppearanceIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onDatabaseUpdate(data);
      setEvents([]);
      setHomeScore(0);
      setAwayScore(0);
      setLoanAppearanceIds([]);
      setStatusMsg('Official match score logged. Standings, cards, suspensions & 4-game loan counters updated.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Score submit error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const token = await account.getToken();
      if (!token) {
        account.openSignIn();
        throw new Error('Sign in with the administrator account to save site settings.');
      }
      const res = await fetch('/api/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          siteName: brandName,
          tagline: brandTagline,
          aboutText: brandAbout,
          rulesSummary: brandRules,
          waiverDocumentUrl: brandWaiverDocumentUrl,
          waiverDocumentName: brandWaiverDocumentName,
          bannerEnabled: brandBannerEnabled,
          bannerText: brandBannerText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save site settings.');
      onDatabaseUpdate(data);
      setStatusMsg('Site branding, waiver document, and descriptions updated live.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not save site settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyColorSwatch = async (primaryColor: string, accentColor: string) => {
    try {
      const token = await account.getToken();
      if (!token) {
        account.openSignIn();
        throw new Error('Sign in with the administrator account to update brand colors.');
      }
      const res = await fetch('/api/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ primaryColor, accentColor }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update brand colors.');
      onDatabaseUpdate(data);
      setStatusMsg('Brand color palette updated live.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not update brand colors.');
    }
  };

  const waitlistNotificationMessage = (notification?: {
    status?: string;
    sent?: number;
    failed?: number;
  }) => {
    if (!notification || notification.status === 'none') return '';
    if (notification.status === 'not-configured') {
      return ' Waitlist email alerts were not sent because SMTP is not configured.';
    }
    if (notification.failed) {
      return ` Waitlist emails: ${notification.sent || 0} sent, ${notification.failed} failed; check server logs.`;
    }
    return ` Notified ${notification.sent || 0} waitlist subscriber(s).`;
  };
  const capacityWaitlistNotificationMessage = (status?: string) => {
    if (!status || status === 'none') return '';
    if (status === 'sent') return ' The next eligible capacity-waitlist participant was emailed.';
    if (status === 'not-configured') return ' SMTP is not configured, so no capacity-waitlist email was sent.';
    if (status === 'failed') return ' The capacity-waitlist email failed; review server logs and retry after correcting SMTP.';
    return '';
  };

  const communityPosts = db.newsPosts || [];

  const handleSaveCommunitySettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      communityRetentionDays > 0 &&
      communityRetentionDays !== (db.communityRetentionDays ?? 0) &&
      !window.confirm(
        `Apply the ${communityRetentionDays}-week retention policy? Community messages and polls older than this period will be removed. Clubhouse polls will not be affected.`
      )
    ) {
      return;
    }

    setCommunityBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account to update Community settings.');
      const response = await fetch('/api/admin/community/retention', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          retentionDays: communityRetentionDays,
          postingMode: communityPostingMode,
        }),
      });
      const data = (await response.json()) as LeagueDatabase & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not save Community retention settings.');
      onDatabaseUpdate(data);
      setStatusMsg(
        `Community posting is set to ${communityPostingMode === 'everyone' ? 'everyone' : 'administrators only'}. ${
          communityRetentionDays === 0
            ? 'Messages and polls will be kept until an admin resets them.'
            : `Messages and polls will be removed after ${communityRetentionDays === 7 ? '1 week' : '2 weeks'}.`
        }`
      );
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not save Community settings.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleResetCommunity = async () => {
    if (communityPosts.length === 0) {
      setStatusMsg('There are no Community messages or polls to reset.');
      return;
    }
    if (
      !window.confirm(
        `Permanently delete all ${communityPosts.length} Community messages and polls? Clubhouse polls will not be affected.`
      )
    ) {
      return;
    }

    setCommunityBusy(true);
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account to reset Community content.');
      const response = await fetch('/api/admin/community/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await response.json()) as LeagueDatabase & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not reset Community content.');
      onDatabaseUpdate(data);
      setStatusMsg('All Community messages and polls were reset. Clubhouse polls were not changed.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not reset Community content.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handlePatchLeague = async (lid: string, patch: Record<string, unknown>) => {
    const token = await account.getToken();
    if (!token) {
      account.openSignIn();
      setStatusMsg('Your sign-in session has expired. Sign in again before updating this league.');
      return;
    }
    const res = await fetch(`/api/leagues/${lid}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (res.ok) {
      onDatabaseUpdate(data.db);
      setStatusMsg(
        `League & field configuration updated live.${waitlistNotificationMessage(data.waitlistNotification)}${capacityWaitlistNotificationMessage(data.capacityWaitlistNotification)}`
      );
    } else {
      setStatusMsg(data.error || 'Could not update league');
    }
  };

  const uploadLeagueImage = async (file: File): Promise<string> => {
    const supportedTypes = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/avif',
      'image/bmp',
    ];
    if (!supportedTypes.includes(file.type)) {
      throw new Error('Choose a JPEG, PNG, WebP, GIF, AVIF, or BMP image.');
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      throw new Error('Choose an image smaller than 5 MB.');
    }

    const token = await account.getToken();
    if (!token) {
      account.openSignIn();
      throw new Error('Sign in with the administrator account to upload an image.');
    }
    const response = await fetch('/api/admin/league-images', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': file.type,
      },
      body: file,
    });
    const data = (await response.json()) as { imageUrl?: string; error?: string };
    if (!response.ok || !data.imageUrl) {
      throw new Error(data.error || 'Could not upload the image.');
    }
    return data.imageUrl;
  };

  const handleWaiverDocumentUpload = async (file: File) => {
    setWaiverUploading(true);
    setWaiverUploadStatus('');
    try {
      if (!file.name.toLowerCase().endsWith('.pdf') || (file.type && file.type !== 'application/pdf')) {
        throw new Error('Choose a PDF waiver document.');
      }
      if (file.size === 0 || file.size > 10 * 1024 * 1024) {
        throw new Error('Choose a PDF smaller than 10 MB.');
      }
      const token = await account.getToken();
      if (!token) {
        account.openSignIn();
        throw new Error('Sign in with the administrator account to upload a waiver.');
      }
      const response = await fetch('/api/admin/waiver-documents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/pdf',
        },
        body: file,
      });
      const data = (await response.json()) as { documentUrl?: string; error?: string };
      if (!response.ok || !data.documentUrl) {
        throw new Error(data.error || 'Could not upload the waiver document.');
      }
      setBrandWaiverDocumentUrl(data.documentUrl);
      setBrandWaiverDocumentName(file.name.replace(/[\u0000-\u001f]/g, '').slice(0, 120));
      setWaiverUploadStatus('PDF uploaded. Save Brand & Site Text Live to publish it.');
    } catch (error) {
      setWaiverUploadStatus(error instanceof Error ? error.message : 'Could not upload the waiver document.');
    } finally {
      setWaiverUploading(false);
    }
  };

  const handleProgramImageUpload = async (
    file: File,
    applyImageUrl: (imageUrl: string) => void
  ) => {
    setImageUploading(true);
    try {
      applyImageUrl(await uploadLeagueImage(file));
      setStatusMsg('Image uploaded. Save the program to apply it.');
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not upload the image.');
    } finally {
      setImageUploading(false);
    }
  };

  const openEditEverything = (lg: League) => {
    if (expandedEditLeagueId === lg.id) {
      setExpandedEditLeagueId('');
      return;
    }
    const ven = db.venues.find((v) => v.id === lg.venueId);
    setLeagueDrafts((prev) => ({
      ...prev,
      [lg.id]: {
        name: lg.name,
        city: lg.city || ven?.city || '',
        region: lg.region || ven?.region || '',
        country: lg.country || ven?.country || '',
        venueName: ven?.name || lg.locationName.split('·').pop()?.trim() || '',
        venueAddress: ven?.address || '',
        indoorOutdoor: ven?.indoorOutdoor || 'Outdoor Turf',
        venueFields: (ven?.fields || ['Turf 1']).join(', '),
        description: lg.description || '',
        rulesSummary: lg.rulesSummary || '',
        managedByBallOut: lg.managedByBallOut !== false,
        hostEmail: lg.hostEmail || String(account.email || ''),
        hostSocialUrl: lg.hostSocialUrl || '',
        leagueType: lg.leagueType,
        tournamentEventFormat: lg.tournamentEventFormat || 'standard',
        registrationAudience: lg.registrationAudience || 'teams-and-free-agents',
        competitionStructure: lg.competitionStructure || (lg.leagueType === 'Tournament' ? 'knockout-only' : 'league-only'),
        knockoutTeamCount: lg.knockoutTeamCount ?? 4,
        tournamentEventDatesText: (lg.tournamentEventDates || []).join('\n'),
        status: lg.status,
        dayOfWeek: lg.dayOfWeek,
        format: lg.format,
        division: lg.division,
        skillLevel: lg.skillLevel,
        entryFeeTeam: lg.entryFeeTeam,
        entryFeeSolo: lg.entryFeeSolo,
        maxTeams: lg.maxTeams,
        maxPlayers:
          lg.maxPlayers ??
          Math.max(14, db.players.filter((player) => player.leagueId === lg.id).length),
        pickupGoalkeeperCap: lg.pickupGoalkeeperCap ?? '',
        pickupOutfieldCap: lg.pickupOutfieldCap ?? '',
        gameWeeks: lg.gameWeeks,
        gamesPerWeek: lg.gamesPerWeek,
        gameDurationMins: lg.gameDurationMins,
        playoffMinGames: lg.playoffMinGames,
        transferWindowOpenWeek: lg.transferWindowOpenWeek ?? 1,
        transferDeadlineWeek: lg.transferDeadlineWeek,
        transferExtensionWeeks: lg.transferExtensionWeeks ?? 1,
        startDate: lg.startDate,
        matchTimeWindow: lg.matchTimeWindow || '7:00 PM – 10:00 PM',
        customPrizeText: lg.customPrizeText,
        imageUrl: lg.imageUrl,
        rosterMaxCap: lg.rosterMaxCap || 11,
        minPlayersToConfirm: lg.minPlayersToConfirm ?? 7,
        coedMaleCap: lg.coedMaleCap ?? 7,
        coedFemaleCap: lg.coedFemaleCap ?? 4,
        autoFlipEnabled: lg.autoFlipEnabled ?? false,
        deadlineHoursRemaining: lg.deadlineHoursRemaining ?? 72,
        dynamicPrizeScaling: lg.dynamicPrizeScaling,
        isPlayoffsActive: lg.isPlayoffsActive,
        rosterLocked: lg.rosterLocked,
        requireAdminTransferSignOff: lg.requireAdminTransferSignOff,
      },
    }));
    setExpandedEditLeagueId(lg.id);
  };

  const updateLeagueDraftField = (lid: string, key: string, val: string | number | boolean) => {
    setLeagueDrafts((prev) => ({
      ...prev,
      [lid]: {
        ...(prev[lid] || {}),
        [key]: val,
      },
    }));
  };

  const handlePatchMatch = async (m: Match) => {
    const draft = matchDrafts[m.id];
    if (!draft) return;
    try {
      const res = await fetch(`/api/matches/${m.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update this fixture.');
      onDatabaseUpdate(data);
      setStatusMsg(`Updated fixture: ${m.homeTeamName} vs ${m.awayTeamName} (${draft.fieldNumber}).`);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not update this fixture.');
    }
  };

  const handleScheduleAlert = async (
    match: Match,
    draft: {
      action: 'Cancelled' | 'Delayed';
      message: string;
      scheduledDate: string;
      scheduledTime: string;
      fieldNumber: string;
    }
  ) => {
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with an administrator account to send match alerts.');
      const response = await fetch(`/api/admin/matches/${match.id}/schedule-alert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(draft),
      });
      const result = await response.json();
      if (result.db) onDatabaseUpdate(result.db);
      if (!response.ok) throw new Error(result.error || 'Could not update the match schedule.');
      setStatusMsg(
        `${draft.action === 'Cancelled' ? 'Match cancelled' : 'Match delayed'}; emailed ${result.notification?.delivered ?? 0} participant(s).`
      );
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not update the match schedule.');
    }
  };

  return { db, onDatabaseUpdate, React, useEffect, useMemo, useRef, useState, ShieldCheck, Lock, Eye, EyeOff, CheckCircle2, AlertTriangle, Plus, Calendar, Send, DollarSign, CreditCard, FastForward, LogOut, Copy, Palette, Calculator, Megaphone, UserPlus, Handshake, Tag, Trophy, GitBranch, Edit3, Trash2, MapPin, Save, ExternalLink, KeyRound, Menu, PanelLeftClose, PanelLeftOpen, Search, X, calculateSeasonDurationLabel, checkCoEdTeamCompliance, computeChampionsCupSeeds, computeDynamicPrizeDisplay, computeMatchClockBreakdown, computeProfitEstimate, getPlayerEligibilityForMatch, isPickupTournamentFormat, SignInButton, useAppAuth, PlatformHostManagement, StandardModal, notifyToastFromMessage, account, authRole, adminEmail, setAdminEmail, adminPassword, setAdminPassword, adminPasswordVisible, setAdminPasswordVisible, authError, setAuthError, mobileSidebarOpen, setMobileSidebarOpen, adminSidebarCollapsed, setAdminSidebarCollapsed, venueUtilization, section, setSection, communityRetentionDays, setCommunityRetentionDays, communityPostingMode, setCommunityPostingMode, communityBusy, setCommunityBusy, navigateSection, busy, setBusy, setStatusMsg, chargingLeagueId, setChargingLeagueId, balanceDueDateDrafts, setBalanceDueDateDrafts, savingBalanceDueDateLeagueId, setSavingBalanceDueDateLeagueId, managerLeagueId, setManagerLeagueId, managerEmail, setManagerEmail, leagueManagers, setLeagueManagers, managerActionId, setManagerActionId, managerPasswordDrafts, setManagerPasswordDrafts, hostingPlansDraft, setHostingPlansDraft, hostingFeaturesDraft, setHostingFeaturesDraft, savingHostingPlans, setSavingHostingPlans, handleSaveHostingPlans, updateHostingPlan, updateHostingFeature, navigationGroups, cupName, setCupName, cupSeasonLabel, setCupSeasonLabel, cupBonusPrize, setCupBonusPrize, cupScores, setCupScores, scheduledMatches, selectedMatchId, setSelectedMatchId, homeScore, setHomeScore, awayScore, setAwayScore, events, setEvents, eventPlayerId, setEventPlayerId, eventType, setEventType, loanAppearanceIds, setLoanAppearanceIds, brandName, setBrandName, brandTagline, setBrandTagline, brandAbout, setBrandAbout, brandRules, setBrandRules, brandWaiverDocumentUrl, setBrandWaiverDocumentUrl, brandWaiverDocumentName, setBrandWaiverDocumentName, brandBannerEnabled, setBrandBannerEnabled, brandBannerText, setBrandBannerText, imageUploading, setImageUploading, waiverUploading, setWaiverUploading, waiverUploadStatus, setWaiverUploadStatus, editLeagueId, setEditLeagueId, expandedEditLeagueId, setExpandedEditLeagueId, leagueDrafts, setLeagueDrafts, leagueSearch, setLeagueSearch, showNewLeagueForm, setShowNewLeagueForm, newLeagueName, setNewLeagueName, newLeagueCity, setNewLeagueCity, newLeagueRegion, setNewLeagueRegion, newLeagueCountry, setNewLeagueCountry, newLeagueVenueName, setNewLeagueVenueName, newLeagueVenueAddress, setNewLeagueVenueAddress, newLeagueIndoorOutdoor, setNewLeagueIndoorOutdoor, newLeagueVenueFields, setNewLeagueVenueFields, newLeagueImageUrl, setNewLeagueImageUrl, newLeagueDescription, setNewLeagueDescription, newLeagueRules, setNewLeagueRules, newLeagueManagedByBallOut, setNewLeagueManagedByBallOut, newLeagueHostEmail, setNewLeagueHostEmail, newLeagueHostSocialUrl, setNewLeagueHostSocialUrl, newLeagueType, setNewLeagueType, newTournamentEventFormat, setNewTournamentEventFormat, newLeagueRegistrationAudience, setNewLeagueRegistrationAudience, newCompetitionStructure, setNewCompetitionStructure, newKnockoutTeamCount, setNewKnockoutTeamCount, newLeagueDay, setNewLeagueDay, newLeagueFormat, setNewLeagueFormat, newLeagueDivision, setNewLeagueDivision, newLeagueSkill, setNewLeagueSkill, newLeagueMinPlayers, setNewLeagueMinPlayers, newLeagueFeeTeam, setNewLeagueFeeTeam, newLeagueFeeSolo, setNewLeagueFeeSolo, newLeagueMaxTeams, setNewLeagueMaxTeams, newLeagueMaxPlayers, setNewLeagueMaxPlayers, newLeaguePickupGoalkeeperCap, setNewLeaguePickupGoalkeeperCap, newLeaguePickupOutfieldCap, setNewLeaguePickupOutfieldCap, newLeagueRosterCap, setNewLeagueRosterCap, newLeagueGameWeeks, setNewLeagueGameWeeks, newLeagueGamesPerWeek, setNewLeagueGamesPerWeek, newLeagueStartDate, setNewLeagueStartDate, newLeagueTimeWindow, setNewLeagueTimeWindow, newTournamentEventDatesText, setNewTournamentEventDatesText, newLeaguePrizeText, setNewLeaguePrizeText, calcTurfHourly, setCalcTurfHourly, calcHoursPerWeek, setCalcHoursPerWeek, calcRefPerGame, setCalcRefPerGame, calcPlannedPrize, setCalcPlannedPrize, normalizedLeagueSearch, visibleLeagues, staffName, setStaffName, staffEmail, setStaffEmail, staffRole, setStaffRole, staffPerms, setStaffPerms, newAdminName, setNewAdminName, newAdminEmail, setNewAdminEmail, newAdminPassword, setNewAdminPassword, currentAdminPassword, setCurrentAdminPassword, newOwnAdminPassword, setNewOwnAdminPassword, confirmOwnAdminPassword, setConfirmOwnAdminPassword, adminSecurityBusy, setAdminSecurityBusy, adminSecurityMessage, setAdminSecurityMessage, ptName, setPtName, ptCategory, setPtCategory, ptTagline, setPtTagline, ptUrl, setPtUrl, promoCodeInput, setPromoCodeInput, promoDiscountPercent, setPromoDiscountPercent, promoDesc, setPromoDesc, promoBusy, setPromoBusy, promoStatus, setPromoStatus, paymentLinkAmount, setPaymentLinkAmount, paymentLinkEmail, setPaymentLinkEmail, paymentLinkDescription, setPaymentLinkDescription, paymentLinkBusy, setPaymentLinkBusy, paymentLinkStatus, setPaymentLinkStatus, createdPaymentLink, setCreatedPaymentLink, copiedPaymentLink, setCopiedPaymentLink, blastType, setBlastType, copiedBlast, setCopiedBlast, newCityName, setNewCityName, editingCity, setEditingCity, editingCityValue, setEditingCityValue, venueCity, setVenueCity, venueName, setVenueName, venueAddress, setVenueAddress, venueNeighborhood, setVenueNeighborhood, venueIndoorOutdoor, setVenueIndoorOutdoor, venueSurface, setVenueSurface, venueFieldsText, setVenueFieldsText, editingVenueId, setEditingVenueId, venueDraft, setVenueDraft, matchDrafts, setMatchDrafts, matchAlertDrafts, setMatchAlertDrafts, editingTeamId, setEditingTeamId, teamDraft, setTeamDraft, rosterLeagueId, setRosterLeagueId, rosterTeamId, setRosterTeamId, rosterPlayerName, setRosterPlayerName, rosterPlayerEmail, setRosterPlayerEmail, rosterPlayerGender, setRosterPlayerGender, rosterPlayerPosition, setRosterPlayerPosition, rosterNotice, setRosterNotice, removingParticipantId, setRemovingParticipantId, participantPendingRemoval, setParticipantPendingRemoval, teamPendingRemoval, setTeamPendingRemoval, deletingTeamId, setDeletingTeamId, participantCancelButtonRef, adminTeamLeagueId, setAdminTeamLeagueId, adminTeamName, setAdminTeamName, adminTeamCaptainName, setAdminTeamCaptainName, adminTeamCaptainEmail, setAdminTeamCaptainEmail, adminTeamCaptainGender, setAdminTeamCaptainGender, adminTeamCaptainPosition, setAdminTeamCaptainPosition, handleChangeAdminPassword, handleGrantAdminAccess, handleAdminLogin, handleAdminAddRosterPlayer, handleAdminCreateTeam, handleAdminDeleteTeam, handleAdminRemoveParticipant, activeMatch, activeMatchLeague, getMatchSquad, homeSquad, awaySquad, editLeague, profitEst, suspendedPlayers, rosterManagerLeague, adminTeamLeague, rosterManagerTeams, rosterManagerTeam, rosterManagerPlayers, rosterLeagueParticipants, rosterGenderOptions, adminTeamGenderOptions, blastTemplate, handleSubmitMatch, handleSaveBrand, handleApplyColorSwatch, waitlistNotificationMessage, capacityWaitlistNotificationMessage, communityPosts, handleSaveCommunitySettings, handleResetCommunity, handlePatchLeague, uploadLeagueImage, handleWaiverDocumentUpload, handleProgramImageUpload, openEditEverything, updateLeagueDraftField, handlePatchMatch, handleScheduleAlert };
}

export type AdminDashboardPageScope = ReturnType<typeof useAdminDashboardState>;
