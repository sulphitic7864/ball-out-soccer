import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { LeagueDatabase } from './types.ts';
import { TopBar, MobileBottomBar, type AppTab } from './components/TopBar.tsx';
import { LeagueDirectory } from './pages/LeagueDirectory.tsx';
import { LiveLeagueHub } from './pages/LiveLeagueHub.tsx';
import { TransferMarket } from './pages/TransferMarket.tsx';
import { Clubhouse } from './pages/Clubhouse.tsx';
import { CommunityHub, type CommunitySection } from './pages/CommunityHub.tsx';
import { AdminRefDashboard, type AdminSection } from './dashboard/AdminRefDashboard.tsx';
import { RegistrationModal } from './components/RegistrationModal.tsx';
import { UserDashboard } from './dashboard/UserDashboard.tsx';
import { LeagueManagerPortal } from './dashboard/LeagueManagerPortal.tsx';
import { WhatAreWePage } from './pages/WhatAreWePage.tsx';
import { PlansPage } from './pages/PlansPage.tsx';
import { HelpPage } from './pages/HelpPage.tsx';
import { FeaturesPage } from './pages/FeaturesPage.tsx';
import { SponsorsPage } from './pages/SponsorsPage.tsx';
import { PublicSchedulesPage } from './pages/PublicSchedulesPage.tsx';
import { HostAdminPortal } from './dashboard/HostAdminPortal.tsx';
import { useAppAuth } from './auth/AuthProvider.tsx';
import { getPrivateAccessHeaders, savePrivateAccessToken } from './utils/privateLeagueAccess.ts';
import { notifyToastFromMessage } from './utils/toastNotifications.ts';

interface PlayerLeagueSummary {
  id: string;
  name: string;
  teams: Array<{ id: string; name: string }>;
  primaryColor?: string;
  accentColor?: string;
}

function resolvePlayerLeagues(
  db: LeagueDatabase | null,
  email?: string,
  userId?: string
): PlayerLeagueSummary[] {
  if (!db || !email) return [];
  const normalizedEmail = email.trim().toLowerCase();
  const playerMemberships = db.players.filter(
    (player) =>
      !player.registrationCancelledAt &&
      !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
      (player.email.trim().toLowerCase() === normalizedEmail ||
        player.onCallPartner?.partnerEmail.trim().toLowerCase() === normalizedEmail)
  );
  const teamIds = new Set([
    ...playerMemberships.map((player) => player.teamId).filter(Boolean),
    ...db.teams
      .filter(
        (team) =>
          userId &&
          team.captainAccountId === userId &&
          !team.registrationUnavailable
      )
      .map((team) => team.id),
  ]);
  const teams = db.teams.filter(
    (team) => teamIds.has(team.id) && !team.registrationUnavailable
  );
  const leagueIds = new Set([
    ...playerMemberships.map((player) => player.leagueId),
    ...teams.map((team) => team.leagueId),
  ]);
  return db.leagues
    .filter((league) => leagueIds.has(league.id))
    .map((league) => ({
      id: league.id,
      name: league.name,
      teams: teams
        .filter((team) => team.leagueId === league.id)
        .map((team) => ({ id: team.id, name: team.name })),
      primaryColor: league.theme?.primary || league.primaryColor,
      accentColor: league.theme?.secondary,
    }));
}

function resolveWorkspaceLeagues(
  db: LeagueDatabase | null,
  email?: string,
  userId?: string
): PlayerLeagueSummary[] {
  if (!db) return [];
  const playerLeagues = resolvePlayerLeagues(db, email, userId).map((league) => {
    const isOwnedLeague = db.leagues.some(
      (entry) => entry.id === league.id && entry.ownerUserId === userId
    );
    if (!isOwnedLeague) return league;
    const allTeams = db.teams
      .filter(
        (team) =>
          team.leagueId === league.id &&
          !team.registrationUnavailable &&
          !team.registrationCancelledAt
      )
      .map((team) => ({ id: team.id, name: team.name }));
    return {
      ...league,
      teams: Array.from(
        new Map([...league.teams, ...allTeams].map((team) => [team.id, team])).values()
      ),
    };
  });
  const existingLeagueIds = new Set(playerLeagues.map((league) => league.id));
  const hostedLeagues = db.leagues
    .filter(
      (league) =>
        league.ownerUserId === userId &&
        league.status !== 'COMPLETED' &&
        !existingLeagueIds.has(league.id)
    )
    .map((league) => ({
      id: league.id,
      name: league.name,
      teams: db.teams
        .filter(
          (team) =>
            team.leagueId === league.id &&
            !team.registrationUnavailable &&
            !team.registrationCancelledAt
        )
        .map((team) => ({ id: team.id, name: team.name })),
      primaryColor: league.theme?.primary || league.primaryColor,
      accentColor: league.theme?.secondary,
    }));
  return [...playerLeagues, ...hostedLeagues];
}

function getRouteState(): {
  tab: AppTab;
  leagueType: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Runs';
  adminSection: AdminSection;
} {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const adminSection = pathname.split('/')[2] as AdminSection | undefined;
  const validAdminSections: AdminSection[] = [
    'referee',
    'leagues',
    'supercup',
    'customizer',
    'staff',
    'ops',
    'community',
    'venues',
    'rosters',
    'payments',
    'managers',
    'hosts',
    'plans',
    'sponsors',
  ];

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return {
      tab: 'admin',
      leagueType: 'All',
      adminSection:
        adminSection && validAdminSections.includes(adminSection) ? adminSection : 'leagues',
    };
  }
  if (pathname === '/schedule') return { tab: 'hub', leagueType: 'All', adminSection: 'leagues' };
  if (pathname === '/teams') return { tab: 'clubhouse', leagueType: 'All', adminSection: 'leagues' };
  if (pathname === '/community') return { tab: 'community', leagueType: 'All', adminSection: 'leagues' };
  if (pathname === '/market') return { tab: 'market', leagueType: 'All', adminSection: 'leagues' };
  if (pathname === '/dashboard') return { tab: 'account', leagueType: 'All', adminSection: 'leagues' };
  if (pathname === '/player') return { tab: 'account', leagueType: 'All', adminSection: 'leagues' };
  return {
    tab: 'leagues',
    leagueType:
      pathname === '/pickup-runs' || pathname === '/pickup-soccer'
        ? 'Pickup Runs'
        : pathname === '/events'
          ? 'Events'
        : pathname === '/tournaments'
          ? 'Tournament'
          : pathname === '/leagues'
            ? 'League'
            : 'All',
    adminSection: 'leagues',
  };
}

export default function App() {
  const auth = useAppAuth();
  const initialRoute = getRouteState();
  const [db, setDb] = useState<LeagueDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [adminPasswordGateUnlocked, setAdminPasswordGateUnlocked] = useState(false);
  const [adminPasswordGateInput, setAdminPasswordGateInput] = useState('');
  const [adminCurrentPasswordGateInput, setAdminCurrentPasswordGateInput] = useState('');
  const [adminConfirmPasswordGateInput, setAdminConfirmPasswordGateInput] = useState('');
  const [adminPasswordGateConfigured, setAdminPasswordGateConfigured] = useState<boolean | null>(null);
  const [adminPasswordGateBootstrapEligible, setAdminPasswordGateBootstrapEligible] = useState(false);
  const [adminPasswordGateMessage, setAdminPasswordGateMessage] = useState('');
  const [adminPasswordGateStatusFailed, setAdminPasswordGateStatusFailed] = useState(false);
  const [adminPasswordGateBusy, setAdminPasswordGateBusy] = useState(false);
  const [hostActivationBusy, setHostActivationBusy] = useState(false);
  const [hostActivationMessage, setHostActivationMessage] = useState('');

  const [activeTab, setActiveTab] = useState<AppTab>(initialRoute.tab);
  const [selectedLeagueType, setSelectedLeagueType] = useState(initialRoute.leagueType);
  const [activeAdminSection, setActiveAdminSection] = useState<AdminSection>(initialRoute.adminSection);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const organizerSlug = /^\/o\/([^/]+)$/i.exec(currentPath)?.[1]?.toLowerCase();
  const [communitySection, setCommunitySection] = useState<CommunitySection>('chat');
  const [marketSubTab, setMarketSubTab] = useState<
    'board' | 'requests' | 'subs' | 'deals' | 'roster'
  >('board');
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [selectedClubhouseTab, setSelectedClubhouseTab] = useState<
    'locker' | 'press' | 'honors' | 'opponent' | 'rides' | 'roster' | 'studio'
  >('locker');
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regLeagueId, setRegLeagueId] = useState<string>('');
  const [regMode, setRegMode] = useState<'team' | 'split' | 'solo' | 'on-call' | 'waitlist'>('team');
  const [regSplitCode, setRegSplitCode] = useState<string>('');
  const [registrationPaymentNotice, setRegistrationPaymentNotice] = useState<{
    status: 'pending' | 'complete' | 'unavailable';
    competitionName: string;
    leagueId?: string;
    category: string;
    alternatives: Array<{ id: string; name: string; href: string }>;
  } | null>(null);
  const playerLeagues = useMemo(
    () => resolvePlayerLeagues(db, auth.email, auth.userId),
    [auth.email, auth.userId, db]
  );
  const workspaceLeagues = useMemo(
    () => resolveWorkspaceLeagues(db, auth.email, auth.userId),
    [auth.email, auth.userId, db]
  );
  const currentPlayerContextUserRef = useRef('');
  const loadedPlayerContextUserRef = useRef('');
  const loadingPlayerContextUserRef = useRef('');
  currentPlayerContextUserRef.current =
    auth.isSignedIn && auth.userId ? auth.userId : '';

  const enableHostAccount = async () => {
    setHostActivationBusy(true);
    setHostActivationMessage('');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session expired. Sign in again.');
      const response = await fetch('/api/account/enable-hosting', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not enable host access.');
      window.location.reload();
    } catch (error) {
      setHostActivationMessage(
        error instanceof Error ? error.message : 'Could not enable host access.'
      );
    } finally {
      setHostActivationBusy(false);
    }
  };

  const savePlayerContext = async (leagueId: string, teamId: string) => {
    const token = await auth.getToken();
    if (!token) throw new Error('Your sign-in session expired. Sign in again.');
    const response = await fetch('/api/account/player-context', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ activeLeagueId: leagueId, activeTeamId: teamId || null }),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Could not save your active league and team.');
    }
  };

  const navigateToTab = (tab: AppTab) => {
    if (tab !== 'admin') setAdminPasswordGateUnlocked(false);
    const routes: Record<AppTab, string> = {
      leagues:
        selectedLeagueType === 'Pickup Runs'
          ? '/pickup-runs'
          : selectedLeagueType === 'Events'
            ? '/events'
          : selectedLeagueType === 'Tournament'
            ? '/tournaments'
            : selectedLeagueType === 'League'
              ? '/leagues'
              : '/programs',
      hub: '/schedule',
      market: '/market',
      clubhouse: '/teams',
      community: '/community',
      account: '/dashboard',
      admin: '/admin',
    };
    const nextPath = routes[tab];
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    setCurrentPath(nextPath);
    setActiveTab(tab);
    window.scrollTo({ top: 0 });
  };

  const selectActiveLeague = (leagueId: string) => {
    setSelectedLeagueId(leagueId);
    const membership = workspaceLeagues.find((league) => league.id === leagueId);
    const playerMembership = playerLeagues.find((league) => league.id === leagueId);
    const teamId = membership?.teams.find((team) => team.id === selectedTeamId)?.id ||
      membership?.teams[0]?.id ||
      '';
    setSelectedTeamId(teamId);
    if (playerMembership && auth.isSignedIn && auth.emailVerified) {
      void savePlayerContext(leagueId, teamId).catch((error) =>
        notifyToastFromMessage(
          error instanceof Error ? error.message : 'Could not save your active league and team.'
        )
      );
    }
  };

  const selectActiveTeam = (teamId: string) => {
    setSelectedTeamId(teamId);
    const team = db?.teams.find((entry) => entry.id === teamId);
    if (team) {
      setSelectedLeagueId(team.leagueId);
      if (
        playerLeagues.some(
          (league) =>
            league.id === team.leagueId &&
            league.teams.some((memberTeam) => memberTeam.id === team.id)
        ) &&
        auth.isSignedIn &&
        auth.emailVerified
      ) {
        void savePlayerContext(team.leagueId, team.id).catch((error) =>
          notifyToastFromMessage(
            error instanceof Error ? error.message : 'Could not save your active league and team.'
          )
        );
      }
    }
  };

  const unlockPrivateLeague = async (code: string) => {
    const response = await fetch('/api/private-leagues/invite-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = (await response.json()) as {
      accessToken?: string;
      leagueId?: string;
      error?: string;
    };
    if (!response.ok || !data.accessToken || !data.leagueId) {
      throw new Error(data.error || 'Could not unlock this private competition.');
    }

    savePrivateAccessToken(data.leagueId, data.accessToken);
    setSelectedLeagueId(data.leagueId);
    await fetchState();
  };

  const navigateToCommunity = (section: CommunitySection = 'chat') => {
    setCommunitySection(section);
    navigateToTab('community');
  };

  const navigateToLeagueType = (
    type: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Runs'
  ) => {
    const alreadyBrowsingLeagues =
      activeTab === 'leagues' ||
      ['/programs', '/leagues', '/tournaments', '/events', '/pickup-runs', '/pickup-soccer'].includes(window.location.pathname);
    const currentScrollY = window.scrollY;
    const nextPath =
      type === 'Pickup Runs'
        ? '/pickup-runs'
        : type === 'Events'
          ? '/events'
        : type === 'Tournament'
          ? '/tournaments'
          : type === 'League'
            ? '/leagues'
            : '/programs';
    setSelectedLeagueType(type);
    setActiveTab('leagues');
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    setCurrentPath(nextPath);
    if (alreadyBrowsingLeagues) {
      window.requestAnimationFrame(() => window.scrollTo({ top: currentScrollY, behavior: 'auto' }));
    } else {
      window.scrollTo({ top: 0 });
    }
  };

  const navigateToAdminSection = (section: AdminSection) => {
    const nextPath = section === 'leagues' ? '/admin' : `/admin/${section}`;
    setActiveAdminSection(section);
    setActiveTab('admin');
    if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    setCurrentPath(nextPath);
    window.scrollTo({ top: 0 });
  };

  const navigateToPage = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setCurrentPath(path);
    if (path === '/admin' || path.startsWith('/admin/')) {
      const section = path.split('/')[2] as AdminSection | undefined;
      const validSections: AdminSection[] = [
        'referee', 'leagues', 'supercup', 'customizer', 'staff', 'ops', 'community',
        'venues', 'rosters', 'payments', 'managers', 'hosts', 'plans', 'sponsors',
      ];
      setActiveTab('admin');
      setActiveAdminSection(section && validSections.includes(section) ? section : 'leagues');
    } else if (path === '/player' || path === '/dashboard') {
      setActiveTab('account');
    } else if (path === '/players') {
      setActiveTab('leagues');
      setSelectedLeagueType('All');
    } else if (path === '/public-schedules') {
      setActiveTab('leagues');
      setSelectedLeagueType('All');
    } else if (['/schedule', '/teams', '/community', '/market'].includes(path)) {
      const route = getRouteState();
      setActiveTab(route.tab);
      setSelectedLeagueType(route.leagueType);
    } else {
      setActiveTab('leagues');
    }
    window.scrollTo({ top: 0 });
  };

  const navigateToPartnerships = () => {
    setActiveTab('leagues');
    setSelectedLeagueType('All');
    if (window.location.pathname !== '/partnerships') {
      window.history.pushState({}, '', '/partnerships');
    }
    setCurrentPath('/partnerships');
    window.setTimeout(
      () => document.getElementById('partnerships')?.scrollIntoView({ behavior: 'smooth' }),
      0
    );
  };

  const openRegistration = (
    leagueId: string,
    mode: 'team' | 'split' | 'solo' | 'on-call' | 'waitlist' = 'team',
    splitCode = ''
  ) => {
    const accountEmail =
      auth.isSignedIn && auth.emailVerified ? auth.email?.trim().toLowerCase() : undefined;
    const existingRegistration = db?.players.find(
      (player) =>
        player.leagueId === leagueId &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        (player.email.trim().toLowerCase() === accountEmail ||
          player.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail)
    );
    if (existingRegistration) {
      navigateToTab('account');
      return;
    }

    if (leagueId && db?.leagues.some((league) => league.id === leagueId)) {
      setSelectedLeagueId(leagueId);
    }
    setRegLeagueId(leagueId);
    setRegMode(mode);
    setRegSplitCode(splitCode);
    setRegModalOpen(true);
  };

  const syncSelections = (data: LeagueDatabase) => {
    const memberships = resolveWorkspaceLeagues(data, auth.email, auth.userId);
    const nextLeagueId =
      selectedLeagueId && data.leagues.some((league) => league.id === selectedLeagueId)
        ? selectedLeagueId
        : memberships[0]?.id || '';
    const eligibleTeams =
      memberships.find((league) => league.id === nextLeagueId)?.teams || [];
    setSelectedLeagueId(nextLeagueId);
    setSelectedTeamId((previousTeamId) =>
      eligibleTeams.some((team) => team.id === previousTeamId)
        ? previousTeamId
        : eligibleTeams[0]?.id || ''
    );
  };

  const handleDatabaseUpdate = (nextDb: LeagueDatabase) => {
    const previousMemberships = resolvePlayerLeagues(db, auth.email, auth.userId);
    const nextMemberships = resolvePlayerLeagues(nextDb, auth.email, auth.userId);
    setDb(nextDb);
    syncSelections(nextDb);
    if (
      previousMemberships.length === 0 &&
      nextMemberships.length > 0 &&
      auth.isSignedIn &&
      auth.emailVerified
    ) {
      const nextLeague =
        nextMemberships.find((league) => league.id === selectedLeagueId) ||
        nextMemberships[0];
      void savePlayerContext(nextLeague.id, nextLeague.teams[0]?.id || '').catch((error) =>
        notifyToastFromMessage(
          error instanceof Error ? error.message : 'Could not save your active league and team.'
        )
      );
    }
  };

  const fetchState = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/state', {
        headers: getPrivateAccessHeaders(),
      });
      if (!res.ok) {
        const errorBody = await res.json().catch(() => null);
        const message =
          errorBody && typeof errorBody.error === 'string'
            ? errorBody.error
            : `Failed to load league platform data (${res.status})`;
        throw new Error(message);
      }
      const data: LeagueDatabase = await res.json();
      setDb(data);
      syncSelections(data);
      return data;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Network error');
      return undefined;
    } finally {
      setLoading(false);
    }
  };

  const refreshState = async () => {
    const res = await fetch('/api/state', {
      headers: getPrivateAccessHeaders(),
    });
    if (!res.ok) {
      const errorBody = await res.json().catch(() => null);
      const message =
        errorBody && typeof errorBody.error === 'string'
          ? errorBody.error
          : `Failed to refresh league platform data (${res.status})`;
      throw new Error(message);
    }
    const data: LeagueDatabase = await res.json();
    setDb(data);
    syncSelections(data);
    return data;
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join');
    const registrationLeagueId = params.get('register');
    const registrationMode = params.get('mode');
    void fetchState().then((loadedDb) => {
      if (!loadedDb || (!joinCode && !registrationLeagueId)) return;
      const splitTeam = joinCode
        ? loadedDb.teams.find(
            (team) => team.splitPayCode.toLowerCase() === joinCode.trim().toLowerCase()
          )
        : undefined;
      const targetLeagueId = registrationLeagueId || splitTeam?.leagueId || '';
      const accountEmail =
        auth.isSignedIn && auth.emailVerified ? auth.email?.trim().toLowerCase() : undefined;
      const existingRegistration = loadedDb.players.find(
        (player) =>
          player.leagueId === targetLeagueId &&
          !player.registrationCancelledAt &&
          !loadedDb.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
          (player.email.trim().toLowerCase() === accountEmail ||
            player.onCallPartner?.partnerEmail.trim().toLowerCase() === accountEmail)
      );
      if (existingRegistration) {
        navigateToTab('account');
        return;
      }
      if (joinCode) {
        setRegMode('split');
        setRegSplitCode(joinCode.toUpperCase());
        setRegModalOpen(true);
      } else if (registrationLeagueId) {
        setRegLeagueId(registrationLeagueId);
        setRegMode(registrationMode === 'solo' ? 'solo' : 'team');
        setRegModalOpen(true);
      }
    });

    const handlePopState = () => {
      const route = getRouteState();
      setActiveTab(route.tab);
      setSelectedLeagueType(route.leagueType);
      setActiveAdminSection(route.adminSection);
      setCurrentPath(window.location.pathname);
      if (window.location.pathname === '/partnerships') {
        window.setTimeout(
          () => document.getElementById('partnerships')?.scrollIntoView({ behavior: 'smooth' }),
          0
        );
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const hasFollowedLeagues = Boolean(
      db?.communityFollows?.some((follow) => follow.userId === auth.userId)
    );
    if (!auth.isSignedIn || !auth.emailVerified || !auth.userId || !hasFollowedLeagues) return;
    let active = true;
    let checking = false;
    const checkFollowedUpdates = async () => {
      if (checking) return;
      checking = true;
      try {
        const token = await auth.getToken();
        if (!token) return;
        const response = await fetch('/api/state', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const state = (await response.json()) as LeagueDatabase & { error?: string };
        if (!response.ok) throw new Error(state.error || 'Could not check followed league updates.');
        if (!active) return;
        for (const follow of state.communityFollows || []) {
          if (follow.userId !== auth.userId) continue;
          const newPosts = (state.newsPosts || []).filter(
            (post) =>
              post.leagueId === follow.leagueId &&
              post.createdAt > follow.lastNotifiedAt
          );
          if (newPosts.length === 0) continue;
          newPosts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          const newestPost = newPosts[newPosts.length - 1];
          const acknowledgeResponse = await fetch('/api/community/follows', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              action: 'acknowledge',
              leagueId: follow.leagueId,
              lastNotifiedAt: newestPost.createdAt,
            }),
          });
          const acknowledged = (await acknowledgeResponse.json()) as LeagueDatabase & { error?: string };
          if (!acknowledgeResponse.ok) {
            throw new Error(acknowledged.error || 'Could not update followed league notifications.');
          }
          if (!active) return;
          setDb(acknowledged);
          const league = state.leagues.find((entry) => entry.id === follow.leagueId);
          if (newPosts.some((post) => post.authorPlayerId !== auth.userId)) {
            const sport = newestPost.sport || league?.sport || 'league';
            notifyToastFromMessage(
              `New ${sport.charAt(0).toUpperCase()}${sport.slice(1)} update in ${league?.name || 'a followed league'}.`
            );
          }
        }
      } catch (error) {
        if (active) {
          notifyToastFromMessage(
            error instanceof Error ? error.message : 'Could not check followed league updates.'
          );
        }
      } finally {
        checking = false;
      }
    };
    void checkFollowedUpdates();
    const timer = window.setInterval(() => void checkFollowedUpdates(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    auth.emailVerified,
    auth.getToken,
    auth.isSignedIn,
    auth.userId,
    Boolean(db?.communityFollows?.some((follow) => follow.userId === auth.userId)),
  ]);

  useEffect(() => {
    if (!auth.isLoaded) return;
    if (!auth.isSignedIn || !auth.emailVerified || !auth.userId) {
      loadedPlayerContextUserRef.current = '';
      loadingPlayerContextUserRef.current = '';
      return;
    }
    const userId = auth.userId;
    if (
      !db ||
      playerLeagues.length === 0 ||
      loadedPlayerContextUserRef.current === userId ||
      loadingPlayerContextUserRef.current === userId
    ) {
      return;
    }
    loadingPlayerContextUserRef.current = userId;
    void (async () => {
      try {
        const token = await auth.getToken();
        if (!token) throw new Error('Your sign-in session expired. Sign in again.');
        const response = await fetch('/api/account/player-context', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json() as {
          activeLeagueId?: string | null;
          activeTeamId?: string | null;
          error?: string;
        };
        if (!response.ok) {
          throw new Error(result.error || 'Could not load your active league and team.');
        }
        if (currentPlayerContextUserRef.current !== userId) return;

        const storedLeague = playerLeagues.find(
          (league) => league.id === result.activeLeagueId
        );
        const nextLeague =
          storedLeague ||
          playerLeagues.find((league) => league.id === selectedLeagueId) ||
          playerLeagues[0];
        const nextTeam =
          nextLeague.teams.find((team) => team.id === result.activeTeamId) ||
          nextLeague.teams[0];
        setSelectedLeagueId(nextLeague.id);
        setSelectedTeamId(nextTeam?.id || '');
        if (
          result.activeLeagueId !== nextLeague.id ||
          (result.activeTeamId || '') !== (nextTeam?.id || '')
        ) {
          await savePlayerContext(nextLeague.id, nextTeam?.id || '');
        }
        loadedPlayerContextUserRef.current = userId;
      } catch (error) {
        if (currentPlayerContextUserRef.current === userId) {
          notifyToastFromMessage(
            error instanceof Error ? error.message : 'Could not load your active league and team.'
          );
        }
      } finally {
        if (loadingPlayerContextUserRef.current === userId) {
          loadingPlayerContextUserRef.current = '';
        }
      }
    })();
  }, [
    auth.emailVerified,
    auth.getToken,
    auth.isLoaded,
    auth.isSignedIn,
    auth.userId,
    db,
    playerLeagues,
    selectedLeagueId,
  ]);

  useEffect(() => {
    if (!db || !auth.isLoaded || !auth.isHostAdmin || !auth.userId) return;
    const hostedWorkspaceLeagues = workspaceLeagues.filter((league) =>
      db.leagues.some((entry) => entry.id === league.id && entry.ownerUserId === auth.userId)
    );
    if (hostedWorkspaceLeagues.length === 0) return;
    const activeLeague =
      hostedWorkspaceLeagues.find((league) => league.id === selectedLeagueId) ||
      hostedWorkspaceLeagues[0];
    const activeTeam =
      activeLeague.teams.find((team) => team.id === selectedTeamId) ||
      activeLeague.teams[0];
    if (selectedLeagueId !== activeLeague.id) setSelectedLeagueId(activeLeague.id);
    if (activeTeam && selectedTeamId !== activeTeam.id) setSelectedTeamId(activeTeam.id);
  }, [auth.isHostAdmin, auth.isLoaded, auth.userId, db, selectedLeagueId, selectedTeamId, workspaceLeagues]);

  useEffect(() => {
    const teamId = new URLSearchParams(window.location.search).get('registrationTeamId');
    const playerId = new URLSearchParams(window.location.search).get('registrationPlayerId');
    if ((!teamId && !playerId) || !auth.isSignedIn) return;
    let active = true;
    let timer: number | undefined;
    let attempts = 0;

    const checkRegistration = async () => {
      try {
        const token = await auth.getToken();
        if (!token || !active) return;
        const statusPath = teamId
          ? `/api/register/team-status/${encodeURIComponent(teamId)}`
          : `/api/register/player-status/${encodeURIComponent(playerId!)}`;
        const response = await fetch(statusPath, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not verify registration status.');
        if (!active) return;
        setRegistrationPaymentNotice(data);
        if (data.status === 'pending' && attempts < 30) {
          attempts += 1;
          timer = window.setTimeout(checkRegistration, 2000);
        }
      } catch {
        if (active) {
          setRegistrationPaymentNotice({
            status: 'pending',
            competitionName: 'Your registration',
            leagueId: undefined,
            category: 'competition',
            alternatives: [],
          });
        }
      }
    };

    void checkRegistration();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [auth.getToken, auth.isSignedIn]);

  useEffect(() => {
    if (!loading && window.location.pathname === '/partnerships') {
      document.getElementById('partnerships')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentPath, loading]);

  useEffect(() => {
    setAdminPasswordGateUnlocked(false);
    setAdminPasswordGateConfigured(null);
    setAdminPasswordGateBootstrapEligible(false);
    setAdminPasswordGateMessage('');
    setAdminPasswordGateStatusFailed(false);
  }, [auth.isSignedIn, auth.userId]);

  useEffect(() => {
    if (activeTab !== 'admin' || !auth.isSignedIn) return;
    let active = true;
    void (async () => {
      try {
        const token = await auth.getToken();
        if (!token) {
          if (active) {
            setAdminPasswordGateConfigured(false);
            setAdminPasswordGateStatusFailed(true);
            setAdminPasswordGateMessage('Your sign-in session is unavailable. Sign in again and retry.');
          }
          return;
        }
        const response = await fetch('/api/admin/account/password-status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (active && response.ok) {
          setAdminPasswordGateStatusFailed(false);
          setAdminPasswordGateBootstrapEligible(Boolean(result.bootstrapEligible));
          setAdminPasswordGateConfigured(Boolean(result.hasDedicatedPassword));
          if (result.hasDedicatedPassword) {
            const accessResponse = await fetch('/api/admin/account/access-status', {
              headers: { Authorization: `Bearer ${token}` },
            });
            const access = await accessResponse.json();
            if (active && accessResponse.ok) setAdminPasswordGateUnlocked(Boolean(access.authenticated));
          }
        } else if (active) {
          setAdminPasswordGateBootstrapEligible(false);
          setAdminPasswordGateConfigured(false);
          setAdminPasswordGateStatusFailed(response.status !== 403);
          setAdminPasswordGateMessage(
            result.error || 'This account does not have platform-owner access.'
          );
        }
      } catch (error) {
        if (active) {
          setAdminPasswordGateConfigured(false);
          setAdminPasswordGateBootstrapEligible(false);
          setAdminPasswordGateStatusFailed(true);
          setAdminPasswordGateMessage(
            error instanceof Error ? error.message : 'Could not verify platform-owner access.'
          );
        }
      }
    })();
    return () => { active = false; };
  }, [activeTab, auth.isSignedIn, auth.getToken]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#090D12] text-slate-100">
        <div className="h-16 border-b border-white/10 bg-[#090D12]" />
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 h-80 rounded-2xl bg-[#111821] animate-pulse" />
            <div className="lg:col-span-6 h-80 rounded-2xl bg-[#111821] animate-pulse" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-[#111821] animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !db) {
    return (
      <div className="min-h-screen bg-[#090D12] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#111821] p-6 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-white">
            Unable to Connect to League Server
          </h1>
          <p className="text-sm text-slate-400">{loadError || 'Unexpected server response.'}</p>
          <button
            type="button"
            onClick={fetchState}
            className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (currentPath.replace(/\/+$/, '') === '/league-manager') {
    return (
      <LeagueManagerPortal
        onDatabaseUpdate={handleDatabaseUpdate}
      />
    );
  }

  const themedLeague =
    db.leagues.find((league) => league.id === selectedLeagueId) ||
    (organizerSlug ? db.leagues.find((league) => league.customSlug?.toLowerCase() === organizerSlug) : undefined);
  const activeBrand = themedLeague
    ? {
        ...db.brand,
        siteName: themedLeague.name,
        primaryColor: themedLeague.theme?.primary || themedLeague.primaryColor || db.brand.primaryColor,
        accentColor: themedLeague.theme?.secondary || db.brand.accentColor,
      }
    : db.brand;
  const isTeamWorkspaceRoute =
    auth.isSignedIn &&
    workspaceLeagues.length > 0 &&
    ['/schedule', '/market', '/teams', '/community', '/dashboard', '/player'].includes(currentPath);
  const hostProfile = db?.hostProfiles.find((profile) => profile.userId === auth.userId);
  const nowMs = Date.now();
  const hostHasActiveSubscription = Boolean(db?.hostingSubscriptions.some((subscription) =>
    subscription.userId === auth.userId &&
    subscription.status === 'active' &&
    (!subscription.expiresAt && !subscription.currentPeriodEnd ||
      Date.parse(subscription.expiresAt || subscription.currentPeriodEnd || '') > nowMs)
  ));
  const hostHasActivePass = Boolean(db?.hostPerks.some((perk) =>
    perk.userId === auth.userId &&
    perk.type === 'tier-pass' &&
    !perk.revokedAt &&
    (!perk.startsAt || Date.parse(perk.startsAt) <= nowMs) &&
    Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > nowMs)
  ));
  const hostHasGraceAccess = Boolean(
    hostProfile?.gracePeriodEndsAt && Date.parse(hostProfile.gracePeriodEndsAt) > nowMs
  );
  const hostAdminAccessActive =
    hostProfile?.status !== 'paused' &&
    (hostHasActiveSubscription || hostHasActivePass || hostHasGraceAccess);

  return (
    <div className="min-h-screen bg-[#090D12] text-slate-100 flex flex-col">
      {activeTab !== 'admin' && (
        <TopBar
          brand={activeBrand}
          activeTab={activeTab}
          activePath={currentPath}
          onSelectTab={navigateToTab}
          onSelectLeagueType={navigateToLeagueType}
          onNavigateToPage={navigateToPage}
          onNavigateToDashboard={() => navigateToTab('account')}
          onOpenLogin={auth.openSignIn}
          onGetStarted={() => auth.openRegister('player')}
          playerLeagues={auth.isSignedIn ? workspaceLeagues : []}
          selectedLeagueId={selectedLeagueId}
          onSelectLeague={selectActiveLeague}
          onSelectTeam={selectActiveTeam}
          selectedTeamId={selectedTeamId}
          currentLeagueName={themedLeague?.name}
        />
      )}

      {registrationPaymentNotice && (
        <section
          role="status"
          aria-live="polite"
          className={`mx-auto mt-4 w-full max-w-7xl rounded-xl border p-4 ${
            registrationPaymentNotice.status === 'unavailable'
              ? 'border-rose-400/30 bg-rose-500/10'
              : registrationPaymentNotice.status === 'complete'
                ? 'border-emerald-400/30 bg-emerald-500/10'
                : 'border-amber-400/30 bg-amber-500/10'
          }`}
        >
          <p className="font-semibold text-white">
            {registrationPaymentNotice.status === 'unavailable'
              ? `${registrationPaymentNotice.competitionName} is no longer available`
              : registrationPaymentNotice.status === 'complete'
                ? `Registration complete for ${registrationPaymentNotice.competitionName}`
                : 'Your payment is still being verified'}
          </p>
          <p className="mt-1 text-sm text-slate-300">
            {registrationPaymentNotice.status === 'unavailable'
              ? 'Another registration filled the last spot first. Your payment is being refunded. Choose another option below.'
              : registrationPaymentNotice.status === 'complete'
                ? 'Your payment was received and your registration is confirmed.'
                : 'Please wait a moment and refresh if this message remains.'}
          </p>
          {registrationPaymentNotice.status === 'unavailable' && (
            <div className="mt-3 flex flex-wrap gap-2">
              {registrationPaymentNotice.alternatives.map((alternative) => (
                <a
                  key={alternative.id}
                  href={alternative.href}
                  className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5"
                >
                  Register for {alternative.name}
                </a>
              ))}
              {registrationPaymentNotice.alternatives.length === 0 && (
                <p className="text-sm text-slate-300">No other open {registrationPaymentNotice.category}s are available right now.</p>
              )}
            </div>
          )}
          {registrationPaymentNotice.leagueId &&
            registrationPaymentNotice.status !== 'unavailable' && (
              <button
                type="button"
                onClick={() => {
                  selectActiveLeague(registrationPaymentNotice.leagueId!);
                  navigateToTab('account');
                }}
                className="mt-3 min-h-[40px] rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
              >
                View {registrationPaymentNotice.competitionName} Overview
              </button>
            )}
        </section>
      )}

      {activeTab === 'admin' && auth.isSignedIn && (
        auth.isHostAdmin && !hostAdminAccessActive ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D12]/95 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-400/30 bg-[#111821] p-6 text-center">
              <h1 className="font-display text-xl font-bold text-white">Active hosting access required</h1>
              <p className="mt-2 text-sm text-slate-300">
                An active subscription or Super-Admin pass/promo is required before organizer live-event tools can run.
              </p>
              <button type="button" onClick={() => navigateToPage('/plans')} className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950">
                View hosting plans
              </button>
            </div>
          </div>
        ) : auth.role === 'user' && adminPasswordGateConfigured === null ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D12]/95 p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-400/30 bg-[#111821] p-6 text-center">
              <p className="text-sm text-slate-300">Checking account access…</p>
            </div>
          </div>
        ) : auth.role === 'user' && adminPasswordGateStatusFailed ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D12]/95 p-4">
            <div className="w-full max-w-md rounded-2xl border border-rose-400/30 bg-[#111821] p-6 text-center">
              <h1 className="font-display text-xl font-bold text-white">Could not verify account access</h1>
              <p role="alert" className="mt-2 text-sm text-slate-300">
                {adminPasswordGateMessage}
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950"
              >
                Retry
              </button>
            </div>
          </div>
        ) : auth.role === 'user' && !adminPasswordGateBootstrapEligible ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D12]/95 p-4">
            <div className="w-full max-w-md rounded-2xl border border-emerald-400/20 bg-[#111821] p-6 text-center">
              <h1 className="font-display text-xl font-bold text-white">Continue as a host</h1>
              <p className="mt-2 text-sm text-slate-300">
                This sign-in is currently a player account. Enable hosting to choose a plan and set up your organizer profile. Host access does not grant platform-owner permissions.
              </p>
              {hostActivationMessage && (
                <p role="alert" className="mt-4 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
                  {hostActivationMessage}
                </p>
              )}
              <button
                type="button"
                onClick={() => void enableHostAccount()}
                disabled={hostActivationBusy}
                className="mt-5 w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:cursor-wait disabled:opacity-50"
              >
                {hostActivationBusy ? 'Enabling hosting…' : 'Enable hosting for this account'}
              </button>
              <button
                type="button"
                onClick={() => navigateToPage('/')}
                className="mt-3 rounded-lg px-4 py-2 text-sm font-semibold text-slate-300 hover:text-white"
              >
                Return to site
              </button>
            </div>
          </div>
        ) : !adminPasswordGateUnlocked ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D12]/95 p-4">
            <form
              className="w-full max-w-md rounded-2xl border border-emerald-400/20 bg-[#111821] p-6"
              onSubmit={async (event) => {
                event.preventDefault();
                setAdminPasswordGateBusy(true);
                setAdminPasswordGateMessage('');
                try {
                  const token = await auth.getToken();
                  if (!token) throw new Error('Sign in again before opening Admin.');
                  if (adminPasswordGateConfigured) {
                    const response = await fetch('/api/admin/account/verify-password', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                      body: JSON.stringify({ adminPassword: adminPasswordGateInput }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error || 'Admin password was rejected.');
                    setAdminPasswordGateUnlocked(true);
                    setAdminPasswordGateInput('');
                  } else {
                    if (adminPasswordGateInput.length < 12 || adminPasswordGateInput !== adminConfirmPasswordGateInput) {
                      throw new Error('Use 12+ characters and confirm the dedicated admin password.');
                    }
                    if (!adminCurrentPasswordGateInput) throw new Error('Enter your standard account password to set the dedicated admin password.');
                    const response = await fetch('/api/admin/account/change-password', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                      body: JSON.stringify({
                        currentPassword: adminCurrentPasswordGateInput,
                        newPassword: adminPasswordGateInput,
                        confirmPassword: adminConfirmPasswordGateInput,
                      }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error || 'Could not set the dedicated admin password.');
                    const verifyResponse = await fetch('/api/admin/account/verify-password', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                      body: JSON.stringify({ adminPassword: adminPasswordGateInput }),
                    });
                    const verifyResult = await verifyResponse.json();
                    if (!verifyResponse.ok) throw new Error(verifyResult.error || 'Could not open Admin with the new password.');
                    if (result.bootstrapCompleted) {
                      window.location.reload();
                      return;
                    }
                    setAdminPasswordGateConfigured(true);
                    setAdminPasswordGateUnlocked(true);
                    setAdminPasswordGateInput('');
                    setAdminCurrentPasswordGateInput('');
                    setAdminConfirmPasswordGateInput('');
                  }
                } catch (error) {
                  setAdminPasswordGateMessage(error instanceof Error ? error.message : 'Could not verify Admin access.');
                } finally {
                  setAdminPasswordGateBusy(false);
                }
              }}
            >
              <h1 className="font-display text-xl font-bold text-white">
                {adminPasswordGateConfigured ? 'Dedicated Admin Password' : 'Set Dedicated Admin Password'}
              </h1>
              <p className="mt-2 text-sm text-slate-400">
                {adminPasswordGateConfigured
                  ? 'Enter the separate password required to open Admin tools.'
                  : adminPasswordGateBootstrapEligible
                    ? 'Verify your regular account password, then choose a separate 12+ character password. Only the configured platform-owner email can initialize the first Admin account.'
                    : 'Create a separate password for your administrator account.'}
              </p>
              {!adminPasswordGateConfigured && (
                <label className="mt-4 block text-xs text-slate-300">
                  Standard account password
                  <input type="password" value={adminCurrentPasswordGateInput} onChange={(event) => setAdminCurrentPasswordGateInput(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
                </label>
              )}
              <label className="mt-4 block text-xs text-slate-300">
                {adminPasswordGateConfigured ? 'Dedicated admin password' : 'New dedicated admin password'}
                <input type="password" value={adminPasswordGateInput} onChange={(event) => setAdminPasswordGateInput(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
              </label>
              {!adminPasswordGateConfigured && (
                <label className="mt-4 block text-xs text-slate-300">
                  Confirm dedicated admin password
                  <input type="password" value={adminConfirmPasswordGateInput} onChange={(event) => setAdminConfirmPasswordGateInput(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white" />
                </label>
              )}
              {adminPasswordGateMessage && <p className="mt-3 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{adminPasswordGateMessage}</p>}
              <button type="submit" disabled={adminPasswordGateBusy} className="mt-5 w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50">
                {adminPasswordGateBusy ? 'Checking…' : adminPasswordGateConfigured ? 'Open Admin' : 'Set Password & Open Admin'}
              </button>
            </form>
          </div>
        ) : null
      )}

      <main
        className="league-theme flex-1"
        data-layout={themedLeague?.layoutId || 'classic'}
        style={{
          '--league-primary': activeBrand.primaryColor,
          '--league-secondary': activeBrand.accentColor,
          '--league-background': themedLeague?.theme?.background || '#090D12',
          '--league-surface': themedLeague?.theme?.surface || '#111821',
          '--league-text-accent': themedLeague?.theme?.textAccent || '#34D399',
          '--league-text': '#F1F5F9',
        } as CSSProperties}
      >
        {currentPath === '/what-are-we' && (
          <WhatAreWePage
            db={db}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onHostSignUp={() => navigateToPage('/admin')}
            onStartOnCall={() => openRegistration('', 'on-call')}
            onNavigateToPage={(path) => navigateToPage(path)}
          />
        )}
        {currentPath === '/' && (
          <WhatAreWePage
            db={db}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onHostSignUp={() => navigateToPage('/admin')}
            onStartOnCall={() => openRegistration('', 'on-call')}
            onNavigateToPage={(path) => navigateToPage(path)}
          />
        )}
        {currentPath === '/plans' && (
          <PlansPage
            plans={db.hostingPlans}
            hostingFeatures={db.hostingFeatures?.length ? db.hostingFeatures : undefined}
            hostingAddons={db.hostingAddons}
            onHostSignUp={() => navigateToPage('/admin')}
          />
        )}
        {currentPath === '/help' && (
          <HelpPage db={db} onDatabaseUpdate={handleDatabaseUpdate} />
        )}
        {currentPath === '/features' && <FeaturesPage />}
        {currentPath === '/sponsors' && <SponsorsPage db={db} />}
        {currentPath === '/public-schedules' && (
          <PublicSchedulesPage
            db={db}
            onOpenLeague={(leagueId) => {
              selectActiveLeague(leagueId);
              navigateToTab('hub');
            }}
          />
        )}
        {activeTab === 'admin' && auth.isHostAdmin && (
          <HostAdminPortal
            db={db}
            onDatabaseUpdate={handleDatabaseUpdate}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onViewPlans={() => navigateToPage('/plans')}
            onSignOut={() => {
              void auth.signOut().then(() => navigateToPage('/'));
            }}
          />
        )}
        {!['/', '/what-are-we', '/plans', '/help', '/features', '/sponsors', '/public-schedules'].includes(currentPath) && activeTab === 'leagues' && (
          <LeagueDirectory
            db={db}
            selectedLeagueType={selectedLeagueType}
            onSelectLeagueType={navigateToLeagueType}
            onRegisterLeague={(leagueId, mode = 'team') => openRegistration(leagueId, mode)}
            onOpenHub={(leagueId) => {
              selectActiveLeague(leagueId);
              navigateToTab('hub');
            }}
            onBrowseSchedule={() => navigateToPage('/public-schedules')}
            currentUserEmail={
              auth.isSignedIn && auth.emailVerified ? auth.email : undefined
            }
            onOpenAccount={() => navigateToTab('account')}
            onDatabaseUpdate={handleDatabaseUpdate}
            onUnlockPrivateLeague={unlockPrivateLeague}
            currentUserRole={auth.role}
            organizerSlug={organizerSlug}
          />
        )}

        {activeTab === 'hub' && (
          <LiveLeagueHub
            db={db}
            selectedLeagueId={selectedLeagueId}
            onSelectLeague={selectActiveLeague}
            onOpenMarket={(tab = 'board', leagueId) => {
              if (leagueId) selectActiveLeague(leagueId);
              setMarketSubTab(tab);
              navigateToTab('market');
            }}
            onOpenClubhouse={(teamId) => {
              selectActiveTeam(teamId);
              navigateToTab('clubhouse');
            }}
            onOpenRegister={openRegistration}
            onDatabaseUpdate={handleDatabaseUpdate}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onRefreshDatabase={refreshState}
          />
        )}

        {activeTab === 'market' && (
          <TransferMarket
            db={db}
            selectedLeagueId={selectedLeagueId}
            initialSubTab={marketSubTab}
            onDatabaseUpdate={handleDatabaseUpdate}
            onRegisterForLeague={(leagueId) => openRegistration(leagueId)}
            onBrowseLeagues={() => navigateToLeagueType('All')}
          />
        )}

        {activeTab === 'clubhouse' && (
          <Clubhouse
            db={db}
            selectedLeagueId={selectedLeagueId}
            selectedTeamId={selectedTeamId}
            onSelectTeam={selectActiveTeam}
            initialSubTab={selectedClubhouseTab}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onOpenSplitJoin={(code) => {
              const team = db.teams.find(
                (entry) => entry.splitPayCode.toLowerCase() === code.trim().toLowerCase()
              );
              openRegistration(team?.leagueId || '', 'split', code);
            }}
            onOpenRegister={openRegistration}
            onGoToMarket={(tab = 'board', leagueId) => {
              if (leagueId) selectActiveLeague(leagueId);
              setMarketSubTab(tab);
              navigateToTab('market');
            }}
            onGoToCommunity={navigateToCommunity}
            onDatabaseUpdate={handleDatabaseUpdate}
          />
        )}

        {activeTab === 'community' && (
          <CommunityHub
            db={db}
            selectedLeagueId={selectedLeagueId}
            onSelectLeague={selectActiveLeague}
            onDatabaseUpdate={handleDatabaseUpdate}
            onBrowseLeagues={() => navigateToLeagueType('All')}
            onOpenLeague={(leagueId) => {
              selectActiveLeague(leagueId);
              navigateToTab('hub');
            }}
            onOpenMarket={(tab, leagueId) => {
              selectActiveLeague(leagueId);
              setMarketSubTab(tab);
              navigateToTab('market');
            }}
            initialSection={communitySection}
            lockToActiveLeague={playerLeagues.length > 0}
          />
        )}

        {activeTab === 'account' && (
          <UserDashboard
            db={db}
            onDatabaseUpdate={handleDatabaseUpdate}
            selectedLeagueId={selectedLeagueId}
            selectedTeamId={selectedTeamId}
            onOpenSchedule={(leagueId) => {
              if (leagueId) selectActiveLeague(leagueId);
              navigateToTab('hub');
            }}
            onSelectLeague={selectActiveLeague}
            onOpenCommunity={(section) => navigateToCommunity(section)}
            onOpenTeam={(teamId, clubhouseTab = 'locker') => {
              setSelectedClubhouseTab(clubhouseTab);
              selectActiveTeam(teamId);
              navigateToTab('clubhouse');
            }}
            onOpenMarket={(tab, leagueId) => {
              if (leagueId) selectActiveLeague(leagueId);
              setMarketSubTab(tab);
              navigateToTab('market');
            }}
            onBrowsePrograms={() => navigateToLeagueType('All')}
          />
        )}

        {activeTab === 'admin' && !auth.isHostAdmin && (
          <AdminRefDashboard
            db={db}
            initialSection={activeAdminSection}
            onNavigateSection={navigateToAdminSection}
            onDatabaseUpdate={handleDatabaseUpdate}
          />
        )}
      </main>

      {activeTab !== 'admin' && (
        <footer className="border-t border-white/10 bg-[#090D12] py-6 pb-20 lg:pb-6">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>{db.brand.siteName} · Leagues, tournaments & player community</div>
            <div className="flex flex-wrap items-center gap-4">
              {!isTeamWorkspaceRoute && (
                <button
                  type="button"
                  onClick={() => navigateToTab('leagues')}
                  className="hover:text-slate-300 cursor-pointer"
                >
                  Players directory
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateToTab('clubhouse')}
                className="hover:text-slate-300 cursor-pointer"
              >
                Clubhouse
              </button>
              <button
                type="button"
                onClick={() => {
                  setMarketSubTab('board');
                  navigateToTab('market');
                }}
                className="hover:text-slate-300 cursor-pointer"
              >
                Market & Subs
              </button>
              <a href="mailto:lifeis2fresh@gmail.com" className="hover:text-slate-300">
                Support
              </a>
            </div>
          </div>
        </footer>
      )}

      {activeTab !== 'admin' && (
        <MobileBottomBar
          brand={activeBrand}
          activeTab={activeTab}
          onSelectTab={navigateToTab}
          onSelectLeagueType={navigateToLeagueType}
          playerWorkspace={isTeamWorkspaceRoute}
          teamWorkspace={activeTab === 'clubhouse' && Boolean(selectedTeamId)}
        />
      )}

      <RegistrationModal
        isOpen={regModalOpen}
        onClose={() => setRegModalOpen(false)}
        db={db}
        initialLeagueId={regLeagueId}
        initialMode={regMode}
        initialSplitCode={regSplitCode}
        onDatabaseUpdate={handleDatabaseUpdate}
        onGoToClubhouse={(teamId) => {
          selectActiveTeam(teamId);
          navigateToTab('clubhouse');
        }}
        onGoToHub={(leagueId) => {
          selectActiveLeague(leagueId);
          navigateToTab('hub');
        }}
        onGoToOverview={(leagueId) => {
          selectActiveLeague(leagueId);
          navigateToTab('account');
        }}
      />
    </div>
  );
}
