import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Trophy, Calendar, ArrowLeftRight, MessageSquare, Users } from 'lucide-react';
import type { BrandConfig } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';

export type AppTab = 'leagues' | 'hub' | 'market' | 'clubhouse' | 'community' | 'account' | 'admin';

interface TopBarProps {
  brand: BrandConfig;
  activeTab: AppTab;
  activePath: string;
  onSelectTab: (tab: AppTab) => void;
  onSelectLeagueType: (type: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Soccer') => void;
  onNavigateToPage: (path: string) => void;
  onOpenLogin: () => void;
  onGetStarted: () => void;
  onNavigateToDashboard: () => void;
  playerLeagues: Array<{ id: string; name: string }>;
  selectedLeagueId: string;
  onSelectLeague: (leagueId: string) => void;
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
}) => {
  const auth = useAppAuth();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const navItems: {
    label: string;
    href: string;
    isActive: boolean;
    onClick: () => void;
  }[] = [
    {
      label: 'What Are We',
      href: '/what-are-we',
      isActive: activePath === '/what-are-we',
      onClick: () => onNavigateToPage('/what-are-we'),
    },
    {
      label: 'Plans & Pricing',
      href: '/plans',
      isActive: activePath === '/plans',
      onClick: () => onNavigateToPage('/plans'),
    },
    {
      label: 'Leagues & Events',
      href: '/programs',
      isActive: activeTab === 'leagues' && !['/what-are-we', '/plans', '/help', '/admin', '/player'].includes(activePath),
      onClick: () => onSelectLeagueType('All'),
    },
    {
      label: 'Players',
      href: '/player',
      isActive: activeTab === 'account' || activePath === '/player',
      onClick: () => onNavigateToPage('/player'),
    },
    {
      label: 'Admin Hosting',
      href: '/admin',
      isActive: activePath === '/admin',
      onClick: () => onNavigateToPage('/admin'),
    },
    {
      label: 'Tips & Help',
      href: '/help',
      isActive: activePath === '/help',
      onClick: () => onNavigateToPage('/help'),
    },
  ];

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
    setSignOutError('');
    try {
      await auth.signOut();
      setAccountMenuOpen(false);
      onSelectLeagueType('All');
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Could not sign out.');
    }
  };

  const initials = auth.email?.trim().charAt(0).toUpperCase() || 'U';

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#090D12]/95 backdrop-blur-md">
      <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6">
        <a
          href="/programs"
          onClick={(event) => {
            event.preventDefault();
            onSelectLeagueType('All');
          }}
          className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{brand.siteName}</span>
          <span
            className="ml-1 inline-block h-2.5 w-2.5 rounded-sm align-middle"
            style={{ backgroundColor: brand.primaryColor }}
          />
        </a>

        <nav className="hidden xl:flex flex-1 items-center justify-center gap-5" aria-label="Primary Navigation">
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

        <div className="flex items-center shrink-0">
          {auth.isSignedIn && playerLeagues.length > 1 && (
            <label className="mr-3 hidden md:block">
              <span className="sr-only">Active league</span>
              <select
                aria-label="Switch active league"
                value={selectedLeagueId}
                onChange={(event) => onSelectLeague(event.target.value)}
                className="max-w-40 rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-xs text-white"
              >
                {playerLeagues.map((league) => (
                  <option key={league.id} value={league.id}>{league.name}</option>
                ))}
              </select>
            </label>
          )}
          {auth.isSignedIn ? (
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                aria-label={`Account menu for ${auth.email}`}
                aria-expanded={accountMenuOpen}
                aria-controls="account-menu"
                onClick={() => {
                  if (!accountMenuOpen) setSignOutError('');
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
                  {auth.isAdmin && (
                    <a
                      href="/super-admin"
                      onClick={(event) => {
                        event.preventDefault();
                        setAccountMenuOpen(false);
                        onNavigateToPage('/super-admin');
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
                  {signOutError && (
                    <p role="alert" className="px-3 py-2 text-xs text-rose-300">
                      {signOutError}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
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
      </div>
    </header>
  );
};

export const MobileBottomBar: React.FC<{
  brand: BrandConfig;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onSelectLeagueType: (type: 'All' | 'League' | 'Tournament' | 'Events' | 'Pickup Soccer') => void;
}> = ({ brand, activeTab, onSelectTab, onSelectLeagueType }) => {
  const items: { id: AppTab; label: string; icon: React.ReactNode; href: string }[] = [
    { id: 'leagues', label: 'Leagues', icon: <Trophy className="h-5 w-5" />, href: '/programs' },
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
      <div className="grid grid-cols-5 h-14">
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
