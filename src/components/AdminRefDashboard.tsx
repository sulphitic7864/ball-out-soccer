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
  TournamentEventFormat,
  Venue,
  HostingPlan,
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
import { PlatformHostManagement } from './PlatformHostManagement.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

export type AdminSection =
  | 'referee'
  | 'leagues'
  | 'supercup'
  | 'customizer'
  | 'staff'
  | 'ops'
  | 'community'
  | 'venues'
  | 'rosters'
  | 'payments'
  | 'managers'
  | 'hosts'
  | 'plans';

interface AdminRefDashboardProps {
  db: LeagueDatabase;
  initialSection: AdminSection;
  onNavigateSection: (section: AdminSection) => void;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
}

interface LeagueManagerRow {
  id: string;
  leagueId: string;
  email: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export const AdminRefDashboard: React.FC<AdminRefDashboardProps> = ({
  db,
  initialSection,
  onNavigateSection,
  onDatabaseUpdate,
}) => {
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
  const [savingHostingPlans, setSavingHostingPlans] = useState(false);
  useEffect(() => {
    setHostingPlansDraft(db.hostingPlans);
  }, [db.hostingPlans]);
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
        body: JSON.stringify({ plans: hostingPlansDraft }),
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

  if (authRole === 'none') {
    return (
      <div className="mx-auto max-w-lg px-4 sm:px-6 py-16">
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                Super Admin Console
              </h1>
              <p className="text-xs text-slate-400">
                Sign in with the email and password for your administrator account.
              </p>
            </div>
          </div>

          {account.isSignedIn && !account.isAdmin && (
            <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              Signed in as {account.email}. Host accounts use the organizer portal; only the platform owner can access this console.
            </p>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <label className="block text-xs font-medium text-slate-300">
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
              />
            </label>
            <label className="block text-xs font-medium text-slate-300">
              Password
              <div className="relative mt-1.5">
                <input
                  type={adminPasswordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 pr-11 text-sm text-white"
                />
                <button
                  type="button"
                  aria-label={adminPasswordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={adminPasswordVisible}
                  onClick={() => setAdminPasswordVisible((visible) => !visible)}
                  className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  {adminPasswordVisible ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>
            <div className="-mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => account.openPasswordReset(adminEmail)}
                className="text-sm text-slate-400 hover:text-white cursor-pointer"
              >
                Forget Password
              </button>
            </div>
            {authError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !account.isLoaded}
              className="w-full min-h-[44px] rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => account.openRegister('host')}
              className="text-sm font-semibold text-emerald-300 hover:text-emerald-200"
            >
              Create an organizer account
            </button>
            <a
              href="/"
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Return to public website
            </a>
          </div>
        </div>
      </div>
    );
  }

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

  return (
    <div className="min-h-screen">
      <div className={`mx-auto max-w-[1600px] px-4 sm:px-6 py-6 pb-24 space-y-6 transition-[margin] duration-200 lg:mx-0 ${adminSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[270px]'} lg:h-screen lg:overflow-y-auto lg:pt-0`}>
      <div className="sticky top-0 z-30 -mx-4 flex flex-col gap-4 border-b border-white/10 bg-[#090D12]/95 px-4 pb-5 pt-4 shadow-lg shadow-black/10 backdrop-blur-xl sm:-mx-6 sm:px-6 sm:flex-row sm:items-center lg:pt-6">
        <div className="flex min-w-0 items-start gap-3">
          {authRole === 'admin' && (
            <button
              type="button"
              aria-label="Open admin navigation"
              aria-expanded={mobileSidebarOpen}
              aria-controls="admin-sidebar"
              onClick={() => setMobileSidebarOpen(true)}
              className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-400">
              {authRole === 'admin' ? `Administration · ${db.brand.siteName}` : 'Match Operations'}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-0.5">
              {authRole === 'admin' ? 'Management Console' : 'Referee Console'}
            </h1>
          </div>
        </div>

      </div>

      {mobileSidebarOpen && (
        <button
          type="button"
          aria-label="Close admin navigation"
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-[60] bg-black/70 lg:hidden"
        />
      )}
      <aside
        id="admin-sidebar"
        className={`fixed inset-y-0 left-0 z-[70] flex h-screen max-h-screen w-[min(20rem,85vw)] flex-col overflow-hidden border border-white/10 bg-gradient-to-b from-[#111821] to-[#0D131A] p-4 shadow-2xl transition-all duration-200 lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:h-screen lg:max-h-none lg:rounded-none lg:border-y-0 lg:border-l-0 lg:shadow-none lg:translate-x-0 ${
          adminSidebarCollapsed ? 'lg:w-20 lg:p-2' : 'lg:w-[270px]'
        } ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="admin-sidebar-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div
            className={`flex border-b border-white/10 ${
              adminSidebarCollapsed
                ? 'items-center gap-3 px-1 pb-4 lg:flex-col lg:gap-2 lg:px-0 lg:pb-3'
                : 'items-center gap-3 px-1 pb-4'
            }`}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className={`min-w-0 ${adminSidebarCollapsed ? 'lg:hidden' : ''}`}>
              <div className="truncate text-sm font-bold text-white">{db.brand.siteName}</div>
              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Admin workspace
              </div>
            </div>
            <button
              type="button"
              aria-label={adminSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!adminSidebarCollapsed}
              aria-controls="admin-sidebar"
              title={adminSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setAdminSidebarCollapsed((collapsed) => !collapsed)}
              className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:inline-flex ${
                adminSidebarCollapsed ? '' : 'ml-auto'
              }`}
            >
              {adminSidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              aria-label="Close admin navigation"
              onClick={() => setMobileSidebarOpen(false)}
              className="ml-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <nav className="mt-5 space-y-5" aria-label="Admin sections">
            {navigationGroups.map((group) => (
              <div key={group.label}>
                <h2 className={`mb-2 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 ${adminSidebarCollapsed ? 'lg:sr-only' : ''}`}>
                  {group.label}
                </h2>
                <div className="grid grid-cols-1 gap-1.5">
                  {group.items.map((item) => {
                    const isActive = section === item.id;
                    return (
                      <a
                        key={item.id}
                        href={item.id === 'leagues' ? '/admin' : `/admin/${item.id}`}
                        aria-label={item.label}
                        aria-current={isActive ? 'page' : undefined}
                        title={adminSidebarCollapsed ? item.label : undefined}
                        onClick={(event) => {
                          event.preventDefault();
                          navigateSection(item.id);
                          setMobileSidebarOpen(false);
                        }}
                        className={`relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                          adminSidebarCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0' : ''
                        } ${
                          isActive
                            ? 'border border-emerald-400/20 bg-emerald-500/10 text-emerald-200'
                            : 'border border-transparent text-slate-400 hover:border-white/10 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        {isActive && <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-emerald-400" />}
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {item.icon}
                        </span>
                        <span className={`min-w-0 flex-1 ${adminSidebarCollapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                        {'badge' in item && item.badge !== undefined && (
                          <span className={`rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-400 ${adminSidebarCollapsed ? 'lg:hidden' : ''}`}>
                            {item.badge}
                          </span>
                        )}
                      </a>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className={`mt-5 border-t border-white/10 px-2 pt-4 ${adminSidebarCollapsed ? 'lg:px-0 lg:text-center' : ''}`}>
            <div className={`text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 ${adminSidebarCollapsed ? 'lg:hidden' : ''}`}>
              Signed in as
            </div>
            <div className={`mt-1 text-xs font-semibold capitalize text-slate-300 ${adminSidebarCollapsed ? 'lg:hidden' : ''}`}>{authRole}</div>
            <div className={`mt-4 space-y-2 border-t border-white/10 pt-4 ${adminSidebarCollapsed ? 'lg:mt-3 lg:pt-3' : ''}`}>
              <button
                type="button"
                aria-label="Unlock Cooldowns"
                title={adminSidebarCollapsed ? 'Unlock Cooldowns' : undefined}
                onClick={async () => {
                  try {
                    const response = await fetch('/api/admin/advance-cooldowns', { method: 'POST' });
                    if (!response.ok) throw new Error('Could not unlock market cooldowns.');
                    onDatabaseUpdate(await response.json());
                    setStatusMsg('All 3-day market cooldowns fast-forwarded.');
                  } catch (error) {
                    setStatusMsg(error instanceof Error ? error.message : 'Could not unlock market cooldowns.');
                  }
                }}
                className={`flex min-h-10 w-full items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-left text-xs font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white ${
                  adminSidebarCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0' : ''
                }`}
              >
                <FastForward className="h-4 w-4 text-amber-400" />
                <span className={adminSidebarCollapsed ? 'lg:hidden' : ''}>Unlock Cooldowns</span>
              </button>
              <a
                href="/"
                aria-label="View public website"
                title={adminSidebarCollapsed ? 'View public website' : undefined}
                onClick={() => setMobileSidebarOpen(false)}
                className={`flex min-h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-xs font-semibold text-slate-400 transition-colors hover:bg-white/5 hover:text-white ${
                  adminSidebarCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0' : ''
                }`}
              >
                <ExternalLink className="h-4 w-4" />
                <span className={adminSidebarCollapsed ? 'lg:hidden' : ''}>View public website</span>
              </a>
            </div>
          </div>
        </div>
        <div className={`shrink-0 border-t border-white/10 pt-3 ${adminSidebarCollapsed ? 'lg:px-0' : ''}`}>
          <button
            type="button"
            aria-label="Logout"
            title={adminSidebarCollapsed ? 'Logout' : undefined}
            onClick={async () => {
              try {
                await account.signOut();
              } catch (error) {
                setStatusMsg(error instanceof Error ? error.message : 'Could not sign out.');
              }
            }}
            className={`flex min-h-10 w-full items-center gap-2 rounded-xl border border-white/10 px-3 text-left text-xs font-semibold text-slate-300 transition-colors hover:bg-white/5 hover:text-white ${
              adminSidebarCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0' : ''
            }`}
          >
            <LogOut className="h-4 w-4" />
            <span className={adminSidebarCollapsed ? 'lg:hidden' : ''}>Logout</span>
          </button>
        </div>
      </aside>

        <div className="min-w-0 space-y-6">
      {/* 1. MOBILE REFEREE SCOREKEEPER */}
      {section === 'referee' && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Pre-Kickoff Check-In & Mobile Scorekeeper
              </h2>
              <p className="text-xs text-slate-400">
                Blocks 4-game loan parent-club locks, red-card suspensions, and playoff anti-ringers.
              </p>
            </div>
            <select
              value={activeMatch?.id || ''}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setEvents([]);
                setLoanAppearanceIds([]);
              }}
              className="min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
            >
              {scheduledMatches.map((m) => (
                <option key={m.id} value={m.id}>
                  Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName} · {m.fieldNumber}
                </option>
              ))}
            </select>
          </div>

          {!activeMatch || !activeMatchLeague ? (
            <div className="py-8 text-center text-sm text-slate-400">
              No scheduled matches pending. Generate a schedule in the Leagues tab.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-xl border border-emerald-500/25 bg-[#090D12] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-400">
                  Assigned Field: {activeMatch.fieldNumber}
                </span>
                <span className="font-mono-num text-amber-300">
                  {
                    computeMatchClockBreakdown(
                      activeMatch.scheduledTime,
                      activeMatch.firstHalfMins ?? 25,
                      activeMatch.halftimeMins ?? 5,
                      activeMatch.secondHalfMins ?? 25
                    ).timelineLabel
                  }
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { label: activeMatch.homeTeamName, teamId: activeMatch.homeTeamId, squad: homeSquad },
                  { label: activeMatch.awayTeamName, teamId: activeMatch.awayTeamId, squad: awaySquad },
                ].map((side) => (
                  <div key={side.teamId} className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-sm font-bold text-white">
                        {side.label} — Roster Check
                      </span>
                      {activeMatchLeague.division === 'Co-Ed' && (
                        <span className="text-[11px] font-semibold text-amber-300">
                          Female Rostered: {side.squad.filter((p) => p.gender === 'Female').length} (Min {db.championsCup.minFemaleOnField} on pitch)
                        </span>
                      )}
                    </div>
                    {side.squad.map((p) => {
                      const elig = getPlayerEligibilityForMatch(
                        p,
                        activeMatch,
                        side.teamId,
                        activeMatchLeague,
                        db.transfers
                      );
                      return (
                        <div key={`${side.teamId}_${p.id}`} className="flex items-center justify-between text-xs py-1">
                          <div>
                            <span className="font-semibold text-white">{p.name}</span>
                            <span className="text-slate-500 ml-1">({p.position} · {p.gamesPlayed} GP)</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {elig.eligible ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{elig.status}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                                <Lock className="h-3.5 w-3.5" />
                                <span>{elig.status}</span>
                              </span>
                            )}
                            {elig.isLoanedIn && elig.eligible && (
                              <label className="inline-flex items-center gap-1 text-[11px] text-amber-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={loanAppearanceIds.includes(p.id)}
                                  onChange={(e) => {
                                    if (e.target.checked) setLoanAppearanceIds((prev) => [...prev, p.id]);
                                    else setLoanAppearanceIds((prev) => prev.filter((id) => id !== p.id));
                                  }}
                                />
                                <span>Played</span>
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              <form onSubmit={handleSubmitMatch} className="rounded-xl border border-white/10 bg-[#090D12] p-5 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">{activeMatch.homeTeamName}</label>
                    <input
                      type="number"
                      min={0}
                      value={homeScore}
                      onChange={(e) => setHomeScore(Number(e.target.value))}
                      className="w-full min-h-[46px] rounded-lg border border-white/15 bg-[#111821] text-center font-mono-num text-2xl font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">{activeMatch.awayTeamName}</label>
                    <input
                      type="number"
                      min={0}
                      value={awayScore}
                      onChange={(e) => setAwayScore(Number(e.target.value))}
                      className="w-full min-h-[46px] rounded-lg border border-white/15 bg-[#111821] text-center font-mono-num text-2xl font-bold text-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={eventPlayerId}
                    onChange={(e) => setEventPlayerId(e.target.value)}
                    className="flex-1 min-w-[180px] rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  >
                    <option value="">Log Goal / Card Player…</option>
                    {[...homeSquad, ...awaySquad].map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as MatchEvent['type'])}
                    className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  >
                    <option value="Goal">Goal</option>
                    <option value="Yellow">Yellow Card</option>
                    <option value="Red">Red Card (Auto-Suspend)</option>
                    <option value="Foul">Foul</option>
                    <option value="Technical">Technical</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const pl = [...homeSquad, ...awaySquad].find((p) => p.id === eventPlayerId);
                      if (!pl) return;
                      setEvents((prev) => [
                        ...prev,
                        { id: `ev_${Date.now()}`, playerId: pl.id, playerName: pl.name, teamId: pl.teamId, type: eventType },
                      ]);
                    }}
                    className="rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Add
                  </button>
                </div>

                {events.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {events.map((ev) => (
                      <span key={ev.id} className="rounded bg-[#111821] border border-white/10 px-2.5 py-1 text-xs text-slate-200">
                        {ev.type}: {ev.playerName}
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] rounded-lg bg-emerald-500 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  Submit Official Match Result
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {section === 'community' && authRole === 'admin' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveCommunitySettings}
            className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-5"
          >
            <div className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-2xl font-bold text-white">Ball Out Community</h2>
            </div>
            <p className="text-sm text-slate-400">
              Community polls and messages stay global and remain visible even when there are no active leagues.
              Clubhouse polls are managed separately.
            </p>
            <div>
              <label htmlFor="community-posting-mode" className="mb-1.5 block text-xs font-semibold text-slate-300">
                Who can publish Community posts and pictures?
              </label>
              <select
                id="community-posting-mode"
                value={communityPostingMode}
                onChange={(event) =>
                  setCommunityPostingMode(event.target.value === 'admin-only' ? 'admin-only' : 'everyone')
                }
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
              >
                <option value="everyone">Everyone can post</option>
                <option value="admin-only">Administrators only</option>
              </select>
              <p className="mt-2 text-xs text-slate-500">
                When set to administrators only, non-admins can still read posts and participate in polls and replies.
              </p>
            </div>
            <div>
              <label htmlFor="community-retention" className="mb-1.5 block text-xs font-semibold text-slate-300">
                Community message and poll retention
              </label>
              <select
                id="community-retention"
                value={communityRetentionDays}
                onChange={(event) =>
                  setCommunityRetentionDays(
                    event.target.value === '7' ? 7 : event.target.value === '14' ? 14 : 0
                  )
                }
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
              >
                <option value={0}>Never automatically delete</option>
                <option value={7}>Delete after 1 week</option>
                <option value={14}>Delete after 2 weeks</option>
              </select>
              <p className="mt-2 text-xs text-slate-500">
                Older Community posts and polls are removed when Community data is loaded or new content is posted.
                Saving a shorter retention period also removes content that has already expired.
              </p>
            </div>
            <button
              type="submit"
              disabled={communityBusy}
              className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              {communityBusy ? 'Saving…' : 'Save Community Settings'}
            </button>
          </form>

          <section className="rounded-2xl border border-rose-400/20 bg-[#111821] p-6 space-y-5">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Reset Community</h2>
              <p className="mt-2 text-sm text-slate-400">
                Permanently remove all Community messages, polls, replies, and reactions. Clubhouse polls are not affected.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <div className="text-sm font-semibold text-white">
                {communityPosts.length} Community item{communityPosts.length === 1 ? '' : 's'}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                This reset cannot be undone. A confirmation will be required before anything is deleted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleResetCommunity()}
              disabled={communityBusy || communityPosts.length === 0}
              className="min-h-11 rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
            >
              Reset Community Messages &amp; Polls
            </button>
          </section>
        </div>
      )}

      {/* 2. VISUAL SITE & BRAND CUSTOMIZER ("POINT & EDIT") */}
      {section === 'customizer' && authRole === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveBrand} className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-2xl font-bold text-white">
                Visual Site & Brand Customizer
              </h2>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Website / Brand Name</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Hero Headline / Tagline</label>
              <input
                type="text"
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Homepage About Description</label>
              <textarea
                rows={2}
                value={brandAbout}
                onChange={(e) => setBrandAbout(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Waiver & League Rules Summary</label>
              <textarea
                rows={2}
                value={brandRules}
                onChange={(e) => setBrandRules(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2">
              <label className="block text-xs font-semibold text-slate-200">Waiver Document (PDF, max 10 MB)</label>
              <input
                type="file"
                accept="application/pdf,.pdf"
                disabled={waiverUploading}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  input.value = '';
                  if (file) void handleWaiverDocumentUpload(file);
                }}
                className="w-full text-xs text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-950"
              />
              {waiverUploading && <p className="text-xs text-amber-300">Uploading waiver PDF…</p>}
              {waiverUploadStatus && <p role="status" className="text-xs text-slate-300">{waiverUploadStatus}</p>}
              {brandWaiverDocumentUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={brandWaiverDocumentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-emerald-300 underline"
                  >
                    Read {brandWaiverDocumentName || 'current waiver document'}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setBrandWaiverDocumentUrl('');
                      setBrandWaiverDocumentName('');
                      setWaiverUploadStatus('Document removed from the site. Save Brand & Site Text Live to apply.');
                    }}
                    className="text-xs text-rose-300 underline"
                  >
                    Remove document
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandBannerEnabled}
                  onChange={(e) => setBrandBannerEnabled(e.target.checked)}
                />
                <span>Show Site-Wide Pre-Season / Testing Banner</span>
              </label>
              <input
                type="text"
                value={brandBannerText}
                onChange={(e) => setBrandBannerText(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-amber-200"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-emerald-500 px-6 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
            >
              Save Brand & Site Text Live
            </button>
          </form>

          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4 self-start">
            <h3 className="font-display text-xl font-bold text-white">One-Click Brand Color Swatches</h3>
            <p className="text-xs text-slate-400">
              Switch primary and accent colors across headers, buttons, and highlights instantly.
            </p>
            <div className="space-y-3">
              {[
                { name: 'Emerald Pitch & Trophy Gold (Default)', primary: '#10B981', accent: '#F59E0B' },
                { name: 'Electric Cyan & Obsidian', primary: '#06B6D4', accent: '#38BDF8' },
                { name: 'Matchday Lime & Amber', primary: '#84CC16', accent: '#FBBF24' },
                { name: 'Crimson Cup & Gold', primary: '#F43F5E', accent: '#F59E0B' },
              ].map((sw) => (
                <button
                  key={sw.name}
                  type="button"
                  onClick={() => handleApplyColorSwatch(sw.primary, sw.accent)}
                  className={`w-full rounded-xl border p-3.5 flex items-center justify-between text-left cursor-pointer ${
                    db.brand.primaryColor === sw.primary
                      ? 'border-white bg-white/10'
                      : 'border-white/10 bg-[#090D12] hover:border-white/25'
                  }`}
                >
                  <span className="text-xs font-semibold text-white">{sw.name}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-5 w-5 rounded" style={{ backgroundColor: sw.primary }} />
                    <span className="h-5 w-5 rounded" style={{ backgroundColor: sw.accent }} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. UNLIMITED LEAGUES, TOURNAMENTS, DUPLICATOR & PROFIT CALCULATOR */}
      {section === 'leagues' && authRole === 'admin' && (
        <div className="space-y-6">
          <div className="flex flex-col items-stretch gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Leagues, Tournaments &amp; Profit Estimator
              </h2>
              <p className="text-xs text-slate-400">
                Admin creates and manages leagues only — players form, join, and manage their own teams directly in the League Hub &amp; Clubhouse.
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative w-full min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="search"
                  value={leagueSearch}
                  onChange={(event) => setLeagueSearch(event.target.value)}
                  placeholder="Filter leagues..."
                  aria-label="Filter leagues"
                  className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#111821] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none focus:ring-2 focus:ring-emerald-400/15"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowNewLeagueForm((p) => !p)}
                className="min-h-[42px] inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                <span>Create League or Tournament</span>
              </button>
            </div>
          </div>

          {showNewLeagueForm && (
            <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:p-5">
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="league-builder-title"
                className="my-auto max-h-[94vh] w-full max-w-7xl overflow-y-auto rounded-2xl border border-white/10 bg-[#090D12] p-3 shadow-2xl sm:p-5"
              >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    !Number.isInteger(newLeagueMaxTeams) ||
                    newLeagueMaxTeams < 0 ||
                    newLeagueMaxTeams > 128 ||
                    (newLeagueType === 'Tournament' &&
                      newTournamentEventFormat !== 'standard' &&
                      newLeagueMaxTeams < 2)
                  ) {
                    setStatusMsg('Set one-day event capacity between 2 and 128 teams, or league capacity between 0 and 128 teams.');
                    return;
                  }
                  if (
                    newTournamentEventFormat === 'pickup-soccer' &&
                    (!Number.isInteger(newLeagueMaxPlayers) ||
                      newLeagueMaxPlayers < 1 ||
                      newLeagueMaxPlayers > 128 ||
                      [newLeaguePickupGoalkeeperCap, newLeaguePickupOutfieldCap].some(
                        (cap) => cap !== '' && (!Number.isInteger(Number(cap)) || Number(cap) < 0 || Number(cap) > newLeagueMaxPlayers)
                      ))
                  ) {
                    setStatusMsg('Pickup player capacity must be 1–128; position caps must be blank or within that capacity.');
                    return;
                  }
                  if (imageUploading) {
                    setStatusMsg('Wait for the program image upload to finish before creating the program.');
                    return;
                  }
                  if (
                    newLeagueType === 'Tournament' &&
                    newTournamentEventFormat !== 'standard' &&
                    !/^\d{4}-\d{2}-\d{2}$/.test(newTournamentEventDatesText.trim())
                  ) {
                    setStatusMsg('Choose one event date for Pickup Soccer or Events.');
                    return;
                  }
                  if (
                    !Number.isFinite(newLeagueFeeTeam) ||
                    newLeagueFeeTeam < 0 ||
                    !Number.isFinite(newLeagueFeeSolo) ||
                    newLeagueFeeSolo < 0
                  ) {
                    setStatusMsg('Entry fees must be valid amounts of $0 or more. Enter $0 for a free competition.');
                    return;
                  }
                  if (
                    newCompetitionStructure !== 'league-only' &&
                    newLeagueMaxTeams >= 2 &&
                    (!Number.isInteger(newKnockoutTeamCount) ||
                      newKnockoutTeamCount < 2 ||
                      newKnockoutTeamCount > newLeagueMaxTeams)
                  ) {
                    setStatusMsg('Knockout qualifiers must be between 2 and the competition capacity.');
                    return;
                  }
                  const fieldsArr = newLeagueVenueFields
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  setBusy(true);
                  try {
                    const token = await account.getToken();
                    if (!token) {
                      account.openSignIn();
                      throw new Error('Your sign-in session has expired. Sign in again before publishing.');
                    }
                    const res = await fetch('/api/leagues', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({
                      name: newLeagueName,
                      city: newLeagueCity,
                      region: newLeagueRegion,
                      country: newLeagueCountry,
                      venueName: newLeagueVenueName,
                      venueAddress: newLeagueVenueAddress,
                      indoorOutdoor: newLeagueIndoorOutdoor,
                      venueFields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                      description: newLeagueDescription,
                      imageUrl: newLeagueImageUrl.trim(),
                      rulesSummary: newLeagueRules,
                      managedByBallOut: newLeagueManagedByBallOut,
                      hostEmail: newLeagueManagedByBallOut ? account.email : newLeagueHostEmail,
                      hostSocialUrl: newLeagueManagedByBallOut ? '' : newLeagueHostSocialUrl,
                      leagueType: newLeagueType,
                      tournamentEventFormat:
                        newLeagueType === 'Tournament' ? newTournamentEventFormat : undefined,
                      registrationAudience: newLeagueRegistrationAudience,
                      competitionStructure: newCompetitionStructure,
                      knockoutTeamCount: newKnockoutTeamCount,
                      tournamentEventDates: newTournamentEventDatesText
                        .split(/\r?\n/)
                        .map((date) => date.trim())
                        .filter(Boolean),
                      status: 'DRAFT',
                      dayOfWeek: newLeagueDay,
                      format: newLeagueFormat,
                      rosterMaxCap: newLeagueRosterCap,
                      minPlayersToConfirm: newLeagueMinPlayers,
                      division: newLeagueDivision,
                      skillLevel: newLeagueSkill,
                      entryFeeTeam: newLeagueFeeTeam,
                      entryFeeSolo: newLeagueFeeSolo,
                      maxTeams: newLeagueMaxTeams,
                      ...(newTournamentEventFormat === 'pickup-soccer'
                        ? {
                            maxPlayers: newLeagueMaxPlayers,
                            pickupGoalkeeperCap:
                              newLeaguePickupGoalkeeperCap === ''
                                ? null
                                : Number(newLeaguePickupGoalkeeperCap),
                            pickupOutfieldCap:
                              newLeaguePickupOutfieldCap === ''
                                ? null
                                : Number(newLeaguePickupOutfieldCap),
                          }
                        : {}),
                      gameWeeks: newLeagueGameWeeks,
                      gamesPerWeek: newLeagueGamesPerWeek,
                      startDate: newLeagueStartDate,
                      matchTimeWindow: newLeagueTimeWindow,
                      customPrizeText: newLeaguePrizeText,
                      dynamicPrizeScaling: false,
                      prizeTiers: [],
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not create league.');
                    onDatabaseUpdate(data.db);
                    setShowNewLeagueForm(false);
                    setNewLeagueName('');
                    setNewLeagueVenueName('');
                    setNewLeagueVenueAddress('');
                    setNewLeagueDescription('');
                    setNewLeagueImageUrl('');
                    setNewTournamentEventDatesText('');
                    setNewLeagueManagedByBallOut(true);
                    setNewLeagueHostEmail('');
                    setNewLeagueHostSocialUrl('');
                    setStatusMsg(
                      `Saved "${newLeagueName}" as a draft. Set its status to OPEN when you're ready to publish.`
                    );
                  } catch (error) {
                    setStatusMsg(error instanceof Error ? error.message : 'Could not create league.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="lg:col-span-7 rounded-2xl border border-emerald-500/30 bg-[#111821] p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 id="league-builder-title" className="font-display text-xl font-bold text-white">
                      League, Tournament &amp; Event Builder
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      New competitions save as drafts and stay off the public directory until you publish them.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close league builder"
                    onClick={() => setShowNewLeagueForm(false)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder={
                      newLeagueType === 'League'
                        ? 'League Name'
                        : newTournamentEventFormat === 'pickup-soccer'
                          ? 'Pickup Soccer Name'
                          : newTournamentEventFormat === 'two-team-event'
                            ? 'Event Name'
                            : 'Tournament Name'
                    }
                    value={newLeagueName}
                    onChange={(e) => setNewLeagueName(e.target.value)}
                    className="sm:col-span-2 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={newLeagueType === 'League' ? 'League' : newTournamentEventFormat}
                    aria-label="Program type"
                    onChange={(e) => {
                      const selectedType = e.target.value;
                      if (selectedType === 'League') {
                        setNewLeagueType('League');
                        setNewTournamentEventFormat('standard');
                        setNewLeagueDivision('Co-Ed');
                        setNewCompetitionStructure('league-only');
                        setNewLeagueMaxTeams(10);
                        setNewLeagueGameWeeks(15);
                        setNewLeagueRegistrationAudience('teams-and-free-agents');
                        setNewTournamentEventDatesText('');
                        return;
                      }

                      const nextFormat = selectedType as TournamentEventFormat;
                      setNewLeagueType('Tournament');
                      setNewTournamentEventFormat(nextFormat);
                      setNewTournamentEventDatesText('');
                      if (nextFormat === 'standard') {
                        setNewCompetitionStructure('knockout-only');
                        setNewKnockoutTeamCount(4);
                        setNewLeagueMaxTeams(10);
                        setNewLeagueGameWeeks(15);
                        setNewLeagueRegistrationAudience('teams-and-free-agents');
                      } else {
                        setNewCompetitionStructure('league-only');
                        setNewLeagueMaxTeams(nextFormat === 'pickup-soccer' ? 2 : 6);
                        if (nextFormat === 'pickup-soccer') {
                          setNewLeagueMaxPlayers(14);
                          setNewLeaguePickupGoalkeeperCap('2');
                          setNewLeaguePickupOutfieldCap('12');
                        }
                        setNewLeagueGameWeeks(1);
                        setNewLeagueRegistrationAudience(
                          nextFormat === 'pickup-soccer'
                            ? 'free-agents-only'
                            : 'teams-and-free-agents'
                        );
                      }
                    }}
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    <option value="League">Regular League</option>
                    <option value="standard">Tournament</option>
                    <option value="pickup-soccer">Pickup Soccer (One Day)</option>
                    <option value="two-team-event">Event (One Day, Multi-Team)</option>
                  </select>
                  <select
                    value={newLeagueRegistrationAudience}
                    onChange={(e) =>
                      setNewLeagueRegistrationAudience(e.target.value as RegistrationAudience)
                    }
                    aria-label="Who can register for this event"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  >
                    <option value="free-agents-only">Free Agents Only</option>
                    <option value="teams-and-free-agents">Teams &amp; Free Agents</option>
                  </select>
                </div>
                {newLeagueType === 'Tournament' && newTournamentEventFormat !== 'standard' ? (
                  <p className="rounded-lg border border-emerald-400/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
                    {newTournamentEventFormat === 'pickup-soccer'
                      ? 'Pickup Soccer: one-day session for individual free-agent registrations.'
                      : 'Event: a one-day match round for multiple teams. Odd team counts receive a bye.'}
                  </p>
                ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Competition Phases</label>
                    <select
                      value={newCompetitionStructure}
                      onChange={(e) => {
                        const nextStructure = e.target.value as CompetitionStructure;
                        setNewCompetitionStructure(nextStructure);
                        if (nextStructure !== 'league-only') {
                          setNewKnockoutTeamCount((current) =>
                            Math.max(2, Math.min(newLeagueMaxTeams, current || 4))
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value="league-only">League phase only</option>
                      <option value="knockout-only">Knockout only</option>
                      <option value="league-and-knockout">League phase + knockouts</option>
                    </select>
                  </div>
                  {newCompetitionStructure !== 'league-only' && (
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Qualifying Teams</label>
                      <input
                        type="number"
                        min={2}
                        max={Math.max(2, newLeagueMaxTeams)}
                        step={1}
                        value={newKnockoutTeamCount}
                        onChange={(e) => setNewKnockoutTeamCount(Number(e.target.value))}
                        className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        Custom qualifier count; brackets add automatic byes when needed. Increase competition capacity to accept registrations.
                      </p>
                    </div>
                  )}
                </div>
                )}

                {/* Manual City & Venue / Field Inputs (No Pre-Loaded Venue List) */}
                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-3">
                  <div className="text-[11px] font-semibold text-emerald-400">
                    Field &amp; Location Details (Type Manually — Editable Anytime)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">City / Region *</label>
                      <input
                        type="text"
                        required
                        placeholder="Type City (e.g. Toronto, Ottawa, Etobicoke)"
                        value={newLeagueCity}
                        onChange={(e) => setNewLeagueCity(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Province / State</label>
                      <input
                        type="text"
                        placeholder="e.g. Ontario, Alberta, New York"
                        value={newLeagueRegion}
                        onChange={(e) => setNewLeagueRegion(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Country</label>
                      <input
                        type="text"
                        placeholder="e.g. Canada"
                        value={newLeagueCountry}
                        onChange={(e) => setNewLeagueCountry(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Venue / Field / Dome Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Type Field Name (e.g. Downsview Hangar)"
                        value={newLeagueVenueName}
                        onChange={(e) => setNewLeagueVenueName(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Street Address / Location Notes</label>
                      <input
                        type="text"
                        placeholder="e.g. 75 Carl Hall Rd (Optional)"
                        value={newLeagueVenueAddress}
                        onChange={(e) => setNewLeagueVenueAddress(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Environment</label>
                        <select
                          value={newLeagueIndoorOutdoor}
                          onChange={(e) => setNewLeagueIndoorOutdoor(e.target.value as Venue['indoorOutdoor'])}
                          className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                        >
                          <option value="Outdoor Turf">Outdoor Turf</option>
                          <option value="Indoor Dome">Indoor Dome</option>
                          <option value="Outdoor Grass">Outdoor Grass</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Pitch / Field #s (1–3+)</label>
                        <input
                          type="text"
                          value={newLeagueVenueFields}
                          onChange={(e) => setNewLeagueVenueFields(e.target.value)}
                          placeholder="Field 1, Field 2, Field 3"
                          className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-2.5">
                  <label className="block text-[11px] font-semibold text-emerald-400">
                    Program Image — League, Tournament, Pickup Soccer or Event
                  </label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                    disabled={imageUploading}
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const file = input.files?.[0];
                      input.value = '';
                      if (file) void handleProgramImageUpload(file, setNewLeagueImageUrl);
                    }}
                    className="w-full text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-950"
                  />
                  <input
                    type="text"
                    value={newLeagueImageUrl}
                    onChange={(e) => setNewLeagueImageUrl(e.target.value)}
                    placeholder="Or paste an image URL"
                    className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  />
                  {imageUploading && (
                    <p className="text-[10px] text-amber-300">Uploading image…</p>
                  )}
                  {newLeagueImageUrl && (
                    <img
                      src={newLeagueImageUrl}
                      alt={`${newLeagueName || 'Program'} image preview`}
                      className="h-28 w-full rounded-lg object-cover"
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Day</label>
                    <select
                      value={newLeagueDay}
                      onChange={(e) => setNewLeagueDay(e.target.value as League['dayOfWeek'])}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Format</label>
                    <select
                      value={newLeagueFormat}
                      onChange={(e) => {
                        const nextFormat = e.target.value as LeagueFormat;
                        setNewLeagueFormat(nextFormat);
                        setNewLeagueMinPlayers(nextFormat === '5v5' ? 5 : nextFormat === '6v6' ? 6 : nextFormat === '11v11' ? 11 : 7);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['5v5', '6v6', '7v7', '11v11'].map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Division</label>
                    <select
                      value={newLeagueDivision}
                      onChange={(e) => setNewLeagueDivision(e.target.value as LeagueDivision)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-emerald-300 font-semibold"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Co-Ed">Co-Ed</option>
                      {newLeagueType === 'Tournament' && (
                        <option value="Any">Any / Open to all</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Skill Tier</label>
                    <select
                      value={newLeagueSkill}
                      onChange={(e) => setNewLeagueSkill(e.target.value as SkillLevel)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      {['Recreational', 'Intermediate', 'Competitive', 'Premier'].map((sk) => (
                        <option key={sk} value={sk}>{sk}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Pricing Defaults ($250 Free Agent / $2,500 Full Team — Editable Anytime, No Deposits) */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Full Team Price ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newLeagueFeeTeam}
                      onChange={(e) => setNewLeagueFeeTeam(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Free Agent Price ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newLeagueFeeSolo}
                      onChange={(e) => setNewLeagueFeeSolo(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Max Teams</label>
                    <input
                      type="number"
                      min={newTournamentEventFormat === 'standard' ? 0 : 2}
                      max={newTournamentEventFormat === 'pickup-soccer' ? 2 : 128}
                      step={1}
                      required
                      value={newLeagueMaxTeams}
                      disabled={newTournamentEventFormat === 'pickup-soccer'}
                      onChange={(e) => {
                        const nextMaxTeams = Number(e.target.value);
                        setNewLeagueMaxTeams(nextMaxTeams);
                        if (Number.isInteger(nextMaxTeams) && nextMaxTeams >= 2 && nextMaxTeams <= 128) {
                          setNewKnockoutTeamCount((current) =>
                            Math.max(2, Math.min(nextMaxTeams, current || 4))
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      {newLeagueType === 'Tournament' && newTournamentEventFormat === 'pickup-soccer'
                        ? 'Pickup Soccer uses two sides; set a strict total player cap below.'
                        : newLeagueType === 'Tournament' && newTournamentEventFormat === 'two-team-event'
                          ? 'Choose an event capacity from 2 to 128 teams. One match round is scheduled on the selected date; odd team counts receive a bye.'
                          : 'Enter 0 to create an empty league. Set a capacity of at least 2 before accepting teams or generating fixtures.'}
                    </p>
                  </div>
                  {newLeagueType === 'Tournament' && newTournamentEventFormat === 'pickup-soccer' && (
                    <>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Pickup Player Cap</label>
                        <input
                          type="number"
                          min={1}
                          max={128}
                          step={1}
                          required
                          value={newLeagueMaxPlayers}
                          onChange={(e) => setNewLeagueMaxPlayers(Number(e.target.value))}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Goalkeeper Cap</label>
                        <input
                          type="number"
                          min={0}
                          max={newLeagueMaxPlayers}
                          value={newLeaguePickupGoalkeeperCap}
                          onChange={(e) => setNewLeaguePickupGoalkeeperCap(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">Leave blank for no role limit.</p>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Outfield Cap</label>
                        <input
                          type="number"
                          min={0}
                          max={newLeagueMaxPlayers}
                          value={newLeaguePickupOutfieldCap}
                          onChange={(e) => setNewLeaguePickupOutfieldCap(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">Includes DEF, MID and FWD.</p>
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Players Per Team</label>
                    <input
                      type="number"
                      min={5}
                      max={30}
                      step={1}
                      required
                      value={newLeagueRosterCap}
                      onChange={(e) => {
                        const nextCap = Number(e.target.value);
                        setNewLeagueRosterCap(nextCap);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">Maximum roster size for each team.</p>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Players to Confirm</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={newLeagueMinPlayers}
                      onChange={(e) => setNewLeagueMinPlayers(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      Enter 0 for no roster threshold; a registered team still needs its captain.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Game Weeks</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={newLeagueGameWeeks}
                      disabled={
                        newCompetitionStructure === 'knockout-only' ||
                        (newLeagueType === 'Tournament' && newTournamentEventFormat !== 'standard')
                      }
                      onChange={(e) => setNewLeagueGameWeeks(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Games / Week</label>
                    <select
                      value={newLeagueGamesPerWeek}
                      onChange={(e) => setNewLeagueGamesPerWeek(Number(e.target.value) as 1 | 2)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    >
                      <option value={1}>1x / Week</option>
                      <option value={2}>2x / Week (Fast-Track)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date</label>
                    <input
                      type="text"
                      value={newLeagueStartDate}
                      onChange={(e) => setNewLeagueStartDate(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Time Window</label>
                    <input
                      type="text"
                      value={newLeagueTimeWindow}
                      onChange={(e) => setNewLeagueTimeWindow(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {newLeagueType === 'Tournament' && (
                  <div>
                    {newTournamentEventFormat === 'standard' ? (
                      <>
                        <label className="block text-[10px] text-slate-400 mb-1">Tournament Event Dates</label>
                        <textarea
                          rows={3}
                          value={newTournamentEventDatesText}
                          onChange={(e) => setNewTournamentEventDatesText(e.target.value)}
                          placeholder={'2027-01-03\n2027-01-10\n2027-01-17'}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">
                          Enter valid dates in order, one per line. Use one date for a one-day event or list each session.
                        </p>
                      </>
                    ) : (
                      <>
                        <label className="block text-[10px] text-slate-400 mb-1">Event Date</label>
                        <input
                          type="date"
                          required
                          value={newTournamentEventDatesText.trim()}
                          onChange={(e) => setNewTournamentEventDatesText(e.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono-num text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500">
                          Set one date. Event location is controlled by the venue and field details above.
                        </p>
                      </>
                    )}
                  </div>
                )}

                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  Auto-Calculated Timeline:{' '}
                  <strong>
                    {calculateSeasonDurationLabel(
                      newLeagueGameWeeks,
                      newLeagueGamesPerWeek,
                      newLeagueType,
                      newCompetitionStructure,
                      newKnockoutTeamCount,
                      newTournamentEventDatesText
                        .split(/\r?\n/)
                        .map((date) => date.trim())
                        .filter(Boolean)
                    )}
                  </strong>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={newLeaguePrizeText}
                    onChange={(e) => setNewLeaguePrizeText(e.target.value)}
                    placeholder="Custom Cash Prize Text"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newLeagueDescription}
                    onChange={(e) => setNewLeagueDescription(e.target.value)}
                    placeholder="Short League Description (Optional)"
                    className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                  />
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 space-y-3">
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newLeagueManagedByBallOut}
                      onChange={(e) => setNewLeagueManagedByBallOut(e.target.checked)}
                    />
                    <span>Managed by Ball Out Soccer</span>
                  </label>
                  {newLeagueManagedByBallOut ? (
                    <p className="text-[11px] text-slate-400">
                      Public contact: <span className="text-emerald-300">{account.email}</span>
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="email"
                        required
                        maxLength={254}
                        value={newLeagueHostEmail}
                        onChange={(e) => setNewLeagueHostEmail(e.target.value)}
                        placeholder="Host contact email"
                        className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        maxLength={2048}
                        value={newLeagueHostSocialUrl}
                        onChange={(e) => setNewLeagueHostSocialUrl(e.target.value)}
                        placeholder="Host social media URL (optional)"
                        className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewLeagueForm(false)}
                      className="rounded-lg border border-white/15 px-4 py-2 text-xs text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || imageUploading}
                      className="rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 cursor-pointer disabled:cursor-wait disabled:opacity-50"
                    >
                      {busy ? 'Saving draft…' : 'Save as Draft'}
                    </button>
                  </div>
                </div>
              </form>

              {/* Built-In Profit & Prize Pool Estimator */}
              <div className="lg:col-span-5 rounded-2xl border border-amber-400/25 bg-[#111821] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-amber-400" />
                  <h3 className="font-display text-xl font-bold text-white">
                    Profit & Prize Pool Estimator
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Turf Cost / Hr ($)</label>
                    <input
                      type="number"
                      value={calcTurfHourly}
                      onChange={(e) => setCalcTurfHourly(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Hours / Game Week</label>
                    <input
                      type="number"
                      value={calcHoursPerWeek}
                      onChange={(e) => setCalcHoursPerWeek(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Ref Cost / Game ($)</label>
                    <input
                      type="number"
                      value={calcRefPerGame}
                      onChange={(e) => setCalcRefPerGame(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Planned Cash Prize ($)</label>
                    <input
                      type="number"
                      value={calcPlannedPrize}
                      onChange={(e) => setCalcPlannedPrize(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gross Team Revenue ({newLeagueMaxTeams} teams)</span>
                    <span className="font-mono-num font-bold text-white">${profitEst.grossRevenue}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Turf + Ref Costs ({profitEst.totalGames} games)</span>
                    <span className="font-mono-num text-rose-400">-${profitEst.totalOperatingCost}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Break-Even Point</span>
                    <span className="font-mono-num text-amber-300">{profitEst.breakEvenTeams} Teams</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Safe Max Cash Prize (45% Margin)</span>
                    <span className="font-mono-num text-emerald-400">${profitEst.safeMaxPrize}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-white/10 text-sm font-bold">
                    <span className="text-white">Estimated Net Profit</span>
                    <span className={`font-mono-num ${profitEst.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${profitEst.netProfit}
                    </span>
                  </div>
                </div>
              </div>
              </div>
              </section>
            </div>
          )}

          {/* Manage Existing Leagues List + Full "Edit Everything" Inline Editor */}
          <div className="space-y-4">
            {db.leagues.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center space-y-3">
                <div className="font-display text-xl font-bold text-white">
                  No Active Leagues Created Yet
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Click &quot;Create League or Tournament&quot; above to launch your first competition, type your venue/field location manually, and customize entry prices anytime.
                </p>
              </div>
            ) : visibleLeagues.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center space-y-3">
                <div className="font-display text-xl font-bold text-white">No matching leagues</div>
                <p className="text-xs text-slate-400">Try another name, location, type, or status.</p>
              </div>
            ) : (
              visibleLeagues.map((lg) => {
                const teamCnt = db.teams.filter((t) => t.leagueId === lg.id).length;
                const ven = db.venues.find((v) => v.id === lg.venueId);
                const isExpanded = expandedEditLeagueId === lg.id;
                const draft = leagueDrafts[lg.id] || {};
                const leagueMatches = db.matches.filter((m) => m.leagueId === lg.id);
                const knockoutGenerated = leagueMatches.some(
                  (match) => match.stage !== 'Regular' && match.stage !== 'Group'
                );
                const competitionStructure =
                  lg.competitionStructure ?? (lg.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');

                return (
                  <div
                    key={lg.id}
                    className="rounded-2xl border border-transparent p-5 space-y-4 transition-shadow hover:shadow-[0_0_24px_rgba(16,185,129,0.12)]"
                    style={{
                      background:
                        'linear-gradient(#111821, #111821) padding-box, linear-gradient(130deg, rgba(16,185,129,0.72), rgba(56,189,248,0.28) 52%, rgba(245,158,11,0.5)) border-box',
                    }}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-xl font-bold text-white">{lg.name}</span>
                          <span className="text-xs text-slate-400">
                            ({lg.leagueType} · {teamCnt}/{lg.maxTeams} Teams · ${lg.entryFeeSolo} Solo / ${lg.entryFeeTeam} Team)
                          </span>
                        </div>
                        <div className="text-xs text-emerald-400 mt-0.5">
                          {lg.city || ven?.city} · {ven?.name || lg.locationName} ·{' '}
                          {calculateSeasonDurationLabel(
                            lg.gameWeeks,
                            lg.gamesPerWeek,
                            lg.leagueType,
                            lg.competitionStructure,
                            lg.knockoutTeamCount ?? 4,
                            lg.tournamentEventDates
                          )} ·{' '}
                          {computeDynamicPrizeDisplay(lg).headlinePrize}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={lg.status}
                          onChange={(e) => handlePatchLeague(lg.id, { status: e.target.value as LeagueStatus })}
                          className="min-h-[38px] rounded-lg border border-amber-400/30 bg-[#090D12] px-3 py-1.5 text-xs font-semibold text-amber-300"
                        >
                          <option value="DRAFT">DRAFT / NOT PUBLISHED</option>
                          <option value="TESTING">TESTING / PRE-SEASON</option>
                          <option value="OPEN">OPEN</option>
                          <option value="LIVE">LIVE</option>
                          <option value="COMPLETED">COMPLETED</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => openEditEverything(lg)}
                          className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            isExpanded
                              ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          }`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{isExpanded ? 'Close Editor' : 'Edit Everything'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch(`/api/leagues/${lg.id}/duplicate`, { method: 'POST' });
                            if (res.ok) {
                              onDatabaseUpdate(await res.json());
                              setStatusMsg(`Duplicated "${lg.name}" in 1 click.`);
                            }
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Duplicate</span>
                        </button>

                        {competitionStructure !== 'knockout-only' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/leagues/${lg.id}/generate-schedule`, { method: 'POST' });
                              const data = await res.json();
                              if (res.ok) {
                                onDatabaseUpdate(data);
                                setStatusMsg(
                                  lg.leagueType === 'Tournament'
                                    ? `Generated the next tournament session for ${lg.name}.`
                                    : `Generated next week schedule for ${lg.name}.`
                                );
                              } else {
                                setStatusMsg(data.error || 'Could not generate schedule');
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            <span>{lg.leagueType === 'Tournament' ? 'Next Session' : 'Gen Schedule'}</span>
                          </button>
                        )}
                        {competitionStructure !== 'league-only' && !knockoutGenerated && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/leagues/${lg.id}/generate-knockout`, { method: 'POST' });
                              const data = await res.json();
                              if (res.ok) {
                                onDatabaseUpdate(data);
                                setStatusMsg(`Generated the ${lg.knockoutTeamCount ?? 4}-team knockout bracket for ${lg.name}.`);
                              } else {
                                setStatusMsg(data.error || 'Could not generate knockout bracket');
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            <span>Generate Bracket</span>
                          </button>
                        )}

                        {account.configured && authRole === 'admin' && !account.isSignedIn && (
                          <SignInButton mode="modal">
                            <button
                              type="button"
                              className="min-h-[38px] rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200"
                            >
                              Sign in to collect balances
                            </button>
                          </SignInButton>
                        )}
                        {account.configured && authRole === 'admin' && account.isSignedIn && !account.emailVerified && (
                          <span className="text-xs text-amber-200">Verify your admin account email to collect balances.</span>
                        )}
                        {account.configured &&
                          authRole === 'admin' &&
                          account.isSignedIn &&
                          account.emailVerified && (
                          <button
                            type="button"
                            disabled={chargingLeagueId === lg.id}
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  `Start ${lg.name} and charge the saved payment methods for the remaining balances of teams that meet the roster minimum?`
                                )
                              ) {
                                return;
                              }
                              setChargingLeagueId(lg.id);
                              try {
                                const token = await account.getToken();
                                if (!token) throw new Error('Sign in with an authorized admin account first.');
                                const response = await fetch(`/api/admin/leagues/${lg.id}/charge-team-balances`, {
                                  method: 'POST',
                                  headers: { Authorization: `Bearer ${token}` },
                                });
                                const result = await response.json();
                                if (!response.ok) throw new Error(result.error || 'Season payment collection failed.');
                                const stateResponse = await fetch('/api/state');
                                if (!stateResponse.ok) throw new Error('Payments ran, but the updated league state could not be loaded.');
                                onDatabaseUpdate(await stateResponse.json());
                                const chargedCount = result.results.filter(
                                  (item: { status: string }) => item.status === 'charged'
                                ).length;
                                const failedCount = result.results.filter(
                                  (item: { status: string }) =>
                                    item.status === 'payment-failed' || item.status === 'payment-method-missing'
                                ).length;
                                setStatusMsg(
                                  `Season start processed: ${chargedCount} team balance(s) charged; ${failedCount} require attention.${waitlistNotificationMessage(result.waitlistNotification)}`
                                );
                              } catch (error) {
                                setStatusMsg(error instanceof Error ? error.message : 'Season payment collection failed.');
                              } finally {
                                setChargingLeagueId('');
                              }
                            }}
                            className="min-h-[38px] rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200 disabled:opacity-50"
                          >
                            {chargingLeagueId === lg.id ? 'Processing…' : 'Start Season & Collect Balances'}
                          </button>
                        )}

                        <button
                          type="button"
                          title="Delete League"
                          onClick={async () => {
                            const confirmed = window.confirm(
                              `Permanently delete "${lg.name}" and its teams, players, matches, Clubhouse polls, and other league data? Community posts and polls will be kept in the Community section.`
                            );
                            if (!confirmed) return;
                            try {
                              const token = await account.getToken();
                              if (!token) {
                                account.openSignIn();
                                throw new Error('Sign in with the administrator account to delete a league.');
                              }
                              const res = await fetch(`/api/leagues/${lg.id}`, {
                                method: 'DELETE',
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              const data = (await res.json()) as LeagueDatabase & { error?: string };
                              if (!res.ok) throw new Error(data.error || 'Could not delete the league.');
                              onDatabaseUpdate(data);
                              setStatusMsg(`Deleted league "${lg.name}". Community posts and polls were kept.`);
                            } catch (error) {
                              setStatusMsg(error instanceof Error ? error.message : 'Could not delete the league.');
                            }
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick Inline Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10 text-xs">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Full Team Price ($)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          defaultValue={lg.entryFeeTeam}
                          onBlur={(e) => handlePatchLeague(lg.id, { entryFeeTeam: Number(e.target.value) })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Free Agent Price ($)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          defaultValue={lg.entryFeeSolo}
                          onBlur={(e) => handlePatchLeague(lg.id, { entryFeeSolo: Number(e.target.value) })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 font-mono-num text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Custom Cash Prize Label</label>
                        <input
                          type="text"
                          defaultValue={lg.customPrizeText}
                          onBlur={(e) => handlePatchLeague(lg.id, { customPrizeText: e.target.value })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date / Window</label>
                        <input
                          type="text"
                          defaultValue={lg.startDate}
                          onBlur={(e) => handlePatchLeague(lg.id, { startDate: e.target.value })}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-white"
                        />
                      </div>
                    </div>

                    {/* Full "Edit Everything" Expanded Panel (Title, Field Name, City, Address, Fields, Pricing, Rules, Caps) */}
                    {isExpanded && (
                      <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:p-5">
                        <section
                          role="dialog"
                          aria-modal="true"
                          aria-labelledby={`edit-league-title-${lg.id}`}
                          className="my-auto max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl border border-white/10 bg-[#111821] p-3 shadow-2xl sm:p-5"
                        >
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const fieldsArr = String(draft.venueFields || '')
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const {
                            tournamentEventDatesText,
                            ...draftFields
                          } = draft;
                          await handlePatchLeague(lg.id, {
                            ...draftFields,
                            managedByBallOut: draftFields.managedByBallOut !== false,
                            hostEmail:
                              draftFields.managedByBallOut !== false
                                ? account.email
                                : String(draftFields.hostEmail ?? ''),
                            hostSocialUrl:
                              draftFields.managedByBallOut !== false
                                ? ''
                                : String(draftFields.hostSocialUrl ?? ''),
                            entryFeeTeam: Number(draft.entryFeeTeam),
                            entryFeeSolo: Number(draft.entryFeeSolo),
                            maxTeams: Number(draft.maxTeams),
                            ...(String(draft.tournamentEventFormat ?? lg.tournamentEventFormat) === 'pickup-soccer'
                              ? {
                                  maxPlayers: Number(draft.maxPlayers),
                                  pickupGoalkeeperCap:
                                    draft.pickupGoalkeeperCap === ''
                                      ? null
                                      : Number(draft.pickupGoalkeeperCap),
                                  pickupOutfieldCap:
                                    draft.pickupOutfieldCap === ''
                                      ? null
                                      : Number(draft.pickupOutfieldCap),
                                }
                              : {}),
                            gameWeeks: Number(draft.gameWeeks),
                            gamesPerWeek: Number(draft.gamesPerWeek) === 2 ? 2 : 1,
                            knockoutTeamCount: Number(draft.knockoutTeamCount ?? 4),
                            gameDurationMins: Number(draft.gameDurationMins),
                            playoffMinGames: Number(draft.playoffMinGames),
                            transferWindowOpenWeek: Number(draft.transferWindowOpenWeek ?? 1),
                            transferDeadlineWeek: Number(draft.transferDeadlineWeek),
                            transferExtensionWeeks: Math.max(0, Number(draft.transferExtensionWeeks ?? 1)),
                            rosterMaxCap: Number(draft.rosterMaxCap),
                            minPlayersToConfirm: Number(draft.minPlayersToConfirm),
                            coedMaleCap: Number(draft.coedMaleCap),
                            coedFemaleCap: Number(draft.coedFemaleCap),
                            deadlineHoursRemaining: Number(draft.deadlineHoursRemaining),
                            venueFields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                            tournamentEventDates: String(tournamentEventDatesText ?? '')
                              .split(/\r?\n/)
                              .map((date) => date.trim())
                              .filter(Boolean),
                          });
                        }}
                        className="rounded-xl border border-emerald-500/30 bg-[#090D12] p-4 sm:p-5 space-y-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2">
                          <span id={`edit-league-title-${lg.id}`} className="font-bold text-emerald-400">
                            Edit Everything — Title, Field Name, Location, Pricing, Rules &amp; Caps
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedEditLeagueId('')}
                              className="rounded-lg border border-white/15 px-3 py-1.5 font-semibold text-slate-300 hover:bg-white/5"
                            >
                              Close
                            </button>
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 font-bold text-slate-950 cursor-pointer"
                            >
                              <Save className="h-3.5 w-3.5" />
                              <span>Save All Changes</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] text-slate-400 mb-1">
                              {String(draft.leagueType ?? lg.leagueType) === 'Tournament' ? 'Tournament Title' : 'League Title'}
                            </label>
                            <input
                              type="text"
                              value={String(draft.name ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'name', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Event Type</label>
                            <select
                              value={String(draft.leagueType ?? 'League')}
                              onChange={(e) => {
                                const nextType = e.target.value;
                                updateLeagueDraftField(lg.id, 'leagueType', nextType);
                                if (nextType === 'League' && draft.division === 'Any') {
                                  updateLeagueDraftField(lg.id, 'division', 'Co-Ed');
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="League">Regular League</option>
                              <option value="Tournament">Tournament</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Who Can Register</label>
                            <select
                              value={String(draft.registrationAudience ?? 'teams-and-free-agents')}
                              onChange={(e) =>
                                updateLeagueDraftField(lg.id, 'registrationAudience', e.target.value)
                              }
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="free-agents-only">Free Agents Only</option>
                              <option value="teams-and-free-agents">Teams &amp; Free Agents</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Competition Phases</label>
                            <select
                              value={String(draft.competitionStructure ?? 'league-only')}
                              onChange={(e) => {
                                const nextStructure = e.target.value;
                                updateLeagueDraftField(lg.id, 'competitionStructure', nextStructure);
                                if (nextStructure !== 'league-only') {
                                  const capacity = Number(draft.maxTeams ?? lg.maxTeams);
                                  const currentCount = Number(draft.knockoutTeamCount ?? lg.knockoutTeamCount ?? 4);
                                  updateLeagueDraftField(
                                    lg.id,
                                    'knockoutTeamCount',
                                    Math.max(2, Math.min(capacity, currentCount || 4))
                                  );
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              <option value="league-only">League phase only</option>
                              <option value="knockout-only">Knockout only</option>
                              <option value="league-and-knockout">League phase + knockouts</option>
                            </select>
                          </div>
                          {String(draft.competitionStructure ?? 'league-only') !== 'league-only' && (
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Qualifying Teams</label>
                              <input
                                type="number"
                                min={2}
                                max={Math.min(128, Number(draft.maxTeams ?? lg.maxTeams))}
                                step={1}
                                value={Number(draft.knockoutTeamCount ?? 4)}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'knockoutTeamCount', Number(e.target.value))}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                              />
                              <p className="mt-1 text-[10px] text-slate-500">
                                Non-power-of-two brackets receive automatic byes.
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">City / Region</label>
                            <input
                              type="text"
                              value={String(draft.city ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'city', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Province / State</label>
                            <input
                              type="text"
                              value={String(draft.region ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'region', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Country</label>
                            <input
                              type="text"
                              value={String(draft.country ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'country', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Field / Venue Name</label>
                            <input
                              type="text"
                              value={String(draft.venueName ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'venueName', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300 mb-1">Venue Location / Address</label>
                            <input
                              type="text"
                              value={String(draft.venueAddress ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'venueAddress', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Type</label>
                              <select
                                value={String(draft.indoorOutdoor ?? 'Outdoor Turf')}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'indoorOutdoor', e.target.value)}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                              >
                                <option value="Outdoor Turf">Outdoor Turf</option>
                                <option value="Indoor Dome">Indoor Dome</option>
                                <option value="Outdoor Grass">Outdoor Grass</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">Pitches</label>
                              <input
                                type="text"
                                value={String(draft.venueFields ?? '')}
                                onChange={(e) => updateLeagueDraftField(lg.id, 'venueFields', e.target.value)}
                                className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Day of Week</label>
                            <select
                              value={String(draft.dayOfWeek ?? 'Sunday')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'dayOfWeek', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                                <option key={d} value={d}>{d}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Format</label>
                            <select
                              value={String(draft.format ?? '7v7')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'format', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['5v5', '6v6', '7v7', '11v11'].map((f) => <option key={f} value={f}>{f}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Division</label>
                            <select
                              value={String(draft.division ?? 'Co-Ed')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'division', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-emerald-300 font-semibold"
                            >
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Co-Ed">Co-Ed</option>
                              {String(draft.leagueType ?? lg.leagueType) === 'Tournament' && (
                                <option value="Any">Any / Open to all</option>
                              )}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Skill Tier</label>
                            <select
                              value={String(draft.skillLevel ?? 'Competitive')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'skillLevel', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            >
                              {['Recreational', 'Intermediate', 'Competitive', 'Premier'].map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Full Team ($)</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={Number(draft.entryFeeTeam ?? 2500)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'entryFeeTeam', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Free Agent ($)</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={Number(draft.entryFeeSolo ?? 250)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'entryFeeSolo', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Max Teams</label>
                            <input
                              type="number"
                              min={0}
                              max={128}
                              step={1}
                              required
                              value={Number(draft.maxTeams ?? 10)}
                              onChange={(e) => {
                                const nextMaxTeams = Number(e.target.value);
                                updateLeagueDraftField(lg.id, 'maxTeams', nextMaxTeams);
                                if (Number.isInteger(nextMaxTeams) && nextMaxTeams >= 2 && nextMaxTeams <= 128) {
                                  const currentCount = Number(draft.knockoutTeamCount ?? 4);
                                  updateLeagueDraftField(
                                    lg.id,
                                    'knockoutTeamCount',
                                    Math.max(2, Math.min(nextMaxTeams, currentCount || 4))
                                  );
                                }
                              }}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              Enter 0 for an empty league. Set at least 2 before accepting teams or generating fixtures.
                            </p>
                          </div>
                          {String(draft.tournamentEventFormat ?? lg.tournamentEventFormat) === 'pickup-soccer' && (
                            <>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Pickup Player Cap</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={128}
                                  step={1}
                                  required
                                  value={Number(draft.maxPlayers ?? 14)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'maxPlayers', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Goalkeeper Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={Number(draft.maxPlayers ?? 14)}
                                  step={1}
                                  value={String(draft.pickupGoalkeeperCap ?? '')}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'pickupGoalkeeperCap', e.target.value)}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                                <p className="mt-1 text-[10px] text-slate-500">Blank means no role limit.</p>
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Outfield Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={Number(draft.maxPlayers ?? 14)}
                                  step={1}
                                  value={String(draft.pickupOutfieldCap ?? '')}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'pickupOutfieldCap', e.target.value)}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                                <p className="mt-1 text-[10px] text-slate-500">Includes DEF, MID and FWD.</p>
                              </div>
                            </>
                          )}
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Game Weeks</label>
                            <input
                              type="number"
                              min={1}
                              value={Number(draft.gameWeeks ?? 15)}
                              disabled={String(draft.competitionStructure ?? 'league-only') === 'knockout-only'}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gameWeeks', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Games / Wk</label>
                            <select
                              value={Number(draft.gamesPerWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gamesPerWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2 py-1.5 text-white"
                            >
                              <option value={1}>1x / wk</option>
                              <option value={2}>2x / wk</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Clock (Mins · 25/5/25)</label>
                            <input
                              type="number"
                              min={20}
                              value={Number(draft.gameDurationMins ?? 55)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'gameDurationMins', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Playoff Min GP</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.playoffMinGames ?? 2)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'playoffMinGames', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Max Roster</label>
                            <input
                              type="number"
                              min={5}
                              value={Number(draft.rosterMaxCap ?? 11)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'rosterMaxCap', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Players to Confirm</label>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={Number(draft.minPlayersToConfirm ?? 7)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'minPlayersToConfirm', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                          {String(draft.division ?? 'Co-Ed') === 'Co-Ed' && (
                            <>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Co-Ed M Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={Number(draft.coedMaleCap ?? 7)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'coedMaleCap', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-400 mb-1">Co-Ed F Cap</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={Number(draft.coedFemaleCap ?? 4)}
                                  onChange={(e) => updateLeagueDraftField(lg.id, 'coedFemaleCap', Number(e.target.value))}
                                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                                />
                              </div>
                            </>
                          )}
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Flip Hrs Left</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.deadlineHoursRemaining ?? 72)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'deadlineHoursRemaining', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 font-mono-num text-white"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Transfer Window Opens (Week)</label>
                            <input
                              type="number"
                              min={1}
                              max={Number(draft.transferDeadlineWeek ?? draft.gameWeeks ?? 1)}
                              value={Number(draft.transferWindowOpenWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferWindowOpenWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Transfer Window Ends (Week)</label>
                            <input
                              type="number"
                              min={1}
                              value={Number(draft.transferDeadlineWeek ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferDeadlineWeek', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Rank 8th–10th Extension (Weeks)</label>
                            <input
                              type="number"
                              min={0}
                              value={Number(draft.transferExtensionWeeks ?? 1)}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'transferExtensionWeeks', Number(e.target.value))}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Kickoff Date</label>
                            <input
                              type="text"
                              value={String(draft.startDate ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'startDate', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Match Time Window</label>
                            <input
                              type="text"
                              value={String(draft.matchTimeWindow ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'matchTimeWindow', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div className="space-y-2 sm:col-span-2">
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Program Image — League, Tournament, Pickup Soccer or Event
                            </label>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
                              disabled={imageUploading}
                              onChange={(e) => {
                                const input = e.currentTarget;
                                const file = input.files?.[0];
                                input.value = '';
                                if (file) {
                                  void handleProgramImageUpload(file, (imageUrl) =>
                                    updateLeagueDraftField(lg.id, 'imageUrl', imageUrl)
                                  );
                                }
                              }}
                              className="w-full text-[10px] text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-emerald-500 file:px-2 file:py-1 file:text-[10px] file:font-semibold file:text-slate-950"
                            />
                            <input
                              type="text"
                              value={String(draft.imageUrl ?? '')}
                              placeholder="Upload an image or paste a URL"
                              onChange={(e) => updateLeagueDraftField(lg.id, 'imageUrl', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                            {draft.imageUrl && (
                              <img
                                src={String(draft.imageUrl)}
                                alt={`${lg.name} image preview`}
                                className="h-24 w-full rounded-lg object-cover"
                              />
                            )}
                          </div>
                        </div>

                        {String(draft.leagueType ?? lg.leagueType) === 'Tournament' && (
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Tournament Event Dates</label>
                            <textarea
                              rows={3}
                              value={String(draft.tournamentEventDatesText ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'tournamentEventDatesText', e.target.value)}
                              placeholder={'2027-01-03\n2027-01-10\n2027-01-17'}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs font-mono-num text-white"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              Enter dates in order, one per line. One date runs all rounds on the same day; repeated dates are allowed. League-phase sessions come first, then knockouts; the last date is reused for remaining sessions or rounds.
                            </p>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">Description</label>
                            <textarea
                              rows={2}
                              value={String(draft.description ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'description', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">League Rules Summary</label>
                            <textarea
                              rows={2}
                              value={String(draft.rulesSummary ?? '')}
                              onChange={(e) => updateLeagueDraftField(lg.id, 'rulesSummary', e.target.value)}
                              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-1.5 text-white"
                            />
                          </div>
                        </div>

                        <div className="rounded-xl border border-white/10 bg-[#111821] p-3.5 space-y-3">
                          <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.managedByBallOut !== false}
                              onChange={(e) =>
                                updateLeagueDraftField(lg.id, 'managedByBallOut', e.target.checked)
                              }
                            />
                            <span>Managed by Ball Out Soccer</span>
                          </label>
                          {draft.managedByBallOut !== false ? (
                            <p className="text-[10px] text-slate-400">
                              Public contact: <span className="text-emerald-300">{account.email}</span>
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <input
                                type="email"
                                required
                                maxLength={254}
                                value={String(draft.hostEmail ?? '')}
                                onChange={(e) =>
                                  updateLeagueDraftField(lg.id, 'hostEmail', e.target.value)
                                }
                                placeholder="Host contact email"
                                className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                              />
                              <input
                                type="url"
                                maxLength={2048}
                                value={String(draft.hostSocialUrl ?? '')}
                                onChange={(e) =>
                                  updateLeagueDraftField(lg.id, 'hostSocialUrl', e.target.value)
                                }
                                placeholder="Host social media URL (optional)"
                                className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          {[
                            { key: 'isPlayoffsActive', label: 'Playoffs Active' },
                            { key: 'autoFlipEnabled', label: 'Co-Ed 4M/7F Auto-Flip' },
                            { key: 'rosterLocked', label: 'Lock Rosters' },
                            { key: 'requireAdminTransferSignOff', label: 'Admin Transfer Sign-Off' },
                          ].map((chk) => (
                            <label key={chk.key} className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(draft[chk.key])}
                                onChange={(e) => updateLeagueDraftField(lg.id, chk.key, e.target.checked)}
                              />
                              <span>{chk.label}</span>
                            </label>
                          ))}
                        </div>

                        {/* Inline Match Field, Date & Time Editor */}
                        {leagueMatches.length > 0 && (
                          <div className="pt-3 border-t border-white/10 space-y-2">
                            <div className="text-[11px] font-bold text-amber-300">
                              Edit Scheduled Match Fields, Dates &amp; Kickoff Times
                            </div>
                            <div className="space-y-2 max-h-60 overflow-y-auto">
                              {leagueMatches.map((m) => {
                                const md = matchDrafts[m.id] || {
                                  fieldNumber: m.fieldNumber,
                                  scheduledDate: m.scheduledDate,
                                  scheduledTime: m.scheduledTime,
                                };
                                const alertDraft = matchAlertDrafts[m.id] || {
                                  action: 'Cancelled' as const,
                                  message: '',
                                  scheduledDate: m.scheduledDate,
                                  scheduledTime: m.scheduledTime,
                                  fieldNumber: m.fieldNumber,
                                };
                                return (
                                  <div
                                    key={m.id}
                                    className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center rounded-lg border border-white/10 bg-[#111821] p-2"
                                  >
                                  <span className="sm:col-span-2 font-semibold text-white truncate">
                                    Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName}
                                  </span>
                                  <input
                                    type="text"
                                    value={md.fieldNumber}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, fieldNumber: e.target.value },
                                      }))
                                    }
                                    placeholder="Field / Pitch"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <input
                                    type="text"
                                    value={md.scheduledDate}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, scheduledDate: e.target.value },
                                      }))
                                    }
                                    placeholder="Date"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <input
                                    type="text"
                                    value={md.scheduledTime}
                                    onChange={(e) =>
                                      setMatchDrafts((p) => ({
                                        ...p,
                                        [m.id]: { ...md, scheduledTime: e.target.value },
                                      }))
                                    }
                                    placeholder="Time"
                                    className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handlePatchMatch(m)}
                                    className="rounded bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer"
                                  >
                                    Save Match
                                  </button>
                                  {m.scheduleAlertStatus && (
                                    <div className="sm:col-span-6 text-[11px] text-amber-200">
                                      {m.scheduleAlertStatus}: {m.scheduleAlertMessage}
                                    </div>
                                  )}
                                  {m.status === 'Scheduled' && m.scheduleAlertStatus !== 'Cancelled' && (
                                    <div className="sm:col-span-6 grid grid-cols-1 sm:grid-cols-6 gap-2 border-t border-white/10 pt-2">
                                      <select
                                        value={alertDraft.action}
                                        onChange={(event) =>
                                          setMatchAlertDrafts((current) => ({
                                            ...current,
                                            [m.id]: {
                                              ...alertDraft,
                                              action: event.target.value as 'Cancelled' | 'Delayed',
                                            },
                                          }))
                                        }
                                        className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                      >
                                        <option value="Cancelled">Cancel match</option>
                                        <option value="Delayed">Delay / reschedule</option>
                                      </select>
                                      {alertDraft.action === 'Delayed' && (
                                        <>
                                          <input
                                            type="date"
                                            value={alertDraft.scheduledDate}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, scheduledDate: event.target.value },
                                              }))
                                            }
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                          <input
                                            type="time"
                                            value={alertDraft.scheduledTime}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, scheduledTime: event.target.value },
                                              }))
                                            }
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                          <input
                                            type="text"
                                            value={alertDraft.fieldNumber}
                                            onChange={(event) =>
                                              setMatchAlertDrafts((current) => ({
                                                ...current,
                                                [m.id]: { ...alertDraft, fieldNumber: event.target.value },
                                              }))
                                            }
                                            placeholder="New field"
                                            className="rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                          />
                                        </>
                                      )}
                                      <input
                                        type="text"
                                        maxLength={500}
                                        value={alertDraft.message}
                                        onChange={(event) =>
                                          setMatchAlertDrafts((current) => ({
                                            ...current,
                                            [m.id]: { ...alertDraft, message: event.target.value },
                                          }))
                                        }
                                        placeholder="Reason / message for affected players"
                                        className="sm:col-span-2 rounded border border-white/15 bg-[#090D12] px-2 py-1 text-xs text-white"
                                      />
                                      <button
                                        type="button"
                                        disabled={!alertDraft.message.trim()}
                                        onClick={() => void handleScheduleAlert(m, alertDraft)}
                                        className="rounded bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                                      >
                                        {alertDraft.action === 'Cancelled' ? 'Cancel & Email' : 'Reschedule & Email'}
                                      </button>
                                      <div className="sm:col-span-6 text-[10px] text-slate-400">
                                        Email alerts use configured SMTP. Cancellation does not automatically refund payments.
                                      </div>
                                    </div>
                                  )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </form>
                        </section>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3B. CO-ED CHAMPION OF CHAMPIONS SUPER CUP MANAGER */}
      {section === 'supercup' && authRole === 'admin' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Link Divisions & Rules */}
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-amber-400" />
                  <h2 className="font-display text-2xl font-bold text-white">
                    Champion of Champions Super Cup Controls
                  </h2>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-emerald-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.championsCup.enabled}
                    onChange={async (e) => {
                      const r = await fetch('/api/super-cup', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ enabled: e.target.checked }),
                      });
                      if (r.ok) {
                        onDatabaseUpdate(await r.json());
                        setStatusMsg(`Super Cup tracker ${e.target.checked ? 'enabled' : 'hidden'} on homepage.`);
                      }
                    }}
                  />
                  <span>Show on Homepage</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Cup Title</label>
                  <input
                    type="text"
                    value={cupName}
                    onChange={(e) => setCupName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Season Label</label>
                  <input
                    type="text"
                    value={cupSeasonLabel}
                    onChange={(e) => setCupSeasonLabel(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Bonus Cash Prize & Free Entry Reward
                  </label>
                  <input
                    type="text"
                    value={cupBonusPrize}
                    onChange={(e) => setCupBonusPrize(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-amber-300 font-semibold"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  const r = await fetch('/api/super-cup', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      name: cupName,
                      seasonLabel: cupSeasonLabel,
                      bonusPrizeText: cupBonusPrize,
                    }),
                  });
                  if (r.ok) {
                    onDatabaseUpdate(await r.json());
                    setStatusMsg('Super Cup title & bonus cash prize saved.');
                  }
                }}
                className="min-h-[40px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Save Cup Title & Prize
              </button>

              {/* Co-Ed Gender Ratio & Anti-Ringer Rules */}
              <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-3 text-xs">
                <div className="font-semibold text-white">Co-Ed Fair-Play & Anti-Ringer Rules</div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={db.championsCup.enforceGenderRatio}
                      onChange={async (e) => {
                        const r = await fetch('/api/super-cup', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ enforceGenderRatio: e.target.checked }),
                        });
                        if (r.ok) onDatabaseUpdate(await r.json());
                      }}
                    />
                    <span>Enforce On-Field Co-Ed Gender Ratio</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Min Female on Pitch:</span>
                    <select
                      value={db.championsCup.minFemaleOnField}
                      onChange={async (e) => {
                        const r = await fetch('/api/super-cup', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ minFemaleOnField: Number(e.target.value) }),
                        });
                        if (r.ok) onDatabaseUpdate(await r.json());
                      }}
                      className="rounded border border-white/15 bg-[#111821] px-2.5 py-1 text-white font-mono-num"
                    >
                      <option value={1}>1 Female</option>
                      <option value={2}>2 Females</option>
                      <option value={3}>3 Females</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.championsCup.lockRostersToRegularSeason}
                    onChange={async (e) => {
                      const r = await fetch('/api/super-cup', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ lockRostersToRegularSeason: e.target.checked }),
                      });
                      if (r.ok) onDatabaseUpdate(await r.json());
                    }}
                  />
                  <span>
                    Lock Cup Rosters to Regular-Season Squads (Min {db.championsCup.minRegularSeasonGames} GP · Blocks Outside Ringers)
                  </span>
                </label>
              </div>

              {/* Link Any Leagues */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Linked Leagues ({db.championsCup.linkedLeagueIds.length} Selected — Auto-Scales Bracket)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch('/api/super-cup/generate-bracket', { method: 'POST' });
                      if (r.ok) {
                        onDatabaseUpdate(await r.json());
                        setStatusMsg('Auto-scaled knockout bracket refreshed from latest division leaders.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>Refresh Bracket</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {db.leagues.filter((league) => league.division === 'Co-Ed').map((lg) => {
                    const linked = db.championsCup.linkedLeagueIds.includes(lg.id);
                    return (
                      <label
                        key={lg.id}
                        className={`flex items-center justify-between rounded-xl border p-3 text-xs cursor-pointer ${
                          linked
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                            : 'border-white/10 bg-[#090D12] text-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={linked}
                            onChange={async (e) => {
                              const nextIds = e.target.checked
                                ? [...db.championsCup.linkedLeagueIds, lg.id]
                                : db.championsCup.linkedLeagueIds.filter((id) => id !== lg.id);
                              const r = await fetch('/api/super-cup', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ linkedLeagueIds: nextIds }),
                              });
                              if (r.ok) {
                                onDatabaseUpdate(await r.json());
                                setStatusMsg(
                                  `Super Cup updated to ${nextIds.length} division${nextIds.length === 1 ? '' : 's'} — bracket auto-scaled.`
                                );
                              }
                            }}
                          />
                          <span>{lg.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {lg.dayOfWeek.slice(0, 3)} · {lg.division}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live Seeds + Score Advancement */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
                <h3 className="font-display text-xl font-bold text-white">
                  Current Automatic Division Seeds
                </h3>
                <div className="divide-y divide-white/10 text-xs">
                  {computeChampionsCupSeeds(
                    db.championsCup.linkedLeagueIds,
                    db.leagues,
                    db.teams,
                    db.matches
                  ).map((sd) => {
                    const comp = checkCoEdTeamCompliance(sd.teamId, db.players, db.championsCup);
                    return (
                      <div key={sd.leagueId} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">
                            #{sd.seed} {sd.teamName}{' '}
                            <span className="text-slate-400 font-normal">({sd.divisionDay})</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {sd.pts} PTS · GD {sd.gd >= 0 ? `+${sd.gd}` : sd.gd} · Female Eligible:{' '}
                            <span className={comp.meetsGenderRatio ? 'text-emerald-400' : 'text-rose-400'}>
                              {comp.femaleEligibleCount}/{db.championsCup.minFemaleOnField}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono-num text-amber-300 font-semibold">Seed #{sd.seed}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-amber-400/25 bg-[#111821] p-6 space-y-3">
                <h3 className="font-display text-xl font-bold text-white">
                  Score & Advance Cup Knockout Matches
                </h3>
                {db.championsCup.matches.length === 0 ? (
                  <p className="text-xs text-slate-400">Link at least 2 leagues to generate the knockout bracket.</p>
                ) : (
                  <div className="space-y-3">
                    {db.championsCup.matches.map((cm) => {
                      const canScore =
                        cm.status !== 'Final' &&
                        !cm.homeTeamId.startsWith('TBD_') &&
                        !cm.awayTeamId.startsWith('TBD_');
                      const sc = cupScores[cm.id] || { home: 2, away: 1 };
                      return (
                        <div key={cm.id} className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 text-xs space-y-2">
                          <div className="flex justify-between text-slate-400">
                            <span className="font-semibold text-amber-300">{cm.bracketSlot}</span>
                            <span>{cm.status}</span>
                          </div>
                          <div className="font-semibold text-white">
                            {cm.homeTeamName} vs {cm.awayTeamName}
                          </div>
                          {cm.status === 'Final' ? (
                            <div className="font-mono-num text-emerald-400 font-bold">
                              Final Score: {cm.homeScore} — {cm.awayScore}
                            </div>
                          ) : canScore ? (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="number"
                                min={0}
                                value={sc.home}
                                onChange={(e) =>
                                  setCupScores((p) => ({
                                    ...p,
                                    [cm.id]: { ...sc, home: Number(e.target.value) },
                                  }))
                                }
                                className="w-14 rounded border border-white/15 bg-[#111821] px-2 py-1 text-center font-mono-num text-white"
                              />
                              <span className="text-slate-500">—</span>
                              <input
                                type="number"
                                min={0}
                                value={sc.away}
                                onChange={(e) =>
                                  setCupScores((p) => ({
                                    ...p,
                                    [cm.id]: { ...sc, away: Number(e.target.value) },
                                  }))
                                }
                                className="w-14 rounded border border-white/15 bg-[#111821] px-2 py-1 text-center font-mono-num text-white"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await fetch(`/api/super-cup/matches/${cm.id}/result`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ homeScore: sc.home, awayScore: sc.away }),
                                  });
                                  const data = await r.json();
                                  if (r.ok) {
                                    onDatabaseUpdate(data);
                                    setStatusMsg(`${cm.bracketSlot} finalized & winner advanced.`);
                                  } else {
                                    setStatusMsg(data.error || 'Could not save Cup match');
                                  }
                                }}
                                className="flex-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 cursor-pointer"
                              >
                                Finalize & Advance
                              </button>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500">Awaiting earlier round winner</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. STAFF, COO & PARTNER MANAGER */}
      {section === 'staff' && authRole === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="lg:col-span-2 rounded-2xl border border-emerald-400/20 bg-[#111821] p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-400" />
              <div>
                <h2 className="font-display text-xl font-bold text-white">Admin Access & Passwords</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Manage your password or provision an admin account. Passwords are stored as secure hashes.
                </p>
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <form onSubmit={handleChangeAdminPassword} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <h3 className="text-sm font-semibold text-white">Change your admin password</h3>
                <input
                  type="password"
                  required
                  maxLength={128}
                  autoComplete="current-password"
                  placeholder="Current password"
                  aria-label="Current admin password"
                  value={currentAdminPassword}
                  onChange={(event) => setCurrentAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="New password (12–128 characters)"
                  aria-label="New admin password"
                  value={newOwnAdminPassword}
                  onChange={(event) => setNewOwnAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  aria-label="Confirm new admin password"
                  value={confirmOwnAdminPassword}
                  onChange={(event) => setConfirmOwnAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={adminSecurityBusy}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  Change Password
                </button>
              </form>

              <form onSubmit={handleGrantAdminAccess} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <h3 className="text-sm font-semibold text-white">Provision a Super Admin</h3>
                <input
                  type="text"
                  required
                  maxLength={100}
                  autoComplete="name"
                  placeholder="Full name"
                  aria-label="New administrator name"
                  value={newAdminName}
                  onChange={(event) => setNewAdminName(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  placeholder="Email address"
                  aria-label="New administrator email"
                  value={newAdminEmail}
                  onChange={(event) => setNewAdminEmail(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Initial password (12–128 characters)"
                  aria-label="Initial password for new administrator"
                  value={newAdminPassword}
                  onChange={(event) => setNewAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <p className="text-xs text-slate-400">
                  This creates or promotes the account to site-owner access in the user table, resets its password, and signs out its other sessions.
                </p>
                <button
                  type="submit"
                  disabled={adminSecurityBusy}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  Provision Super Admin
                </button>
              </form>
            </div>
            {adminSecurityMessage && (
              <p role="status" className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-slate-200">
                {adminSecurityMessage}
              </p>
            )}
          </section>

          {/* Staff & Roles */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Staff, COO & Role Invite Manager
              </h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch('/api/staff', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: staffName,
                    email: staffEmail,
                    role: staffRole,
                    permissions: staffPerms.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                });
                if (res.ok) {
                  onDatabaseUpdate(await res.json());
                  setStaffName('');
                  setStaffEmail('');
                  setStatusMsg('Staff invite generated.');
                }
              }}
              className="space-y-2.5 rounded-xl border border-white/10 bg-[#090D12] p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Staff Name"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffMember['role'])}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                >
                  <option value="COO">COO (Chief Operating Officer)</option>
                  <option value="League Manager">League Manager</option>
                  <option value="Referee / Scorekeeper">Referee / Scorekeeper</option>
                  <option value="Worker / Field Staff">Worker / Field Staff</option>
                  <option value="Founder / Super Admin">Founder / Super Admin</option>
                </select>
                <input
                  type="text"
                  placeholder="Permissions (comma-separated)"
                  value={staffPerms}
                  onChange={(e) => setStaffPerms(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[38px] rounded-lg bg-emerald-500 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Generate Staff Invite Link
              </button>
            </form>

            <div className="divide-y divide-white/10">
              {db.staff.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">
                      {st.name} <span className="text-emerald-400">· {st.role}</span>
                    </div>
                    <div className="text-slate-400">
                      {st.permissions.join(' · ')} · Invite: <span className="font-mono text-amber-300">{st.inviteCode}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch(`/api/staff/${st.id}`, { method: 'DELETE' });
                      if (res.ok) onDatabaseUpdate(await res.json());
                    }}
                    className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Partners & Sponsors Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Handshake className="h-5 w-5 text-amber-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Partners & Sponsors Manager
              </h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch('/api/partners', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: ptName,
                    category: ptCategory,
                    tagline: ptTagline,
                    promoUrl: ptUrl || 'https://example.com',
                    status: 'Approved',
                  }),
                });
                if (res.ok) {
                  onDatabaseUpdate(await res.json());
                  setPtName('');
                  setPtTagline('');
                  setPtUrl('');
                }
              }}
              className="space-y-2.5 rounded-xl border border-white/10 bg-[#090D12] p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Sponsor / Venue Name"
                  value={ptName}
                  onChange={(e) => setPtName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
                <select
                  value={ptCategory}
                  onChange={(e) => setPtCategory(e.target.value as Partner['category'])}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                >
                  <option value="Local Sponsor">Local Sponsor</option>
                  <option value="Turf Venue">Turf Venue</option>
                  <option value="Equipment & Apparel">Equipment & Apparel</option>
                  <option value="Media Partner">Media Partner</option>
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="Offer / Description"
                value={ptTagline}
                onChange={(e) => setPtTagline(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="w-full min-h-[38px] rounded-lg bg-amber-400 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Add Approved Sponsor
              </button>
            </form>

            <div className="divide-y divide-white/10">
              {db.partners.map((pt) => (
                <div key={pt.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">
                      {pt.name}{' '}
                      <span className={pt.status === 'Approved' ? 'text-emerald-400' : 'text-amber-400'}>
                        ({pt.status})
                      </span>
                    </div>
                    <div className="text-slate-400">{pt.tagline}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pt.status === 'Pending' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await fetch(`/api/partners/${pt.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ status: 'Approved' }),
                          });
                          if (r.ok) onDatabaseUpdate(await r.json());
                        }}
                        className="rounded bg-emerald-500 px-2 py-1 text-[11px] font-semibold text-slate-950 cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await fetch(`/api/partners/${pt.id}`, { method: 'DELETE' });
                        if (r.ok) onDatabaseUpdate(await r.json());
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. PROMOS, WHATSAPP BLASTS, SUSPENSIONS & WAITLIST */}
      {section === 'ops' && authRole === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Promo Codes */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Promo Codes & Referrals
              </h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPromoBusy(true);
                setPromoStatus('');
                try {
                  const r = await fetch('/api/promos', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      code: promoCodeInput,
                      discountPercent: promoDiscountPercent,
                      description: promoDesc,
                    }),
                  });
                  const data = await r.json();
                  if (!r.ok) {
                    setPromoStatus(data.error || 'Could not create the promo code.');
                    return;
                  }
                  onDatabaseUpdate(data);
                  setPromoCodeInput('');
                  setPromoStatus('Promo code added.');
                } catch {
                  setPromoStatus('Could not reach the server. Please try again.');
                } finally {
                  setPromoBusy(false);
                }
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                required
                maxLength={64}
                placeholder="CODE (e.g. WINTER75)"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                className="flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-mono text-white"
              />
              <input
                type="number"
                aria-label="Discount percentage"
                min={1}
                max={100}
                step={1}
                required
                value={promoDiscountPercent}
                onChange={(e) => setPromoDiscountPercent(Number(e.target.value))}
                className="w-20 rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-xs font-mono-num text-white"
              />
              <span className="flex items-center text-xs text-slate-400">%</span>
              <button
                type="submit"
                disabled={promoBusy}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                {promoBusy ? 'Saving…' : 'Create'}
              </button>
            </form>

            {promoStatus && (
              <p role="status" aria-live="polite" className="text-xs text-slate-300">
                {promoStatus}
              </p>
            )}

            <div className="divide-y divide-white/10">
              {db.promoCodes.map((pr) => (
                <div key={pr.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-bold text-amber-300">{pr.code}</span>
                    <span className="text-slate-400 ml-2">
                      {pr.discountPercent !== undefined ? `${pr.discountPercent}% off` : `-$${pr.discountAmount || 0}`} · {pr.uses} uses
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={promoBusy}
                      onClick={async () => {
                        setPromoBusy(true);
                        setPromoStatus('');
                        try {
                          const r = await fetch(`/api/promos/${pr.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ active: !pr.active }),
                          });
                          const data = await r.json();
                          if (!r.ok) {
                            setPromoStatus(data.error || 'Could not update the promo code.');
                            return;
                          }
                          onDatabaseUpdate(data);
                          setPromoStatus(`${pr.code} ${pr.active ? 'paused' : 'activated'}.`);
                        } catch {
                          setPromoStatus('Could not reach the server. Please try again.');
                        } finally {
                          setPromoBusy(false);
                        }
                      }}
                      className={`rounded px-2.5 py-1 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                        pr.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {pr.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete promo code ${pr.code}`}
                      title={`Delete ${pr.code}`}
                      disabled={promoBusy}
                      onClick={async () => {
                        if (!window.confirm(`Delete promo code ${pr.code}? It will no longer be available for registrations.`)) {
                          return;
                        }
                        setPromoBusy(true);
                        setPromoStatus('');
                        try {
                          const r = await fetch(`/api/promos/${pr.id}`, { method: 'DELETE' });
                          const data = await r.json();
                          if (!r.ok) {
                            setPromoStatus(data.error || 'Could not delete the promo code.');
                            return;
                          }
                          onDatabaseUpdate(data);
                          setPromoStatus(`${pr.code} deleted.`);
                        } catch {
                          setPromoStatus('Could not reach the server. Please try again.');
                        } finally {
                          setPromoBusy(false);
                        }
                      }}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">Custom Stripe Payment Link</h2>
            </div>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                setPaymentLinkBusy(true);
                setPaymentLinkStatus('');
                setCreatedPaymentLink('');
                try {
                  const response = await fetch('/api/admin/payment-links', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      amount: Number(paymentLinkAmount),
                      email: paymentLinkEmail,
                      description: paymentLinkDescription,
                    }),
                  });
                  const data = await response.json();
                  if (data.checkoutUrl) setCreatedPaymentLink(data.checkoutUrl);
                  if (!response.ok) {
                    setPaymentLinkStatus(data.error || 'Could not create the payment link.');
                    return;
                  }
                  setPaymentLinkStatus(
                    data.emailSent ? 'Payment link emailed successfully.' : 'Payment link ready to copy and share.'
                  );
                } catch {
                  setPaymentLinkStatus('Could not reach the server. Please try again.');
                } finally {
                  setPaymentLinkBusy(false);
                }
              }}
              className="space-y-3"
            >
              <label className="block text-xs text-slate-300">
                Amount
                <input
                  type="number"
                  required
                  min={0.01}
                  step={0.01}
                  value={paymentLinkAmount}
                  onChange={(event) => setPaymentLinkAmount(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                Recipient email (optional)
                <input
                  type="email"
                  value={paymentLinkEmail}
                  onChange={(event) => setPaymentLinkEmail(event.target.value)}
                  placeholder="Leave blank to copy and share the link"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                Payment description (optional)
                <input
                  type="text"
                  maxLength={120}
                  value={paymentLinkDescription}
                  onChange={(event) => setPaymentLinkDescription(event.target.value)}
                  placeholder="Registration, uniform, or other payment"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                />
              </label>
              <button
                type="submit"
                disabled={paymentLinkBusy}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50"
              >
                {paymentLinkBusy ? 'Creating…' : 'Create payment link'}
              </button>
            </form>
            {paymentLinkStatus && (
              <p role="status" aria-live="polite" className="text-xs text-slate-300">
                {paymentLinkStatus}
              </p>
            )}
            {createdPaymentLink && (
              <div className="space-y-2 rounded-lg border border-white/10 bg-[#090D12] p-3">
                <input
                  readOnly
                  aria-label="Stripe payment URL"
                  value={createdPaymentLink}
                  className="w-full bg-transparent text-xs text-slate-300 outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(createdPaymentLink);
                    setCopiedPaymentLink(true);
                    setTimeout(() => setCopiedPaymentLink(false), 1800);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedPaymentLink ? 'Copied' : 'Copy link'}
                </button>
              </div>
            )}
          </div>

          {/* 1-Click WhatsApp / Email Blast */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-amber-400" />
              <h2 className="font-display text-xl font-bold text-white">
                1-Click WhatsApp / Email Blast
              </h2>
            </div>

            <div className="flex gap-2">
              {[
                { id: 'spots' as const, label: 'Open Spots' },
                { id: 'schedule' as const, label: 'Schedule Drop' },
                { id: 'weather' as const, label: 'Weather Update' },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBlastType(b.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    blastType === b.id ? 'bg-amber-400 text-slate-950' : 'bg-[#090D12] text-slate-300'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <textarea
              readOnly
              rows={3}
              value={blastTemplate}
              className="w-full rounded-xl border border-white/10 bg-[#090D12] p-3 text-xs text-slate-200"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(blastTemplate);
                setCopiedBlast(true);
                setTimeout(() => setCopiedBlast(false), 1800);
              }}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedBlast ? 'Copied to Clipboard!' : 'Copy for Captain WhatsApp Group'}</span>
            </button>
          </div>

          {/* Suspension Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
            <h2 className="font-display text-xl font-bold text-white">
              Red-Card Suspension Manager ({suspendedPlayers.length})
            </h2>
            {suspendedPlayers.length === 0 ? (
              <p className="text-xs text-slate-400">
                No active red-card suspensions. Players issued a Red Card in the Ref Scorekeeper appear here automatically.
              </p>
            ) : (
              suspendedPlayers.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg bg-[#090D12] p-3 text-xs">
                  <span className="font-semibold text-rose-400">{p.name} (Suspended Next Match)</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch(`/api/players/${p.id}/clear-suspension`, { method: 'POST' });
                      if (r.ok) onDatabaseUpdate(await r.json());
                    }}
                    className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer"
                  >
                    Mark Served
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Waitlist Capture Viewer */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
            <h2 className="font-display text-xl font-bold text-white">
              Early-Bird Interest & Waitlist ({db.waitlist.length})
            </h2>
            <div className="divide-y divide-white/10 max-h-48 overflow-y-auto">
              {db.waitlist.map((w) => {
                const lg = db.leagues.find((l) => l.id === w.leagueId);
                return (
                  <div key={w.id} className="py-2 flex justify-between text-xs">
                    <div>
                      <span className="font-semibold text-white">{w.name}</span>
                      <span className="text-slate-400 ml-2">({w.entryType}) · {w.email}</span>
                    </div>
                    <span className="text-emerald-400">{lg?.name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 6. CITIES, VENUES & FIELDS MANAGER (ZERO PRE-LOADED DEFAULTS; FULL EDIT EVERYTHING) */}
      {section === 'venues' && authRole === 'admin' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Multi-Season Venue Utilization</h2>
              <p className="mt-1 text-xs text-slate-400">
                Compare booked matches, occupancy, sell-outs, and the observed registration span by field, weekday, and kickoff across seasons.
              </p>
            </div>
            {venueUtilization.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm text-slate-400">
                Venue utilization will appear after matches are scheduled.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[880px] text-left text-xs">
                  <thead className="bg-[#090D12] text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Venue / field</th>
                      <th className="px-3 py-2.5 font-semibold">Day / kickoff</th>
                      <th className="px-3 py-2.5 font-semibold">Seasons</th>
                      <th className="px-3 py-2.5 font-semibold">Matches</th>
                      <th className="px-3 py-2.5 font-semibold">Occupancy</th>
                      <th className="px-3 py-2.5 font-semibold">Sell-outs</th>
                      <th className="px-3 py-2.5 font-semibold">Avg. registration span</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {venueUtilization.slice(0, 30).map((row, index) => (
                      <tr key={`${row.venue}-${row.field}-${row.day}-${row.time}-${index}`}>
                        <td className="px-3 py-2.5 text-white">
                          <span className="font-semibold">{row.venue}</span>
                          <span className="ml-2 text-slate-400">{row.field}</span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{row.day} · {row.time}</td>
                        <td className="px-3 py-2.5 text-slate-300">{row.seasons}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {row.matches}{row.cancelled > 0 ? ` (${row.cancelled} cancelled)` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{row.fillRate.toFixed(0)}%</td>
                        <td className="px-3 py-2.5 text-amber-300">{row.sellouts} / {row.seasons}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {row.averageFillHours === undefined
                            ? 'Insufficient registration timestamps'
                            : `${row.averageFillHours.toFixed(1)} hours`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[10px] text-slate-500">
              Registration span is measured from the earliest to latest recorded registration completion for sold-out seasons; older records without timestamps are excluded.
            </p>
          </section>

          {/* Free-Text City Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Multi-City Manager ({db.cities.length})
                </h2>
                <p className="text-xs text-slate-400">
                  Add, rename, or remove cities anytime. Changes automatically sync to all fields, leagues, and homepage filters.
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCityName.trim()) return;
                  const r = await fetch('/api/cities', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: newCityName.trim() }),
                  });
                  if (r.ok) {
                    onDatabaseUpdate(await r.json());
                    setNewCityName('');
                    setStatusMsg(`City "${newCityName.trim()}" added.`);
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  required
                  placeholder="Type City Name (e.g. Toronto)"
                  value={newCityName}
                  onChange={(e) => setNewCityName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Add City
                </button>
              </form>
            </div>

            {db.cities.length === 0 ? (
              <p className="text-xs text-slate-500">
                No cities pre-loaded. Cities are created automatically when you add a venue/league or add one above.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {db.cities.map((c) => (
                  <div
                    key={c}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-xs text-white"
                  >
                    {editingCity === c ? (
                      <>
                        <input
                          type="text"
                          value={editingCityValue}
                          onChange={(e) => setEditingCityValue(e.target.value)}
                          className="w-28 rounded border border-white/20 bg-[#111821] px-2 py-0.5 text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await fetch('/api/cities', {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ oldName: c, newName: editingCityValue }),
                            });
                            if (r.ok) {
                              onDatabaseUpdate(await r.json());
                              setEditingCity('');
                              setStatusMsg(`Renamed city "${c}" to "${editingCityValue}".`);
                            }
                          }}
                          className="text-emerald-400 font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </>
                    ) : (
                      <>
                        <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="font-semibold">{c}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCity(c);
                            setEditingCityValue(c);
                          }}
                          className="text-slate-400 hover:text-white cursor-pointer"
                          title="Rename City"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await fetch(`/api/cities/${encodeURIComponent(c)}`, { method: 'DELETE' });
                            if (r.ok) onDatabaseUpdate(await r.json());
                          }}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          title="Delete City"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] divide-y divide-white/10">
              <div className="p-5 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white">
                  Active Fields &amp; Venues ({db.venues.length})
                </h2>
                <span className="text-[11px] text-slate-400">All fields &amp; locations editable</span>
              </div>

              {db.venues.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No pre-loaded venues. Type a field/venue manually on the right or directly inside the Create League builder.
                </div>
              ) : (
                db.venues.map((v) => {
                  const isEditingVen = editingVenueId === v.id;
                  return (
                    <div key={v.id} className="p-5 space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">
                            {v.name} <span className="text-emerald-400 font-normal">· {v.city}</span>
                          </div>
                          <div className="text-slate-400">
                            {v.indoorOutdoor || 'Outdoor Turf'} · {v.neighborhood} · {v.address}
                          </div>
                          <div className="font-mono-num text-amber-300 mt-0.5">{v.fields.join(' · ')}</div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingVen) {
                                setEditingVenueId('');
                              } else {
                                setEditingVenueId(v.id);
                                setVenueDraft({
                                  name: v.name,
                                  city: v.city,
                                  address: v.address,
                                  neighborhood: v.neighborhood,
                                  indoorOutdoor: v.indoorOutdoor || 'Outdoor Turf',
                                  surface: v.surface,
                                  mapsUrl: v.mapsUrl,
                                  fieldsText: v.fields.join(', '),
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-300 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>{isEditingVen ? 'Cancel' : 'Edit Field / Location'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await fetch(`/api/venues/${v.id}`, { method: 'DELETE' });
                              if (r.ok) {
                                onDatabaseUpdate(await r.json());
                                setStatusMsg(`Removed venue "${v.name}".`);
                              }
                            }}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingVen && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const fieldsArr = (venueDraft.fieldsText || '')
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const r = await fetch(`/api/venues/${v.id}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                name: venueDraft.name,
                                city: venueDraft.city,
                                address: venueDraft.address,
                                neighborhood: venueDraft.neighborhood,
                                indoorOutdoor: venueDraft.indoorOutdoor,
                                surface: venueDraft.surface,
                                mapsUrl: venueDraft.mapsUrl,
                                fields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                              }),
                            });
                            if (r.ok) {
                              onDatabaseUpdate(await r.json());
                              setEditingVenueId('');
                              setStatusMsg(`Updated venue "${venueDraft.name}" (${venueDraft.city}).`);
                            }
                          }}
                          className="rounded-xl border border-emerald-500/30 bg-[#090D12] p-3.5 space-y-2.5"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              placeholder="Field / Venue Name"
                              value={venueDraft.name || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, name: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="City"
                              value={venueDraft.city || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, city: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Street Address"
                              value={venueDraft.address || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, address: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Neighborhood / Area"
                              value={venueDraft.neighborhood || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, neighborhood: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <select
                              value={venueDraft.indoorOutdoor || 'Outdoor Turf'}
                              onChange={(e) =>
                                setVenueDraft((p) => ({
                                  ...p,
                                  indoorOutdoor: e.target.value as Venue['indoorOutdoor'],
                                }))
                              }
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            >
                              <option value="Outdoor Turf">Outdoor Turf</option>
                              <option value="Indoor Dome">Indoor Dome</option>
                              <option value="Outdoor Grass">Outdoor Grass</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Surface (e.g. FIFA Synthetic Turf)"
                              value={venueDraft.surface || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, surface: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Pitch / Field Numbers (comma-separated)"
                              value={venueDraft.fieldsText || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, fieldsText: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Google Maps Link"
                              value={venueDraft.mapsUrl || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, mapsUrl: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                          </div>
                          <button
                            type="submit"
                            className="rounded-lg bg-emerald-500 px-4 py-1.5 font-semibold text-slate-950 cursor-pointer"
                          >
                            Save Venue &amp; Location Changes
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await fetch('/api/venues', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    city: venueCity,
                    name: venueName,
                    address: venueAddress,
                    neighborhood: venueNeighborhood || venueCity,
                    indoorOutdoor: venueIndoorOutdoor,
                    surface: venueSurface,
                    fields: venueFieldsText.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                });
                const data = await r.json();
                if (r.ok) {
                  onDatabaseUpdate(data);
                  setVenueName('');
                  setVenueAddress('');
                  setVenueCity('');
                  setVenueNeighborhood('');
                  setStatusMsg(`Added field venue "${venueName}" in ${venueCity}.`);
                } else {
                  setStatusMsg(data.error || 'Could not add venue');
                }
              }}
              className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3 self-start"
            >
              <h3 className="font-display text-xl font-bold text-white">Add Custom Turf Venue</h3>
              <input
                type="text"
                required
                placeholder="City (e.g. Toronto, Ottawa, Mississauga)"
                value={venueCity}
                onChange={(e) => setVenueCity(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Venue / Field Name (Type Manually)"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Street Address"
                value={venueAddress}
                onChange={(e) => setVenueAddress(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Neighborhood / Area"
                  value={venueNeighborhood}
                  onChange={(e) => setVenueNeighborhood(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <select
                  value={venueIndoorOutdoor}
                  onChange={(e) => setVenueIndoorOutdoor(e.target.value as Venue['indoorOutdoor'])}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                >
                  <option value="Outdoor Turf">Outdoor Turf</option>
                  <option value="Indoor Dome">Indoor Dome</option>
                  <option value="Outdoor Grass">Outdoor Grass</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Surface Type"
                  value={venueSurface}
                  onChange={(e) => setVenueSurface(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Field #s (Turf 1, Turf 2)"
                  value={venueFieldsText}
                  onChange={(e) => setVenueFieldsText(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[40px] rounded-lg bg-emerald-500 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Save Custom Venue
              </button>
            </form>
          </div>
        </div>
      )}

      {section === 'managers' && authRole === 'admin' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <h2 className="font-display text-xl font-bold text-white">Season League Managers</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
              Invite a manager by email. They can view this season’s schedule and standings, add roster participants, and enter or correct scores. Their access ends at the season end date or when you mark the season completed.
            </p>
            <form
              className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              onSubmit={async (event) => {
                event.preventDefault();
                setManagerActionId('create');
                setStatusMsg('');
                try {
                  const token = await account.getToken();
                  if (!token) throw new Error('Sign in with an administrator account to add a manager.');
                  const response = await fetch(`/api/admin/leagues/${managerLeagueId}/managers`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ email: managerEmail }),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error || 'Could not invite league manager.');
                  setManagerEmail('');
                  setStatusMsg(result.message || 'League manager invitation sent.');
                  const listResponse = await fetch(`/api/admin/leagues/${managerLeagueId}/managers`, {
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  const listResult = await listResponse.json();
                  if (!listResponse.ok) throw new Error(listResult.error || 'Manager invited, but list refresh failed.');
                  setLeagueManagers(listResult.managers as LeagueManagerRow[]);
                } catch (error) {
                  setStatusMsg(error instanceof Error ? error.message : 'Could not invite league manager.');
                } finally {
                  setManagerActionId('');
                }
              }}
            >
              <label className="text-xs text-slate-400">
                Season / competition
                <select
                  required
                  value={managerLeagueId}
                  onChange={(event) => setManagerLeagueId(event.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-400">
                Manager email
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={managerEmail}
                  onChange={(event) => setManagerEmail(event.target.value)}
                  placeholder="manager@example.com"
                  className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>
              <button
                type="submit"
                disabled={!managerLeagueId || managerActionId !== ''}
                className="self-end min-h-11 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 disabled:opacity-50"
              >
                {managerActionId === 'create' ? 'Sending code…' : 'Email manager code'}
              </button>
            </form>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
            <div className="border-b border-white/10 px-5 py-4">
              <h3 className="font-display text-lg font-bold text-white">
                {db.leagues.find((league) => league.id === managerLeagueId)?.name || 'Selected season'} · Manager access
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                A code is sent to the manager’s email. If it is not received, set a custom password and share it securely.
              </p>
            </div>
            {leagueManagers.length === 0 ? (
              <p className="p-5 text-xs text-slate-400">No managers have been invited to this season.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {leagueManagers.map((manager) => {
                  const revoked = Boolean(manager.revokedAt);
                  return (
                    <li key={manager.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-white">{manager.email}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {revoked ? 'Access revoked' : `Access ends ${new Date(manager.expiresAt).toLocaleDateString()}`}
                        </p>
                      </div>
                      {!revoked && (
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="password"
                            autoComplete="new-password"
                            minLength={12}
                            maxLength={128}
                            value={managerPasswordDrafts[manager.id] || ''}
                            onChange={(event) => setManagerPasswordDrafts((current) => ({
                              ...current,
                              [manager.id]: event.target.value,
                            }))}
                            placeholder="Custom password (12+ chars)"
                            aria-label={`Custom password for ${manager.email}`}
                            className="min-h-9 w-52 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white placeholder:text-slate-500"
                          />
                          <button
                            type="button"
                            disabled={managerActionId !== '' || (managerPasswordDrafts[manager.id] || '').length < 12}
                            onClick={async () => {
                              setManagerActionId(manager.id);
                              try {
                                const token = await account.getToken();
                                if (!token) throw new Error('Sign in with an administrator account first.');
                                const response = await fetch(
                                  `/api/admin/leagues/${managerLeagueId}/managers/${manager.id}/recovery-password`,
                                  {
                                    method: 'POST',
                                    headers: {
                                      'Content-Type': 'application/json',
                                      Authorization: `Bearer ${token}`,
                                    },
                                    body: JSON.stringify({ password: managerPasswordDrafts[manager.id] }),
                                  }
                                );
                                const result = await response.json();
                                if (!response.ok) throw new Error(result.error || 'Could not save custom password.');
                                setManagerPasswordDrafts((current) => ({ ...current, [manager.id]: '' }));
                                setStatusMsg(result.message || 'Custom password saved and sessions reset.');
                              } catch (error) {
                                setStatusMsg(error instanceof Error ? error.message : 'Could not save custom password.');
                              } finally {
                                setManagerActionId('');
                              }
                            }}
                            className="min-h-9 rounded-lg border border-amber-400/25 px-3 py-2 text-xs font-semibold text-amber-200 disabled:opacity-50"
                          >
                            {managerActionId === manager.id ? 'Saving…' : 'Set password'}
                          </button>
                          <button
                            type="button"
                            disabled={managerActionId !== ''}
                            onClick={async () => {
                              if (!window.confirm(`Revoke ${manager.email}'s access to this season?`)) return;
                              setManagerActionId(manager.id);
                              try {
                                const token = await account.getToken();
                                if (!token) throw new Error('Sign in with an administrator account first.');
                                const response = await fetch(
                                  `/api/admin/leagues/${managerLeagueId}/managers/${manager.id}`,
                                  { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
                                );
                                const result = await response.json();
                                if (!response.ok) throw new Error(result.error || 'Could not revoke manager access.');
                                setLeagueManagers((current) =>
                                  current.map((entry) =>
                                    entry.id === manager.id ? { ...entry, revokedAt: new Date().toISOString() } : entry
                                  )
                                );
                                setStatusMsg(`Access revoked for ${manager.email}.`);
                              } catch (error) {
                                setStatusMsg(error instanceof Error ? error.message : 'Could not revoke manager access.');
                              } finally {
                                setManagerActionId('');
                              }
                            }}
                            className="min-h-9 rounded-lg border border-rose-400/25 px-3 py-2 text-xs font-semibold text-rose-200 disabled:opacity-50"
                          >
                            Revoke access
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {section === 'rosters' && authRole === 'admin' && (
        <div className="space-y-5">
          {rosterNotice && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2.5 text-xs ${
                rosterNotice.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {rosterNotice.message}
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
            <div className="flex flex-col gap-3 border-b border-white/10 p-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-white">Registered Participants</h2>
                <p className="mt-1 text-xs text-slate-400">
                  View everyone registered in a league, tournament, pickup session, or event. Removing a person does not automatically refund payments.
                </p>
              </div>
              <label className="w-full text-xs text-slate-400 sm:max-w-xs">
                Competition
                <select
                  value={rosterLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    setRosterLeagueId(nextLeagueId);
                    setRosterTeamId(db.teams.find((team) => team.leagueId === nextLeagueId)?.id || '');
                  }}
                  className="mt-1 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {db.leagues.map((league) => {
                    const category =
                      league.leagueType === 'League'
                        ? 'League'
                        : isPickupTournamentFormat(league.tournamentEventFormat)
                          ? `Pickup ${league.sport || 'Soccer'}`
                          : league.tournamentEventFormat === 'two-team-event'
                            ? 'Event'
                            : 'Tournament';
                    return (
                      <option key={league.id} value={league.id}>
                        {league.name} · {category}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
            {!rosterManagerLeague ? (
              <p className="p-5 text-xs text-slate-400">No competitions are available.</p>
            ) : rosterLeagueParticipants.length === 0 ? (
              <p className="p-5 text-xs text-slate-400">
                No participants are currently registered in {rosterManagerLeague.name}.
              </p>
            ) : (
              <ul className="divide-y divide-white/5">
                {rosterLeagueParticipants.map((player) => {
                  const playerTeam = db.teams.find((team) => team.id === player.teamId);
                  return (
                    <li
                      key={player.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">{player.name}</span>
                          {player.isCaptain && (
                            <span className="rounded border border-emerald-500/20 bg-emerald-500/5 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Captain
                            </span>
                          )}
                        </div>
                        <p className="mt-1 break-all text-xs text-slate-400">
                          {player.email} · {playerTeam?.name || 'Unassigned'} · {player.position} · {player.gender || 'Male'}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          {player.registrationStatus || 'Pending Payment'} · ${player.registrationPaidAmount || 0} paid ·{' '}
                          {player.waiverSigned ? 'Waiver signed' : 'Waiver pending'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRosterNotice(null);
                          setParticipantPendingRemoval(player);
                        }}
                        disabled={removingParticipantId !== ''}
                        aria-label={`Remove ${player.name} from ${rosterManagerLeague.name}`}
                        className="min-h-9 shrink-0 rounded-lg border border-rose-400/25 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {removingParticipantId === player.id ? 'Removing…' : 'Remove participant'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-500/25 bg-[#111821] p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-xl font-bold text-white">Create a Team and Add Its Captain</h2>
              <p className="mt-1 text-xs text-slate-400">
                Choose any league, create the team, and link its captain by email. This does not record payment or sign a waiver.
              </p>
            </div>
            <form onSubmit={handleAdminCreateTeam} className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>League</span>
                <select
                  required
                  value={adminTeamLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    const nextLeague = db.leagues.find((league) => league.id === nextLeagueId);
                    setAdminTeamLeagueId(nextLeagueId);
                    setAdminTeamCaptainGender(nextLeague?.division === 'Female' ? 'Female' : 'Male');
                  }}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  <option value="" disabled>Select league</option>
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Team name</span>
                <input
                  required
                  maxLength={100}
                  value={adminTeamName}
                  onChange={(event) => setAdminTeamName(event.target.value)}
                  placeholder="Team name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain / player name</span>
                <input
                  required
                  maxLength={100}
                  value={adminTeamCaptainName}
                  onChange={(event) => setAdminTeamCaptainName(event.target.value)}
                  placeholder="Full name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain email</span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={adminTeamCaptainEmail}
                  onChange={(event) => setAdminTeamCaptainEmail(event.target.value)}
                  placeholder="captain@example.com"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain gender</span>
                <select
                  required
                  value={adminTeamCaptainGender}
                  onChange={(event) => setAdminTeamCaptainGender(event.target.value as 'Male' | 'Female')}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {adminTeamGenderOptions.map((gender) => (
                    <option key={gender} value={gender}>{gender}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Captain position</span>
                <select
                  required
                  value={adminTeamCaptainPosition}
                  onChange={(event) =>
                    setAdminTeamCaptainPosition(event.target.value as Player['position'])
                  }
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                    <option key={position} value={position}>{position}</option>
                  ))}
                </select>
              </label>

              <div className="sm:col-span-2">
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  Any team fee remains unpaid, and the captain&apos;s waiver stays unsigned. Team capacity and the selected league&apos;s roster rules still apply.
                </p>
                <button
                  type="submit"
                  disabled={busy || !adminTeamLeague}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {busy ? 'Creating team…' : 'Create team & add captain'}
                </button>
              </div>
            </form>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-xl font-bold text-white">Add a Player to a Team</h2>
              <p className="mt-1 text-xs text-slate-400">
                Add a player to any league roster. Existing player emails are blocked; use the transfer process for roster changes.
              </p>
            </div>

            {!account.isSignedIn ? (
              <div className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-amber-200">
                  Sign in with a verified database administrator account to add players.
                </p>
                <button
                  type="button"
                  onClick={account.openSignIn}
                  className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            ) : null}

            <form onSubmit={handleAdminAddRosterPlayer} className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>League</span>
                <select
                  required
                  value={rosterLeagueId}
                  onChange={(event) => {
                    const nextLeagueId = event.target.value;
                    const nextLeague = db.leagues.find((league) => league.id === nextLeagueId);
                    setRosterLeagueId(nextLeagueId);
                    setRosterTeamId(db.teams.find((team) => team.leagueId === nextLeagueId)?.id || '');
                    setRosterPlayerGender(nextLeague?.division === 'Female' ? 'Female' : 'Male');
                  }}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  <option value="" disabled>Select league</option>
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Team</span>
                <select
                  required
                  value={rosterTeamId}
                  onChange={(event) => setRosterTeamId(event.target.value)}
                  disabled={rosterManagerTeams.length === 0}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white disabled:opacity-50"
                >
                  <option value="" disabled>Select team</option>
                  {rosterManagerTeams.map((team) => (
                    <option key={team.id} value={team.id}>{team.name}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Player name</span>
                <input
                  required
                  maxLength={100}
                  value={rosterPlayerName}
                  onChange={(event) => setRosterPlayerName(event.target.value)}
                  placeholder="Full name"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Email</span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={rosterPlayerEmail}
                  onChange={(event) => setRosterPlayerEmail(event.target.value)}
                  placeholder="player@example.com"
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white placeholder:text-slate-600"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Division gender</span>
                <select
                  required
                  value={rosterPlayerGender}
                  onChange={(event) => setRosterPlayerGender(event.target.value as 'Male' | 'Female')}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {rosterGenderOptions.map((gender) => (
                    <option key={gender} value={gender}>{gender}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-slate-300">
                <span>Position</span>
                <select
                  required
                  value={rosterPlayerPosition}
                  onChange={(event) => setRosterPlayerPosition(event.target.value as Player['position'])}
                  className="min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
                >
                  {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => (
                    <option key={position} value={position}>{position}</option>
                  ))}
                </select>
              </label>

              <div className="sm:col-span-2">
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  This creates an unpaid, waiver-pending player record. It does not record payment or sign a waiver on the player&apos;s behalf.
                  {rosterManagerTeam && ` Current roster: ${rosterManagerPlayers.length}/${rosterManagerTeam.rosterLimit}.`}
                </p>
                <button
                  type="submit"
                  disabled={busy || !rosterManagerLeague || !rosterManagerTeam}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {busy ? 'Adding player…' : 'Add to team'}
                </button>
              </div>
            </form>
          </div>

          {rosterManagerTeam && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
              <div className="border-b border-white/10 px-5 py-4">
                <h3 className="font-display text-lg font-bold text-white">{rosterManagerTeam.name} Roster</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {rosterManagerLeague?.name} · {rosterManagerPlayers.length} player{rosterManagerPlayers.length === 1 ? '' : 's'}
                </p>
              </div>
              {rosterManagerPlayers.length === 0 ? (
                <p className="p-5 text-xs text-slate-400">No players are currently assigned to this team.</p>
              ) : (
                <ul className="divide-y divide-white/5">
                  {rosterManagerPlayers.map((player) => (
                    <li key={player.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-semibold text-white">{player.name}</div>
                        <div className="mt-0.5 text-xs text-slate-400">{player.email} · {player.position} · {player.gender || 'Male'}</div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[10px] font-semibold">
                        <span className="rounded-md border border-amber-500/20 bg-amber-500/5 px-2 py-1 text-amber-300">
                          {player.registrationStatus || 'Pending Payment'}
                        </span>
                        <span className={`rounded-md border px-2 py-1 ${
                          player.waiverSigned
                            ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-300'
                            : 'border-amber-500/20 bg-amber-500/5 text-amber-300'
                        }`}>
                          {player.waiverSigned ? 'Waiver signed' : 'Waiver pending'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {section === 'hosts' && authRole === 'admin' && <PlatformHostManagement />}

      {section === 'plans' && authRole === 'admin' && (
        <section className="space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Organizer Plans &amp; Pricing</h2>
            <p className="mt-1 text-sm text-slate-400">
              Configure the public CAD prices for each billing option. Prices are displayed on Plans &amp; Pricing.
              Checkout is not enabled until its payment flow is configured.
            </p>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            {hostingPlansDraft.map((plan) => (
              <article key={plan.id} className="space-y-4 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={plan.active}
                      onChange={(event) => updateHostingPlan(plan.id, { active: event.target.checked })}
                    />
                    Public
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  Plan name
                  <input
                    value={plan.name}
                    maxLength={80}
                    onChange={(event) => updateHostingPlan(plan.id, { name: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Description
                  <textarea
                    value={plan.description}
                    maxLength={500}
                    onChange={(event) => updateHostingPlan(plan.id, { description: event.target.value })}
                    rows={2}
                    className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['monthlyPriceCad', 'Monthly'],
                    ['perSeasonPriceCad', 'Per season'],
                    ['perEventPriceCad', 'Per event'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-slate-400">
                      {label} CAD
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="0.01"
                        value={plan[field] ?? ''}
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, { [field]: raw === '' ? null : Number(raw) });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                  ))}
                </div>
                <label className="block text-xs text-slate-400">
                  Features (one per line)
                  <textarea
                    value={plan.features.join('\n')}
                    onChange={(event) =>
                      updateHostingPlan(plan.id, {
                        features: event.target.value.split('\n').map((feature) => feature.trim()).filter(Boolean),
                      })
                    }
                    rows={4}
                    className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
              </article>
            ))}
          </div>
          <button
            type="button"
            disabled={savingHostingPlans}
            onClick={() => void handleSaveHostingPlans()}
            className="min-h-11 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {savingHostingPlans ? 'Saving…' : 'Save organizer plans'}
          </button>
        </section>
      )}

      {/* 7. PAYMENTS LEDGER (PLAYER-FORMED TEAMS) */}
      {section === 'payments' && authRole === 'admin' && (
        <div className="rounded-2xl border border-white/10 bg-[#111821] overflow-hidden">
          <div className="border-b border-white/10 bg-emerald-500/5 p-5">
            <h2 className="font-display text-lg font-bold text-white">Automatic Team Balance Due Dates</h2>
            <p className="mt-1 text-xs text-slate-400">
              Saved cards are charged on the due date. Captains can pay the outstanding balance at any time, and you can extend the date even after a league starts.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {db.leagues.map((league) => {
                const dueDate = Object.prototype.hasOwnProperty.call(balanceDueDateDrafts, league.id)
                  ? balanceDueDateDrafts[league.id]
                  : league.teamBalanceDueDate || '';
                return (
                  <form
                    key={league.id}
                    className="flex flex-wrap items-end gap-2 rounded-xl border border-white/10 bg-[#090D12] p-3"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!dueDate) {
                        setStatusMsg('Choose a due date for automatic team balance collection.');
                        return;
                      }
                      setSavingBalanceDueDateLeagueId(league.id);
                      try {
                        const token = await account.getToken();
                        if (!token) throw new Error('Sign in with an authorized admin account first.');
                        const response = await fetch(`/api/admin/leagues/${league.id}/team-balance-due-date`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                          },
                          body: JSON.stringify({ dueDate }),
                        });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || 'Could not save the team balance due date.');
                        onDatabaseUpdate(result.db);
                        setBalanceDueDateDrafts((current) => ({ ...current, [league.id]: dueDate }));
                        setStatusMsg(
                          `Team balance collection is scheduled for ${league.name} on ${dueDate}.`
                        );
                      } catch (error) {
                        setStatusMsg(error instanceof Error ? error.message : 'Could not save the due date.');
                      } finally {
                        setSavingBalanceDueDateLeagueId('');
                      }
                    }}
                  >
                    <label className="min-w-[180px] flex-1 text-[10px] text-slate-400">
                      {league.name} · team balance due
                      <input
                        type="date"
                        required
                        value={dueDate}
                        onChange={(event) =>
                          setBalanceDueDateDrafts((current) => ({
                            ...current,
                            [league.id]: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-sm text-white"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingBalanceDueDateLeagueId === league.id || !account.isSignedIn || !account.emailVerified}
                      className="min-h-10 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {savingBalanceDueDateLeagueId === league.id ? 'Saving...' : 'Save Due Date'}
                    </button>
                  </form>
                );
              })}
            </div>
          </div>
          <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Fee &amp; Payment Ledger (Player-Formed Teams)
              </h2>
              <p className="text-xs text-slate-400">
                Admin does not manually register teams. Squads appear here once players create and join teams in the League Hub.
              </p>
            </div>
            <span className="text-xs text-slate-400 shrink-0">{db.teams.length} Teams</span>
          </div>
          {db.teams.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No player-formed teams registered yet. Teams appear here automatically as soon as players create or join squads in the League Hub &amp; Clubhouse.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-[#090D12] text-[11px] font-semibold text-slate-400">
                    <th className="py-3 px-4">Team</th>
                    <th className="py-3 px-4">League</th>
                    <th className="py-3 px-3 text-right">Total Fee</th>
                    <th className="py-3 px-3 text-right">Paid</th>
                    <th className="py-3 px-3 text-right">Due</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {db.teams.map((tm) => {
                    const lg = db.leagues.find((l) => l.id === tm.leagueId);
                    const due = Math.max(0, tm.totalFee - tm.amountPaid);
                    const isEditingTm = editingTeamId === tm.id;
                    const teamHasFixtures = db.matches.some(
                      (match) =>
                        match.leagueId === tm.leagueId &&
                        (match.homeTeamId === tm.id || match.awayTeamId === tm.id)
                    );
                    return (
                      <tr key={tm.id}>
                        <td className="py-3 px-4 font-semibold text-white">
                          {isEditingTm ? (
                            <input
                              type="text"
                              value={teamDraft.name}
                              onChange={(e) => setTeamDraft((p) => ({ ...p, name: e.target.value }))}
                              className="w-36 rounded border border-white/20 bg-[#090D12] px-2 py-1 text-white"
                            />
                          ) : (
                            tm.name
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-300">{lg?.name}</td>
                        <td className="py-3 px-3 text-right font-mono-num">
                          {isEditingTm ? (
                            <input
                              type="number"
                              min={0}
                              value={teamDraft.totalFee}
                              onChange={(e) => setTeamDraft((p) => ({ ...p, totalFee: Number(e.target.value) }))}
                              className="w-20 rounded border border-white/20 bg-[#090D12] px-2 py-1 text-right text-white"
                            />
                          ) : (
                            `$${tm.totalFee}`
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num text-emerald-400">
                          {isEditingTm ? (
                            <input
                              type="number"
                              min={0}
                              value={teamDraft.amountPaid}
                              onChange={(e) => setTeamDraft((p) => ({ ...p, amountPaid: Number(e.target.value) }))}
                              className="w-20 rounded border border-white/20 bg-[#090D12] px-2 py-1 text-right text-white"
                            />
                          ) : (
                            `$${tm.amountPaid}`
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-400">${due}</td>
                        <td className="py-3 px-4">
                          {tm.registrationUnavailable ? (
                            <span className="text-rose-300 font-semibold">Cancelled · refund handled manually</span>
                          ) : due === 0 || tm.registrationStatus === 'Complete' ? (
                            <span className="text-emerald-400 font-semibold">Complete (Paid in Full)</span>
                          ) : (
                            <span className="text-amber-400 font-semibold inline-flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5" /> Pending Payment (${due} due)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {isEditingTm ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const r = await fetch(`/api/teams/${tm.id}`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify(teamDraft),
                                    });
                                    if (r.ok) {
                                      onDatabaseUpdate(await r.json());
                                      setEditingTeamId('');
                                      setStatusMsg(`Updated ${teamDraft.name} fee & payment details.`);
                                    }
                                  }}
                                  className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTeamId('')}
                                  className="rounded border border-white/15 px-2 py-1 text-slate-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                {!tm.registrationUnavailable && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTeamId(tm.id);
                                      setTeamDraft({
                                        name: tm.name,
                                        totalFee: tm.totalFee,
                                        amountPaid: tm.amountPaid,
                                      });
                                    }}
                                    className="rounded border border-white/15 px-2.5 py-1 text-slate-200 cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Edit3 className="h-3 w-3" /> Edit
                                  </button>
                                )}
                                {!tm.registrationUnavailable && (
                                  <button
                                    type="button"
                                    disabled={teamHasFixtures}
                                    title={
                                      teamHasFixtures
                                        ? 'Teams with scheduled or completed fixtures cannot be cancelled here.'
                                        : 'Cancel team registration and open a capacity-waitlist spot.'
                                    }
                                    onClick={async () => {
                                      if (
                                        !window.confirm(
                                          `Cancel ${tm.name}'s registration? This will open the team spot and notify the next waitlist entry. Any refund must be handled manually.`
                                        )
                                      ) {
                                        return;
                                      }
                                      try {
                                        const token = await account.getToken();
                                        if (!token) throw new Error('Sign in with an administrator account to cancel a team.');
                                        const response = await fetch(
                                          `/api/admin/leagues/${tm.leagueId}/teams/${tm.id}/cancel-registration`,
                                          {
                                            method: 'POST',
                                            headers: { Authorization: `Bearer ${token}` },
                                          }
                                        );
                                        const result = await response.json();
                                        if (!response.ok) throw new Error(result.error || 'Could not cancel this team.');
                                        onDatabaseUpdate(result.db);
                                        const notificationMessage =
                                          result.waitlistNotification === 'sent'
                                            ? ' The next eligible waitlist entry was emailed.'
                                            : result.waitlistNotification === 'not-configured'
                                              ? ' SMTP is not configured, so no waitlist email was sent.'
                                              : result.waitlistNotification === 'failed'
                                                ? ' The next waitlist email failed; review server logs and retry after correcting SMTP.'
                                              : '';
                                        setStatusMsg(
                                          `Cancelled ${tm.name}; refund handling remains manual.${notificationMessage}`
                                        );
                                      } catch (error) {
                                        setStatusMsg(error instanceof Error ? error.message : 'Could not cancel this team.');
                                      }
                                    }}
                                    className="rounded border border-rose-400/30 px-2.5 py-1 text-rose-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    Cancel Registration
                                  </button>
                                )}
                                {!tm.registrationUnavailable && due > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const r = await fetch(`/api/teams/${tm.id}/remind`, { method: 'POST' });
                                        if (r.ok) {
                                          onDatabaseUpdate(await r.json());
                                          setStatusMsg(`Reminder sent to ${tm.captainName}.`);
                                        }
                                      }}
                                      className="rounded border border-white/15 px-2.5 py-1 text-slate-200 cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <Send className="h-3 w-3" /> Remind
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const r = await fetch(`/api/teams/${tm.id}/record-payment`, {
                                          method: 'POST',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({}),
                                        });
                                        if (r.ok) onDatabaseUpdate(await r.json());
                                      }}
                                      className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <DollarSign className="h-3 w-3" /> Paid
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </div>
      {participantPendingRemoval && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remove-participant-title"
            aria-describedby="remove-participant-description"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111821] p-6 shadow-2xl"
          >
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-400/25 bg-rose-500/10 text-rose-300">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="remove-participant-title" className="font-display text-xl font-bold text-white">
                  Delete participant?
                </h2>
                <p id="remove-participant-description" className="mt-2 text-sm leading-relaxed text-slate-300">
                  Are you sure you want to delete <strong className="text-white">{participantPendingRemoval.name}</strong> from the roster for{' '}
                  <strong className="text-white">{rosterManagerLeague?.name || 'this competition'}</strong>?
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  This does not automatically refund payments. Historical match records will be retained.
                </p>
              </div>
            </div>
            {rosterNotice?.type === 'error' && (
              <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {rosterNotice.message}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <button
                ref={participantCancelButtonRef}
                type="button"
                disabled={removingParticipantId !== ''}
                onClick={() => setParticipantPendingRemoval(null)}
                className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingParticipantId !== ''}
                onClick={() => void handleAdminRemoveParticipant(participantPendingRemoval)}
                className="min-h-10 rounded-lg bg-rose-500 px-4 py-2 text-sm font-bold text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {removingParticipantId === participantPendingRemoval.id ? 'Deleting…' : 'Delete participant'}
              </button>
            </div>
          </section>
        </div>
      )}
      </div>
    </div>
  );
};
