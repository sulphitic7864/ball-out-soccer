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
import { PlatformHostManagement } from '../components/PlatformHostManagement.tsx';
import { StandardModal } from '../components/StandardModal.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';
import { useAdminDashboardState } from './useAdminDashboardState.tsx';
import { RefereePage } from './pages/referee.tsx';
import { CommunityPage } from './pages/community.tsx';
import { CustomizerPage } from './pages/customizer.tsx';
import { LeaguesPage } from './pages/leagues.tsx';
import { SupercupPage } from './pages/supercup.tsx';
import { StaffPage } from './pages/staff.tsx';
import { OpsPage } from './pages/ops.tsx';
import { VenuesPage } from './pages/venues.tsx';
import { ManagersPage } from './pages/managers.tsx';
import { RostersPage } from './pages/rosters.tsx';
import { HostsPage } from './pages/hosts.tsx';
import { PlansPage } from './pages/plans.tsx';
import { PaymentsPage } from './pages/payments.tsx';
import { SponsorManagementPage } from './pages/SponsorManagementPage.tsx';
import { AdminPreviewPage } from './pages/admin-preview.tsx';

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
  | 'plans'
  | 'sponsors'
  | 'admin-preview';

export interface AdminRefDashboardProps {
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
  const pageScope = useAdminDashboardState({ db, initialSection, onNavigateSection, onDatabaseUpdate });
  const { account, authRole, adminEmail, setAdminEmail, adminPassword, setAdminPassword, adminPasswordVisible, setAdminPasswordVisible, authError, setAuthError, mobileSidebarOpen, setMobileSidebarOpen, adminSidebarCollapsed, setAdminSidebarCollapsed, venueUtilization, section, setSection, communityRetentionDays, setCommunityRetentionDays, communityPostingMode, setCommunityPostingMode, communityBusy, setCommunityBusy, navigateSection, busy, setBusy, setStatusMsg, chargingLeagueId, setChargingLeagueId, balanceDueDateDrafts, setBalanceDueDateDrafts, savingBalanceDueDateLeagueId, setSavingBalanceDueDateLeagueId, managerLeagueId, setManagerLeagueId, managerEmail, setManagerEmail, leagueManagers, setLeagueManagers, managerActionId, setManagerActionId, managerPasswordDrafts, setManagerPasswordDrafts, hostingPlansDraft, setHostingPlansDraft, savingHostingPlans, setSavingHostingPlans, handleSaveHostingPlans, updateHostingPlan, navigationGroups, cupName, setCupName, cupSeasonLabel, setCupSeasonLabel, cupBonusPrize, setCupBonusPrize, cupScores, setCupScores, scheduledMatches, selectedMatchId, setSelectedMatchId, homeScore, setHomeScore, awayScore, setAwayScore, events, setEvents, eventPlayerId, setEventPlayerId, eventType, setEventType, loanAppearanceIds, setLoanAppearanceIds, brandName, setBrandName, brandTagline, setBrandTagline, brandAbout, setBrandAbout, brandRules, setBrandRules, brandWaiverDocumentUrl, setBrandWaiverDocumentUrl, brandWaiverDocumentName, setBrandWaiverDocumentName, brandBannerEnabled, setBrandBannerEnabled, brandBannerText, setBrandBannerText, imageUploading, setImageUploading, waiverUploading, setWaiverUploading, waiverUploadStatus, setWaiverUploadStatus, editLeagueId, setEditLeagueId, expandedEditLeagueId, setExpandedEditLeagueId, leagueDrafts, setLeagueDrafts, leagueSearch, setLeagueSearch, showNewLeagueForm, setShowNewLeagueForm, newLeagueName, setNewLeagueName, newLeagueCity, setNewLeagueCity, newLeagueRegion, setNewLeagueRegion, newLeagueCountry, setNewLeagueCountry, newLeagueVenueName, setNewLeagueVenueName, newLeagueVenueAddress, setNewLeagueVenueAddress, newLeagueIndoorOutdoor, setNewLeagueIndoorOutdoor, newLeagueVenueFields, setNewLeagueVenueFields, newLeagueImageUrl, setNewLeagueImageUrl, newLeagueDescription, setNewLeagueDescription, newLeagueRules, setNewLeagueRules, newLeagueManagedByBallOut, setNewLeagueManagedByBallOut, newLeagueHostEmail, setNewLeagueHostEmail, newLeagueHostSocialUrl, setNewLeagueHostSocialUrl, newLeagueType, setNewLeagueType, newTournamentEventFormat, setNewTournamentEventFormat, newLeagueRegistrationAudience, setNewLeagueRegistrationAudience, newCompetitionStructure, setNewCompetitionStructure, newKnockoutTeamCount, setNewKnockoutTeamCount, newLeagueDay, setNewLeagueDay, newLeagueFormat, setNewLeagueFormat, newLeagueDivision, setNewLeagueDivision, newLeagueSkill, setNewLeagueSkill, newLeagueMinPlayers, setNewLeagueMinPlayers, newLeagueFeeTeam, setNewLeagueFeeTeam, newLeagueFeeSolo, setNewLeagueFeeSolo, newLeagueMaxTeams, setNewLeagueMaxTeams, newLeagueMaxPlayers, setNewLeagueMaxPlayers, newLeaguePickupGoalkeeperCap, setNewLeaguePickupGoalkeeperCap, newLeaguePickupOutfieldCap, setNewLeaguePickupOutfieldCap, newLeagueRosterCap, setNewLeagueRosterCap, newLeagueGameWeeks, setNewLeagueGameWeeks, newLeagueGamesPerWeek, setNewLeagueGamesPerWeek, newLeagueStartDate, setNewLeagueStartDate, newLeagueTimeWindow, setNewLeagueTimeWindow, newTournamentEventDatesText, setNewTournamentEventDatesText, newLeaguePrizeText, setNewLeaguePrizeText, calcTurfHourly, setCalcTurfHourly, calcHoursPerWeek, setCalcHoursPerWeek, calcRefPerGame, setCalcRefPerGame, calcPlannedPrize, setCalcPlannedPrize, normalizedLeagueSearch, visibleLeagues, staffName, setStaffName, staffEmail, setStaffEmail, staffRole, setStaffRole, staffPerms, setStaffPerms, newAdminName, setNewAdminName, newAdminEmail, setNewAdminEmail, newAdminPassword, setNewAdminPassword, adminSecurityBusy, setAdminSecurityBusy, adminSecurityMessage, setAdminSecurityMessage, ptName, setPtName, ptCategory, setPtCategory, ptTagline, setPtTagline, ptUrl, setPtUrl, promoCodeInput, setPromoCodeInput, promoDiscountPercent, setPromoDiscountPercent, promoDesc, setPromoDesc, promoBusy, setPromoBusy, promoStatus, setPromoStatus, paymentLinkAmount, setPaymentLinkAmount, paymentLinkEmail, setPaymentLinkEmail, paymentLinkDescription, setPaymentLinkDescription, paymentLinkBusy, setPaymentLinkBusy, paymentLinkStatus, setPaymentLinkStatus, createdPaymentLink, setCreatedPaymentLink, copiedPaymentLink, setCopiedPaymentLink, blastType, setBlastType, copiedBlast, setCopiedBlast, newCityName, setNewCityName, editingCity, setEditingCity, editingCityValue, setEditingCityValue, venueCity, setVenueCity, venueName, setVenueName, venueAddress, setVenueAddress, venueNeighborhood, setVenueNeighborhood, venueIndoorOutdoor, setVenueIndoorOutdoor, venueSurface, setVenueSurface, venueFieldsText, setVenueFieldsText, editingVenueId, setEditingVenueId, venueDraft, setVenueDraft, matchDrafts, setMatchDrafts, matchAlertDrafts, setMatchAlertDrafts, editingTeamId, setEditingTeamId, teamDraft, setTeamDraft, rosterLeagueId, setRosterLeagueId, rosterTeamId, setRosterTeamId, rosterPlayerName, setRosterPlayerName, rosterPlayerEmail, setRosterPlayerEmail, rosterPlayerGender, setRosterPlayerGender, rosterPlayerPosition, setRosterPlayerPosition, rosterNotice, setRosterNotice, removingParticipantId, setRemovingParticipantId, participantPendingRemoval, setParticipantPendingRemoval, participantCancelButtonRef, adminTeamLeagueId, setAdminTeamLeagueId, adminTeamName, setAdminTeamName, adminTeamCaptainName, setAdminTeamCaptainName, adminTeamCaptainEmail, setAdminTeamCaptainEmail, adminTeamCaptainGender, setAdminTeamCaptainGender, adminTeamCaptainPosition, setAdminTeamCaptainPosition, handleGrantAdminAccess, handleAdminLogin, handleAdminAddRosterPlayer, handleAdminCreateTeam, handleAdminRemoveParticipant, activeMatch, activeMatchLeague, getMatchSquad, homeSquad, awaySquad, editLeague, profitEst, suspendedPlayers, rosterManagerLeague, adminTeamLeague, rosterManagerTeams, rosterManagerTeam, rosterManagerPlayers, rosterLeagueParticipants, rosterGenderOptions, adminTeamGenderOptions, blastTemplate, handleSubmitMatch, handleSaveBrand, handleApplyColorSwatch, waitlistNotificationMessage, capacityWaitlistNotificationMessage, communityPosts, handleSaveCommunitySettings, handleResetCommunity, handlePatchLeague, uploadLeagueImage, handleWaiverDocumentUpload, handleProgramImageUpload, openEditEverything, updateLeagueDraftField, handlePatchMatch, handleScheduleAlert } = pageScope;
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
                        href={item.id === 'leagues' ? '/super-admin' : `/super-admin/${item.id}`}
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
      {/* 1. MOBILE REFEREE SCOREKEEPER */}      {section === 'referee' && <RefereePage scope={pageScope} />}
      {section === 'community' && authRole === 'admin' && <CommunityPage scope={pageScope} />}

      {/* 2. VISUAL SITE & BRAND CUSTOMIZER ("POINT & EDIT") */}      {section === 'customizer' && authRole === 'admin' && <CustomizerPage scope={pageScope} />}

      {/* 3. UNLIMITED LEAGUES, TOURNAMENTS, DUPLICATOR & PROFIT CALCULATOR */}      {section === 'leagues' && authRole === 'admin' && <LeaguesPage scope={pageScope} />}

      {/* 3B. CO-ED CHAMPION OF CHAMPIONS SUPER CUP MANAGER */}      {section === 'supercup' && authRole === 'admin' && <SupercupPage scope={pageScope} />}

      {/* 4. STAFF, COO & PARTNER MANAGER */}      {section === 'staff' && authRole === 'admin' && <StaffPage scope={pageScope} />}

      {/* 5. PROMOS, WHATSAPP BLASTS, SUSPENSIONS & WAITLIST */}      {section === 'ops' && authRole === 'admin' && <OpsPage scope={pageScope} />}

      {/* 6. CITIES, VENUES & FIELDS MANAGER (ZERO PRE-LOADED DEFAULTS; FULL EDIT EVERYTHING) */}      {section === 'venues' && authRole === 'admin' && <VenuesPage scope={pageScope} />}
      {section === 'managers' && authRole === 'admin' && <ManagersPage scope={pageScope} />}
      {section === 'rosters' && authRole === 'admin' && <RostersPage scope={pageScope} />}
      {section === 'hosts' && authRole === 'admin' && <HostsPage scope={pageScope} />}
      {section === 'plans' && authRole === 'admin' && <PlansPage scope={pageScope} />}
      {section === 'sponsors' && authRole === 'admin' && <SponsorManagementPage scope={pageScope} />}
      {section === 'admin-preview' && authRole === 'admin' && <AdminPreviewPage db={db} />}

      {/* 7. PAYMENTS LEDGER (PLAYER-FORMED TEAMS) */}      {section === 'payments' && authRole === 'admin' && <PaymentsPage scope={pageScope} />}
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
