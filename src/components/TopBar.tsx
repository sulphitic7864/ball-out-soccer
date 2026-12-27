import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Trophy, Calendar, ArrowLeftRight, MessageSquare, Users, Menu, X } from 'lucide-react';
import type { BrandConfig } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

export type AppTab = 'leagues' | 'hub' | 'market' | 'clubhouse' | 'community' | 'player-leagues' | 'account' | 'admin';

interface TopBarProps {
  brand: BrandConfig;
  activeTab: AppTab;
  activePath: string;
  onSelectTab: (tab: AppTab) => void;
  onSelectLeagueType: (type: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Runs') => void;
  onNavigateToPage: (path: string) => void;
  onOpenLogin: () => void;
  onGetStarted: () => void;
  onNavigateToDashboard: () => void;
  playerLeagues: Array<{
    id: string;
    name: string;
    teams: Array<{ id: string; name: string }>;
  }>;
  selectedLeagueId: string;
  onSelectLeague: (leagueId: string) => void;
  selectedTeamId: string;
  onSelectTeam: (teamId: string) => void;
  currentLeagueName?: string;
}

export const TopBar: React.FC<TopBarProps> = ({
  brand,
  activeTab,
  activePath,
  onSelectTab,
  onSelectLeagueType,
  onNavigateToPage,
  onOpenLogin,
  onGetStarted,
  onNavigateToDashboard,
  playerLeagues,
  selectedLeagueId,
  onSelectLeague,
  selectedTeamId,
  onSelectTeam,
  currentLeagueName,
}) => {
  const auth = useAppAuth();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const publicNavItems: {
    label: string;
    href: string;
    isActive: boolean;
    onClick: () => void;
  }[] = [
    {
      label: 'What Are We',
      href: '/what-are-we',
      isActive: activePath === '/' || activePath === '/what-are-we',
      onClick: () => onNavigateToPage('/what-are-we'),
    },
    {
      label: 'Plans & Pricing',
      href: '/plans',
      isActive: activePath === '/plans',
      onClick: () => onNavigateToPage('/plans'),
    },
    {
      label: 'Players',
      href: '/players',
      isActive: activeTab === 'leagues' && ['/players', '/programs', '/leagues', '/tournaments', '/events', '/pickup-runs', '/pickup-soccer'].includes(activePath),
      onClick: () => onNavigateToPage('/players'),
    },
    {
      label: 'Community',
      href: '/community',
      isActive: activePath === '/community',
      onClick: () => onNavigateToPage('/community'),
    },
    {
      label: 'Tips & Help',
      href: '/help',
      isActive: activePath === '/help',
      onClick: () => onNavigateToPage('/help'),
    },
    {
      label: 'Features',
      href: '/features',
      isActive: activePath === '/features',
      onClick: () => onNavigateToPage('/features'),
    },
    {
      label: 'Sponsors',
      href: '/sponsors',
      isActive: activePath === '/sponsors',
      onClick: () => onNavigateToPage('/sponsors'),
    },
  ];
  const isPlayerWorkspace =
    auth.isSignedIn &&
    playerLeagues.length > 0 &&
    ['/schedule', '/market', '/teams', '/community', '/dashboard', '/player', '/player-leagues'].includes(activePath);
  const playerNavItems: typeof publicNavItems = [
    {
      label: 'My Leagues',
      href: '/player-leagues',
      isActive: activePath === '/player-leagues',
      onClick: () => onNavigateToPage('/player-leagues'),
    },
    {
      label: 'Overview',
      href: '/dashboard',
      isActive: activeTab === 'account',
      onClick: () => onSelectTab('account'),
    },
    {
      label: 'Hub',
      href: '/schedule',
      isActive: activeTab === 'hub',
      onClick: () => onSelectTab('hub'),
    },
    {
      label: 'Market',
      href: '/market',
      isActive: activeTab === 'market',
      onClick: () => onSelectTab('market'),
    },
    {
      label: 'Clubhouse',
      href: '/teams',
      isActive: activeTab === 'clubhouse',
      onClick: () => onSelectTab('clubhouse'),
    },
    {
      label: 'Community',
      href: '/community',
      isActive: activePath === '/community',
      onClick: () => onSelectTab('community'),
    },
  ];
  const myLeaguesNavItem = {
    label: 'My Leagues',
    href: '/player-leagues',
    isActive: activePath === '/player-leagues',
    onClick: () => onNavigateToPage('/player-leagues'),
  };
  const navItems = isPlayerWorkspace
    ? playerNavItems
    : auth.isSignedIn
      ? [...publicNavItems, myLeaguesNavItem]
      : publicNavItems;
  const isSelectedTeamWorkspace =
    isPlayerWorkspace && activeTab === 'clubhouse' && Boolean(selectedTeamId);
  const mobileNavItems =
    isPlayerWorkspace && !isSelectedTeamWorkspace
      ? playerNavItems.filter((item) =>
          ['My Leagues', 'Overview', 'Clubhouse', 'Community'].includes(item.label)
        )
      : navItems;
  const activeLeague = playerLeagues.find((league) => league.id === selectedLeagueId);
  const displayedLeague =
    activeLeague || (!selectedLeagueId ? playerLeagues[0] : undefined);
  const leagueSelectValue =
    activeLeague?.id || selectedLeagueId || playerLeagues[0]?.id || '';
  const activeTeam = displayedLeague?.teams.find((team) => team.id === selectedTeamId);
  const playerContextControls = (
    <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-none">
      <label className="min-w-0 flex-1 md:flex-none">
        <span className="sr-only">Switch active league</span>
        <select
          aria-label="Switch active league"
          value={leagueSelectValue}
          onChange={(event) => onSelectLeague(event.target.value)}
          className="min-h-10 w-full max-w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 text-xs text-white md:max-w-40"
        >
          {selectedLeagueId && !activeLeague && (
            <option value={selectedLeagueId}>
              {currentLeagueName ? `Current event · ${currentLeagueName}` : 'Current event'}
            </option>
          )}
          {playerLeagues.map((league) => (
            <option key={league.id} value={league.id}>{league.name}</option>
          ))}
        </select>
      </label>
      {displayedLeague?.teams.length ? (
        displayedLeague.teams.length > 1 ? (
          <label className="min-w-0 flex-1 md:flex-none">
            <span className="sr-only">Switch active team</span>
            <select
              aria-label="Switch active team"
              value={activeTeam?.id || ''}
              onChange={(event) => onSelectTeam(event.target.value)}
              className="min-h-10 w-full max-w-full rounded-lg border border-white/15 bg-[#111821] px-2.5 text-xs text-white md:max-w-40"
            >
              {displayedLeague.teams.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className="max-w-32 truncate rounded-lg border border-white/10 bg-[#111821] px-2.5 py-2 text-xs text-slate-300 md:max-w-40">
            {displayedLeague.teams[0].name}
          </span>
        )
      ) : (
        <span className="rounded-lg border border-white/10 bg-[#111821] px-2.5 py-2 text-xs text-slate-400">
          Free agent
        </span>
      )}
    </div>
  );

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  const handleSignOut = async () => {
    try {
      await auth.signOut();
      setAccountMenuOpen(false);
      onSelectLeagueType('All');
    } catch (error) {
      notifyToastFromMessage(error instanceof Error ? error.message : 'Could not sign out.');
    }
  };

  const initials = auth.email?.trim().charAt(0).toUpperCase() || 'U';

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#090D12]/95 backdrop-blur-md">
      <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:gap-5 sm:px-6">
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onNavigateToPage('/');
          }}
          className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{brand.siteName}</span>
          <span
            className="ml-1 inline-block h-2.5 w-2.5 rounded-sm align-middle"
            style={{ backgroundColor: brand.primaryColor }}
          />
        </a>

        <nav className="hidden min-[1200px]:flex flex-1 items-center justify-center gap-5" aria-label="Primary Navigation">
          {navItems.map((item) => {
            return (
              <a
                key={item.label}
                href={item.href}
                onClick={(event) => {
                  event.preventDefault();
                  item.onClick();
                }}
                className={`relative py-3 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  item.isActive ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {item.isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[21px] h-1"
                    style={{ backgroundColor: brand.primaryColor }}
                  />
                )}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-slate-200 hover:bg-white/5 min-[1200px]:hidden"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-primary-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          {auth.isSignedIn && playerLeagues.length > 0 && (
            <div className="hidden md:flex">{playerContextControls}</div>
          )}
          {auth.isSignedIn ? (
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                aria-label={`Account menu for ${auth.email}`}
                aria-expanded={accountMenuOpen}
                aria-controls="account-menu"
                onClick={() => {
                  setAccountMenuOpen((open) => !open);
                }}
                className="inline-flex h-10 w-10 min-h-10 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/5 p-1 text-sm font-semibold text-white hover:bg-white/10"
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-slate-950"
                  style={{ backgroundColor: brand.primaryColor }}
                  aria-hidden="true"
                >
                  {initials}
                </span>
              </button>
              {accountMenuOpen && (
                <div
                  id="account-menu"
                  aria-label="Account options"
                  className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-white/10 bg-[#111821] p-2 shadow-2xl"
                >
                  <div className="truncate border-b border-white/10 px-3 py-2 text-xs text-slate-400">
                    {auth.email}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onNavigateToDashboard();
                    }}
                    className="mt-1 flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-white hover:bg-white/10"
                  >
                    Dashboard
                  </button>
                  {auth.isHostAdmin && (
                    <a
                      href="/admin"
                      onClick={(event) => {
                        event.preventDefault();
                        setAccountMenuOpen(false);
                        onNavigateToPage('/admin');
                      }}
                      className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      Organizer portal
                    </a>
                  )}
                  {auth.isAdmin && (
                    <a
                      href="/admin"
                      onClick={(event) => {
                        event.preventDefault();
                        setAccountMenuOpen(false);
                        onNavigateToPage('/admin');
                      }}
                      className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      Platform owner
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSelectTab('hub');
                    }}
                    className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    Schedule & standings
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden items-center gap-2 min-[1200px]:flex">
              <button
                type="button"
                onClick={onOpenLogin}
                className="min-h-[40px] rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5 whitespace-nowrap cursor-pointer"
              >
                Log In
              </button>
              <button
                type="button"
                onClick={onGetStarted}
                style={{ backgroundColor: brand.primaryColor }}
                className="min-h-[40px] rounded-lg px-3 py-2 text-sm font-semibold text-slate-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
              >
                Get Started
              </button>
            </div>
          )}
        </div>
        {auth.isSignedIn && playerLeagues.length > 0 && (
          <div className="w-full pb-3 md:hidden">{playerContextControls}</div>
        )}
      </div>
      {mobileMenuOpen && (
        <nav
          id="mobile-primary-navigation"
          className="border-t border-white/10 bg-[#090D12] px-4 py-3 min-[1200px]:hidden sm:px-6"
          aria-label="Mobile Primary Navigation"
        >
          <div className="mx-auto grid max-w-7xl gap-1 sm:grid-cols-2">
            {mobileNavItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={(event) => {
                  event.preventDefault();
                  item.onClick();
                  setMobileMenuOpen(false);
                }}
                aria-current={item.isActive ? 'page' : undefined}
                className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold transition-colors ${
                  item.isActive
                    ? 'bg-white/10 text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                {item.label}
              </a>
            ))}
            {!auth.isSignedIn && (
              <div className="mt-2 flex w-full gap-2 border-t border-white/10 pt-3 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLogin();
                  }}
                  className="min-h-10 flex-1 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5"
                >
                  Log In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onGetStarted();
                  }}
                  style={{ backgroundColor: brand.primaryColor }}
                  className="min-h-10 flex-1 rounded-lg px-3 py-2 text-sm font-semibold text-slate-950 hover:opacity-90"
                >
                  Get Started
                </button>
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  );
};

export const MobileBottomBar: React.FC<{
  brand: BrandConfig;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onSelectLeagueType: (type: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Runs') => void;
  playerWorkspace: boolean;
  teamWorkspace: boolean;
}> = ({ brand, activeTab, onSelectTab, onSelectLeagueType, playerWorkspace, teamWorkspace }) => {
  const items: { id: AppTab; label: string; icon: React.ReactNode; href: string }[] =
    playerWorkspace && !teamWorkspace
      ? [
          { id: 'account', label: 'Overview', icon: <Trophy className="h-5 w-5" />, href: '/dashboard' },
          { id: 'player-leagues', label: 'My Leagues', icon: <Users className="h-5 w-5" />, href: '/player-leagues' },
          { id: 'clubhouse', label: 'My Teams', icon: <Users className="h-5 w-5" />, href: '/teams' },
        ]
      : playerWorkspace
      ? [
          { id: 'account', label: 'Overview', icon: <Trophy className="h-5 w-5" />, href: '/dashboard' },
          { id: 'player-leagues', label: 'My Leagues', icon: <Users className="h-5 w-5" />, href: '/player-leagues' },
          { id: 'hub', label: 'Hub', icon: <Calendar className="h-5 w-5" />, href: '/schedule' },
          { id: 'market', label: 'Market', icon: <ArrowLeftRight className="h-5 w-5" />, href: '/market' },
          { id: 'clubhouse', label: 'Clubhouse', icon: <MessageSquare className="h-5 w-5" />, href: '/teams' },
          { id: 'community', label: 'Community', icon: <Users className="h-5 w-5" />, href: '/community' },
        ]
      : [
          { id: 'leagues', label: 'Players', icon: <Trophy className="h-5 w-5" />, href: '/players' },
          { id: 'hub', label: 'Hub', icon: <Calendar className="h-5 w-5" />, href: '/schedule' },
          { id: 'market', label: 'Market', icon: <ArrowLeftRight className="h-5 w-5" />, href: '/market' },
          { id: 'clubhouse', label: 'Clubhouse', icon: <MessageSquare className="h-5 w-5" />, href: '/teams' },
          { id: 'community', label: 'Community', icon: <Users className="h-5 w-5" />, href: '/community' },
        ];

  return (
    <nav
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#090D12]/95 backdrop-blur-md"
      aria-label="Mobile Navigation"
    >
      <div
        className="grid h-14"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <a
              key={item.id}
              href={item.href}
              onClick={(event) => {
                event.preventDefault();
                if (item.id === 'leagues') onSelectLeagueType('All');
                else onSelectTab(item.id);
              }}
              style={isActive ? { color: brand.primaryColor } : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                isActive ? '' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </a>
          );
        })}
      </div>
    </nav>
  );
};
